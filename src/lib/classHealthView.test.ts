import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { HEALTH_ORDER, HEALTH_VIEW, isHealthStatus } from "./classHealthView";
import { STATUS_ORDER, statusFilterChips } from "./classHealthOrder";

describe("apresentação única da saúde da turma", () => {
  it("rótulos, tons e ordem: Crítico, Atenção, Bom, Excelente, Sem dados", () => {
    expect(HEALTH_ORDER).toEqual(["critical", "warning", "good", "excellent", "nodata"]);
    expect(HEALTH_ORDER.map((s) => HEALTH_VIEW[s].label)).toEqual(["Crítico", "Atenção", "Bom", "Excelente", "Sem dados"]);
    expect(HEALTH_ORDER.map((s) => HEALTH_VIEW[s].tone)).toEqual(["perigo", "atencao", "sucesso", "excelente", "neutro"]);
  });

  it("borda por token: Excelente = previsto, Bom = pago, Atenção = atenção, Crítico = atraso, Sem dados = neutro", () => {
    expect(HEALTH_ORDER.map((s) => HEALTH_VIEW[s].borderClass)).toEqual([
      "border-t-status-atraso", "border-t-status-atencao", "border-t-status-pago", "border-t-status-previsto", "border-t-border",
    ]);
  });

  it("nenhum hex solto na apresentação", () => {
    expect(readFileSync("src/lib/classHealthView.ts", "utf-8")).not.toMatch(/#[0-9A-Fa-f]{6}\b/);
  });

  it("o Dashboard usa a mesma ordem e os mesmos rótulos de chip", () => {
    expect(STATUS_ORDER).toBe(HEALTH_ORDER);
    const classes = HEALTH_ORDER.map((status) => ({ name: status, status, defaultRate: null }));
    expect(statusFilterChips(classes).map((c) => c.label)).toEqual(["Todas", "Críticas", "Atenção", "Bom", "Excelente", "Sem dados"]);
  });

  it("isHealthStatus aceita só os cinco status", () => {
    expect(isHealthStatus("critical")).toBe(true);
    expect(isHealthStatus("nodata")).toBe(true);
    expect(isHealthStatus("all")).toBe(false);
    expect(isHealthStatus(undefined)).toBe(false);
  });
});
