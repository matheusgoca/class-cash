import { describe, it, expect } from "vitest";
import { resolve } from "node:path";
import { buildVitestCommand, classifyRun, datesWorkers, finalMessage, relativeTestFile } from "./test-dates-lib.mjs";

const CONFIG = "scripts/test-dates/vitest.dates.config.ts";

describe("test:dates: comando do vitest", () => {
  it("fora do Windows: npx sem shell, argumentos separados e sem aspas (como era)", () => {
    expect(buildVitestCommand("/tmp/a b/report.json", "linux")).toEqual({
      command: "npx",
      args: ["vitest", "run", "--config", CONFIG, "--reporter=json", "--outputFile=/tmp/a b/report.json"],
      shell: false,
    });
  });
  it("no Windows: uma linha de comando com shell e o caminho do relatório entre aspas", () => {
    expect(buildVitestCommand("C:\\Users\\Nome Composto\\report.json", "win32")).toEqual({
      command: `npx vitest run --config ${CONFIG} --reporter=json --outputFile="C:\\Users\\Nome Composto\\report.json"`,
      args: [],
      shell: true,
    });
  });
});

describe("test:dates: causa da falha", () => {
  const ok = { numFailedTests: 0 };
  it("separa sucesso, falha de teste e falha de execução", () => {
    expect(classifyRun({ status: 0 }, ok)).toEqual({ kind: "ok" });
    expect(classifyRun({ status: 1 }, { numFailedTests: 2 })).toEqual({ kind: "tests" });
    expect(classifyRun({ status: null, error: { code: "ENOENT" } }, null)).toEqual({ kind: "run", detail: "não foi possível executar o npx (ENOENT)" });
    expect(classifyRun({ status: 1 }, null)).toEqual({ kind: "run", detail: "a suíte não gerou relatório (código 1)" });
    expect(classifyRun({ status: 1 }, ok)).toEqual({ kind: "run", detail: "a suíte saiu com código 1 sem teste falho (arquivo que não carrega ou erro fora de um teste)" });
  });
  it("só atribui à data quando há teste falho", () => {
    expect(finalMessage({ tests: 0, run: 0 })).toBeNull();
    expect(finalMessage({ tests: 2, run: 0 })).toContain("depende do dia real");
    expect(finalMessage({ tests: 0, run: 1 })).toContain("não rodou");
    expect(finalMessage({ tests: 0, run: 1 })).not.toContain("dia real");
    const both = finalMessage({ tests: 1, run: 1 });
    expect(both).toContain("depende do dia real");
    expect(both).toContain("não rodou");
  });
});

describe("test:dates: nome do arquivo com falha", () => {
  it("relativo à raiz, com barras normais", () => {
    expect(relativeTestFile(resolve("src/lib/a.test.ts"), process.cwd())).toBe("src/lib/a.test.ts");
  });
});

describe("test:dates: concorrência", () => {
  it("metade dos núcleos, no mínimo 1", () => {
    expect(datesWorkers(undefined, 8)).toBe(4);
    expect(datesWorkers(undefined, 3)).toBe(1);
    expect(datesWorkers(undefined, 1)).toBe(1);
  });
  it("TEST_DATES_WORKERS sobrescreve; valor inválido é ignorado", () => {
    expect(datesWorkers("2", 8)).toBe(2);
    expect(datesWorkers("0", 8)).toBe(4);
    expect(datesWorkers("abc", 8)).toBe(4);
  });
});
