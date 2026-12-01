#!/usr/bin/env node
// Seed das escolas de teste. Uso (ver README.md):
//   node scripts/seed/seed.mjs --school <id> --profile <perfil.json local> [--today AAAA-MM-DD] [--apply]
// Sem --apply é DRY-RUN: tudo roda no banco e é desfeito no fim (ROLLBACK), com o relatório impresso.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { assertAllowedSchool } from "./schools.mjs";
import { validateDataset } from "./core.mjs";
import { buildRebuild } from "./rebuild.mjs";
import { buildUpdate } from "./update.mjs";
import { renderRun, rebuildBody, updateBody } from "./sql.mjs";
import { runSql, extractDryRunReport } from "./db.mjs";

export function todaySaoPaulo(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function parseArgs(argv) {
  const a = { apply: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === "--apply") a.apply = true;
    else if (k === "--school") a.school = argv[++i];
    else if (k === "--profile") a.profile = argv[++i];
    else if (k === "--today") a.today = argv[++i];
    else if (k === "--print-sql") a.printSql = true;
    else throw new Error(`argumento desconhecido: ${k}`);
  }
  return a;
}

/** Leitura (somente SELECT) do estado atual, para o modo update. */
export function currentStateQuery(S) {
  const q = (sql) => `coalesce((select json_agg(x) from (${sql}) x), '[]'::json)`;
  const s = `'${S}'`;
  return `select json_build_object(
  'classes', ${q(`select id, name, max_capacity from public.classes where school_id = ${s} order by name`)},
  'students', ${q(`select id, status from public.students where school_id = ${s}`)},
  'enrollments', ${q(`select e.student_id, e.class_id from public.enrollments e join public.students st on st.id = e.student_id where st.school_id = ${s}`)},
  'contracts', ${q(`select id, student_id, class_id, status, start_date, end_date from public.contracts where school_id = ${s}`)},
  'tuitions', ${q(`select id, student_id, contract_id, amount, final_amount, discount_applied, due_date, paid_date, status, payment_method from public.tuitions where school_id = ${s}`)},
  'expenses', ${q(`select id, due_date, status from public.expenses where school_id = ${s}`)},
  'service_charges', ${q(`select id, student_id, amount, due_date, paid_date, status from public.service_charges where school_id = ${s}`)}
) as state;`;
}

/**
 * Executa o seed. `exec` é injetável (testes). A TRAVA de escola é a primeira coisa: nada é lido nem executado antes.
 */
export function main(argv, { exec = runSql, readFile = (f) => readFileSync(f, "utf8"), log = console.log, now = new Date() } = {}) {
  const args = parseArgs(argv);
  const schoolName = assertAllowedSchool(args.school);
  const school = args.school.toLowerCase();
  if (!args.profile) throw new Error("--profile <arquivo local> é obrigatório (o perfil fica fora do Git)");
  const profile = JSON.parse(readFile(args.profile));
  if (profile.schoolId !== school) throw new Error("o perfil é de outra escola");
  const realToday = todaySaoPaulo(now);
  const today = args.today ?? realToday;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) throw new Error("--today deve ser AAAA-MM-DD");
  if (today > realToday) throw new Error(`--today ${today} está no futuro (hoje em São Paulo: ${realToday})`);
  const ctx = { schoolId: school, schoolName, apply: args.apply, today };

  let body;
  let expected;
  if (profile.mode === "rebuild") {
    const built = buildRebuild(profile, { today });
    const errors = validateDataset(built.dataset, today);
    if (errors.length) throw new Error(`conjunto gerado fora das regras:\n- ${errors.slice(0, 20).join("\n- ")}`);
    expected = built.expected;
    body = rebuildBody(built.dataset, ctx);
  } else if (profile.mode === "update") {
    const r = exec(currentStateQuery(school), { label: "leitura" });
    if (!r.ok) throw new Error(`leitura do estado atual falhou: ${r.error}`);
    const built = buildUpdate(profile, r.rows[0].state, { today });
    expected = built.expected;
    body = updateBody(built.updates, ctx);
    log(`atualizações: ${built.updates.tuitions.length} mensalidades pagas, ${built.updates.promotions.length} pendentes → vencidas, ${built.updates.expenses.length} despesas, ${built.updates.service_charges.length} cobranças de serviço`);
  } else throw new Error(`modo desconhecido no perfil: ${profile.mode}`);

  const mismatch = expected.perClass.filter((c) => c.expectedStatus && expected.months.some((m) => c.months[m].status !== c.expectedStatus));
  if (mismatch.length)
    throw new Error(`o cenário não produz o status do plano: ${mismatch.map((c) => `${c.key} → ${expected.months.map((m) => c.months[m].status).join("/")} (plano: ${c.expectedStatus})`).join("; ")}`);

  const sql = renderRun({ ...ctx, expected }, body);
  if (args.printSql) log(sql);
  const r = exec(sql, { label: args.apply ? "apply" : "dryrun" });
  const report = args.apply ? (r.ok ? r.rows[0]?.seed_report : null) : extractDryRunReport(r.error);
  if (!report) throw new Error(`execução falhou (nada foi gravado): ${r.error ?? "sem relatório"}`);
  return { mode: args.apply ? "APPLY" : "DRY-RUN", report, expected, ms: r.ms, sqlBytes: Buffer.byteLength(sql) };
}

function printReport({ mode, report, expected, ms, sqlBytes }) {
  const st = { excellent: "Excelente", good: "Bom", warning: "Atenção", critical: "Crítico", nodata: "Sem dados" };
  console.log(`\n${mode} concluído em ${(ms / 1000).toFixed(1)} s · SQL ${(sqlBytes / 1024).toFixed(0)} KB`);
  if (report.bloqueio_apply) console.log(`ATENÇÃO: ${report.bloqueio_apply}`);
  const rows = report.turmas.map((t) => {
    const e = expected.perClass.find((c) => c.class_id === t.class_id);
    return { turma: e?.key ?? t.name, mes: t.m, cap: t.cap ?? "—", ativos: t.active, contratos: t.contracts, mensalidades: t.tuitions,
      ocupacao: t.occ ?? "—", inad_3m: t.rate ?? "s/ hist.", status: st[t.status], plano: st[e?.expectedStatus] ?? "—" };
  });
  const n = (k) => Number(String(k).replace(/\D/g, "")) || 0;
  console.table(rows.sort((a, b) => n(a.turma) - n(b.turma) || (a.mes < b.mes ? -1 : 1)));
  console.log("indicadores (banco):", JSON.stringify(report.indicadores));
  console.log("indicadores (gerador):", JSON.stringify(report.indicadores_esperados));
  console.log("contagens:", JSON.stringify(report.contagens));
  console.log("auditoria adicionada:", report.auditoria_adicionada, JSON.stringify(report.auditoria_por_origem));
  console.log("checksums de outras escolas iguais:", report.checksums_outras_escolas.iguais);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    printReport(main(process.argv.slice(2)));
  } catch (e) {
    console.error(`\nABORTADO: ${e.message}`);
    process.exit(1);
  }
}

