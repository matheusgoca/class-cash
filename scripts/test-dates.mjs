#!/usr/bin/env node
// Varredura de datas: roda a suíte inteira com o relógio fixado em datas de borda e falha se algum teste depender do
// dia real (como o FinancialMetrics.paging, que quebrava todo dia 1º). Uso: `npm run test:dates` ou, para uma data só,
// `npm run test:dates -- 2027-01-01T02:30:00Z`. Não entra no CI (roda a suíte ~20 vezes); use antes de mexer em datas.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EDGE_DATES, buildVitestCommand, classifyRun, finalMessage, relativeTestFile } from "./test-dates-lib.mjs";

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
