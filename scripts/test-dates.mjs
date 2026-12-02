#!/usr/bin/env node
// Varredura de datas: roda a suíte inteira com o relógio fixado em datas de borda e falha se algum teste depender do
// dia real (como o FinancialMetrics.paging, que quebrava todo dia 1º). Uso: `npm run test:dates` ou, para uma data só,
// `npm run test:dates -- 2027-01-01T02:30:00Z`. Não entra no CI (roda a suíte ~20 vezes); use antes de mexer em datas.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildVitestCommand, classifyRun, finalMessage, relativeTestFile } from "./test-dates-lib.mjs";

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
const failed = { tests: 0, run: 0 };

try {
  for (const date of dates) {
    rmSync(out, { force: true }); // sem isto, uma execução sem relatório leria o da data anterior
    const { command, args, shell } = buildVitestCommand(out);
    const r = spawnSync(command, args, { env: { ...process.env, FAKE_NOW: date }, stdio: "ignore", shell });
    let report = null;
    try {
      report = JSON.parse(readFileSync(out, "utf8"));
    } catch {
      // sem relatório: classifyRun explica
    }
    const outcome = classifyRun(r, report);
    if (outcome.kind !== "ok") failed[outcome.kind]++;
    if (!report || r.error) {
      console.log(`${date}  ERRO: ${outcome.detail}`);
      continue;
    }
    console.log(`${date}  ${report.numPassedTests} ok, ${report.numFailedTests} falha(s)`);
    if (outcome.kind === "run") console.log(`    ERRO: ${outcome.detail}`);
    for (const f of report.testResults) {
      for (const t of f.assertionResults.filter((a) => a.status === "failed")) {
        console.log(`    ${relativeTestFile(f.name, process.cwd())} :: ${t.fullName}`);
      }
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}

const message = finalMessage(failed);
if (message) {
  console.error(`\n${message}`);
  process.exit(1);
}
console.log(`\nSuíte estável nas ${dates.length} datas.`);
