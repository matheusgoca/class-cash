// Partes puras do test:dates (montagem do comando e causa da falha), separadas para terem teste.
import { relative } from "node:path";

const VITEST_ARGS = ["vitest", "run", "--config", "scripts/test-dates/vitest.dates.config.ts", "--reporter=json"];

/** No Windows o npx é um .cmd e só roda por shell; aí vai uma linha única, com o caminho do relatório entre aspas. */
export function buildVitestCommand(reportPath, platform = process.platform) {
  if (platform === "win32") {
    return { command: ["npx", ...VITEST_ARGS, `--outputFile="${reportPath}"`].join(" "), args: [], shell: true };
  }
  return { command: "npx", args: [...VITEST_ARGS, `--outputFile=${reportPath}`], shell: false };
}

/** "tests": há teste falho. "run": a suíte não rodou direito (não diz nada sobre a data). `report` null = sem relatório. */
export function classifyRun(result, report) {
  if (result.error) return { kind: "run", detail: `não foi possível executar o npx (${result.error.code ?? result.error.message})` };
  if (!report) return { kind: "run", detail: `a suíte não gerou relatório (código ${result.status})` };
  if (report.numFailedTests > 0) return { kind: "tests" };
  if (result.status !== 0) {
    return { kind: "run", detail: `a suíte saiu com código ${result.status} sem teste falho (arquivo que não carrega ou erro fora de um teste)` };
  }
  return { kind: "ok" };
}

/** Mensagem final conforme o número de datas com cada tipo de falha; null se nenhuma falhou. */
export function finalMessage({ tests, run }) {
  const parts = [];
  if (tests > 0) {
    parts.push(
      `${tests} data(s) com teste falho: algum teste depende do dia real (se passar isolado na mesma data, é instabilidade). ` +
        `Fixe o relógio do teste com vi.useFakeTimers({ toFake: ["Date"] }) + vi.setSystemTime.`,
    );
  }
  if (run > 0) {
    parts.push(
      `${run} data(s) em que a suíte não rodou direito: problema de execução, não de data. ` +
        `Rode "npx vitest run --config scripts/test-dates/vitest.dates.config.ts" para ver o erro.`,
    );
  }
  return parts.length ? parts.join("\n") : null;
}

export function relativeTestFile(file, root) {
  return relative(root, file).replace(/\\/g, "/");
}
