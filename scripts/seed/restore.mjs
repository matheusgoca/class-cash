#!/usr/bin/env node
// Restaura um backup de scripts/seed/backup.mjs. DRY-RUN por padrão (roda e desfaz); --apply efetiva.
// Uso: node scripts/seed/restore.mjs --file <backup.json> [--apply]
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { assertAllowedSchool } from "./schools.mjs";
import { BACKUP_TABLES } from "./backup.mjs";
import { header, deleteOperational, finishApply, finishDryRun } from "./sql.mjs";
import { runSql, extractDryRunReport } from "./db.mjs";

/** Colunas geradas pelo banco: nunca entram no INSERT (o banco recalcula). O SQL confere que não há outras. */
export const GENERATED = { contracts: ["final_amount"] };
const TAG = "$seedjson$";

export function renderRestore(bk, { apply, today }) {
  const schoolName = assertAllowedSchool(bk.schoolId);
  const S = bk.schoolId;
  const s = `'${S}'`;
  let sql = header({ schoolId: S, schoolName, apply, today });
  sql += `do $$ begin if exists (select 1 from information_schema.columns where table_schema = 'public' and is_generated = 'ALWAYS'
  and (table_name, column_name) not in (${Object.entries(GENERATED).flatMap(([t, cs]) => cs.map((c) => `('${t}', '${c}')`)).join(", ")})
  and table_name in (${BACKUP_TABLES.map((t) => `'${t}'`).join(", ")})) then raise exception 'SEED_CHECK_FAILED coluna gerada nova: atualize GENERATED em restore.mjs'; end if; end $$;\n`;
  sql += deleteOperational(S);
  const catIds = (bk.tables.expense_categories ?? []).map((c) => `'${c.id}'`);
  sql += `delete from public.expense_categories where school_id = ${s}${catIds.length ? ` and id not in (${catIds.join(", ")})` : ""};\n`;
  for (const t of BACKUP_TABLES) {
    const rows = bk.tables[t] ?? [];
    if (!rows.length) continue;
    const cols = Object.keys(rows[0]).filter((c) => !(GENERATED[t] ?? []).includes(c));
    const data = JSON.stringify(rows);
    if (data.includes(TAG)) throw new Error("backup contém o delimitador do SQL");
    sql += `insert into public.${t} (${cols.join(", ")}) select ${cols.join(", ")} from jsonb_populate_recordset(null::public.${t}, ${TAG}${data}${TAG}::jsonb)${t === "expense_categories" ? " on conflict (id) do nothing" : ""};\n`;
  }
  const countSql = (t) => (t === "enrollments"
    ? `(select count(*) from public.enrollments e where e.student_id in (select id from public.students where school_id = ${s}) or e.class_id in (select id from public.classes where school_id = ${s}))`
    : t === "class_teachers"
      ? `(select count(*) from public.class_teachers x where x.school_id = ${s} or x.class_id in (select id from public.classes where school_id = ${s}) or x.teacher_id in (select id from public.teachers where school_id = ${s}))`
      : `(select count(*) from public.${t} where school_id = ${s})`);
  sql += `insert into seed_report select 'contagens', jsonb_build_object(${BACKUP_TABLES.map((t) => `'${t}', ${countSql(t)}`).join(", ")});\n`;
  sql += `insert into seed_report select 'contagens_backup', '${JSON.stringify(Object.fromEntries(BACKUP_TABLES.map((t) => [t, (bk.tables[t] ?? []).length])))}'::jsonb;\n`;
  sql += `do $$ begin if exists (select 1 from jsonb_each((select v from seed_report where k = 'contagens')) a join jsonb_each((select v from seed_report where k = 'contagens_backup')) b using (key) where a.value <> b.value) then raise exception 'SEED_CHECK_FAILED contagens restauradas diferentes do backup: %', (select v from seed_report where k = 'contagens'); end if; end $$;\n`;
  sql += apply ? finishApply : finishDryRun;
  return sql;
}

export function restore(file, { apply = false, exec = runSql, today = new Date().toISOString().slice(0, 10) } = {}) {
  const bk = JSON.parse(readFileSync(file, "utf8"));
  const sql = renderRestore(bk, { apply, today });
  const r = exec(sql, { label: apply ? "restore-apply" : "restore-dryrun" });
  const report = apply ? (r.ok ? r.rows[0]?.seed_report : null) : extractDryRunReport(r.error);
  if (!report) throw new Error(`restauração falhou (nada foi gravado): ${r.error ?? "sem relatório"}`);
  return { report, ms: r.ms, sqlBytes: Buffer.byteLength(sql) };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const args = process.argv.slice(2);
  const file = args.includes("--file") ? args[args.indexOf("--file") + 1] : undefined;
  try {
    if (!file) throw new Error("--file <backup.json> é obrigatório");
    const r = restore(file, { apply: args.includes("--apply") });
    console.log(`${args.includes("--apply") ? "APPLY" : "DRY-RUN"} da restauração ok em ${(r.ms / 1000).toFixed(1)} s · SQL ${(r.sqlBytes / 1024).toFixed(0)} KB`);
    if (r.report.bloqueio_apply) console.log(`ATENÇÃO: ${r.report.bloqueio_apply}`);
    console.table(r.report.contagens);
  } catch (e) {
    console.error(`ABORTADO: ${e.message}`);
    process.exit(1);
  }
}
