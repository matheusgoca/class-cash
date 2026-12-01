#!/usr/bin/env node
// Backup local (fora do Git) dos dados operacionais de uma escola de teste. Só leitura.
// Uso: node scripts/seed/backup.mjs --school <id> [--out-dir <pasta>]   (padrão: ~/class-cash-local/backups)
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { assertAllowedSchool } from "./schools.mjs";
import { runSql } from "./db.mjs";

/** Ordem de reinserção (FKs). enrollments não tem school_id: vai pelas turmas e alunos da escola. */
export const BACKUP_TABLES = [
  "teachers", "classes", "class_teachers", "students", "enrollments", "contracts", "renegotiations", "tuitions",
  "renewal_decisions", "school_services", "student_services", "service_charges", "expense_categories",
  "recurring_expenses", "expenses", "notifications", "email_outbox",
];

export function backupQuery(S, table) {
  const s = `'${S}'`;
  const where = table === "enrollments"
    ? `x.student_id in (select id from public.students where school_id = ${s}) or x.class_id in (select id from public.classes where school_id = ${s})`
    : table === "class_teachers" // há vínculos antigos com school_id nulo
      ? `x.school_id = ${s} or x.class_id in (select id from public.classes where school_id = ${s}) or x.teacher_id in (select id from public.teachers where school_id = ${s})`
      : `x.school_id = ${s}`;
  return `select coalesce(json_agg(x order by x.id), '[]'::json) as rows from public.${table} x where ${where};`;
}

export function backup(schoolId, { outDir = join(homedir(), "class-cash-local", "backups"), exec = runSql, now = new Date() } = {}) {
  const name = assertAllowedSchool(schoolId);
  const S = schoolId.toLowerCase();
  const tables = {};
  for (const t of BACKUP_TABLES) {
    const r = exec(backupQuery(S, t), { label: `backup-${t}` });
    if (!r.ok) throw new Error(`backup de ${t} falhou: ${r.error}`);
    tables[t] = r.rows[0].rows;
  }
  mkdirSync(outDir, { recursive: true, mode: 0o700 });
  const file = join(outDir, `${S}-${now.toISOString().replace(/[:.]/g, "-")}.json`);
  writeFileSync(file, JSON.stringify({ schoolId: S, schoolName: name, takenAt: now.toISOString(), tables }), { mode: 0o600 });
  return { file, counts: Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.length])) };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const args = process.argv.slice(2);
  const get = (k) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);
  try {
    const r = backup(get("--school"), get("--out-dir") ? { outDir: get("--out-dir") } : {});
    console.log(`backup gravado em ${r.file}`);
    console.table(r.counts);
  } catch (e) {
    console.error(`ABORTADO: ${e.message}`);
    process.exit(1);
  }
}
