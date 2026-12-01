#!/usr/bin/env node
// Varredura de datas: roda a suíte inteira com o relógio fixado em datas de borda e falha se algum teste depender do
// dia real (como o FinancialMetrics.paging, que quebrava todo dia 1º). Uso: `npm run test:dates` ou, para uma data só,
// `npm run test:dates -- 2027-01-01T02:30:00Z`. Não entra no CI (roda a suíte ~20 vezes); use antes de mexer em datas.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// UTC. "02:30Z" = 23:30 do dia anterior em São Paulo (UTC já virou o dia, São Paulo não).
export const EDGE_DATES = [
  "2026-11-15T15:00:00Z", // meio do mês (controle)
  "2026-12-01T12:00:00Z", // dia 1º
  "2026-12-01T02:30:00Z", // virada de UTC, ainda dia 30/11 em São Paulo
  "2026-11-30T12:00:00Z", // fim de mês de 30 dias
  "2027-01-31T12:00:00Z", // dia 31 (setMonth(-1) em dia 31 é armadilha clássica)
  "2027-03-31T12:00:00Z", // dia 31 depois de fevereiro
  "2027-02-28T12:00:00Z", // fim de fevereiro em ano comum
  "2027-03-01T12:00:00Z", // dia 1º depois de fevereiro
  "2028-02-29T12:00:00Z", // 29/02 de ano bissexto
  "2026-12-31T12:00:00Z", // 31/12
  "2026-12-31T23:30:00Z", // 31/12 à noite (20:30 em São Paulo)
  "2027-01-01T02:30:00Z", // virada de ano em UTC, ainda 31/12 em São Paulo
  "2027-01-01T12:00:00Z", // 01/01
];

const dates = process.argv.slice(2).length ? process.argv.slice(2) : EDGE_DATES;
const dir = mkdtempSync(join(tmpdir(), "test-dates-"));
const out = join(dir, "report.json");
let failedDates = 0;

try {
  for (const date of dates) {
    const r = spawnSync(
      "npx",
      ["vitest", "run", "--config", "scripts/test-dates/vitest.dates.config.ts", "--reporter=json", `--outputFile=${out}`],
      { env: { ...process.env, FAKE_NOW: date }, stdio: "ignore" },
    );
    let report;
    try {
      report = JSON.parse(readFileSync(out, "utf8"));
    } catch {
      console.log(`${date}  ERRO: a suíte não gerou relatório (código ${r.status})`);
      failedDates++;
      continue;
    }
    const failures = report.testResults.flatMap((f) =>
      f.assertionResults.filter((t) => t.status === "failed").map((t) => `${f.name.split(process.cwd() + "/")[1]} :: ${t.fullName}`),
    );
    console.log(`${date}  ${report.numPassedTests} ok, ${report.numFailedTests} falha(s)`);
    for (const f of failures) console.log(`    ${f}`);
    if (report.numFailedTests > 0 || r.status !== 0) failedDates++;
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}

if (failedDates > 0) {
  console.error(`\n${failedDates} data(s) com falha: algum teste depende do dia real. Fixe o relógio do teste com vi.useFakeTimers({ toFake: ["Date"] }) + vi.setSystemTime.`);
  process.exit(1);
}
console.log(`\nSuíte estável nas ${dates.length} datas.`);
