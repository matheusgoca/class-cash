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
  // Folha mensal (D6): 22h em São Paulo no último dia do mês já é o dia seguinte em UTC. É a hora em que "hoje" (a data de
  // inativação gravada pelo banco) e o mês da folha divergem se alguém usar UTC.
  "2026-12-01T01:00:00Z", // 22h de 30/11 em São Paulo (fim de mês de 30 dias)
  "2027-02-01T01:00:00Z", // 22h de 31/01 em São Paulo
  "2028-03-01T01:00:00Z", // 22h de 29/02/2028 em São Paulo (bissexto)
  "2027-01-01T01:30:00Z", // 22h30 de 31/12 em São Paulo (virada de ano)
];

/**
 * Processos do Vitest no test:dates: metade dos núcleos (mínimo 1). Com o padrão (núcleos − 1) os testes com jsdom e
 * userEvent disputam CPU e estouram o tempo com a máquina ocupada (P1 de 07/12). TEST_DATES_WORKERS sobrescreve.
 */
export function datesWorkers(env, cores) {
  const fromEnv = Number(env);
  if (Number.isInteger(fromEnv) && fromEnv > 0) return fromEnv;
  return Math.max(1, Math.floor(cores / 2));
}
