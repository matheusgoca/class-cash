import { describe, it, expect } from "vitest";
import { classHealthChips, MAX_HEALTH_CHIPS } from "./classHealthChips";
import { OCCUPANCY_CUTS, DEFAULT_RATE_CUTS } from "./classHealth";

const chips = (occupancyPct: number | null, defaultRate: number | null, studentsWithoutContract = 0) =>
  classHealthChips({ occupancyPct, defaultRate, studentsWithoutContract, oldOverdueStudents: 0 });
const kinds = (...a: Parameters<typeof chips>) => chips(...a).map((c) => c.kind);

describe("classHealthChips: cortes (os mesmos do status)", () => {
  it("ocupação: 72% sem etiqueta; 54% Atenção; abaixo de 40% Crítico; exatamente no corte de Bom, sem etiqueta", () => {
    expect(kinds(72, 2)).toEqual(["ok"]);
    expect(chips(54, 2)[0]).toEqual({ kind: "occupancy", tone: "warning", label: "Ocupação baixa · 54%" });
    expect(chips(39.9, 2)[0].tone).toBe("critical");
    expect(chips(OCCUPANCY_CUTS.warning, 2)[0].tone).toBe("warning");
    expect(kinds(OCCUPANCY_CUTS.good, 2)).toEqual(["ok"]);
    expect(kinds(OCCUPANCY_CUTS.good - 0.1, 2)).toEqual(["occupancy"]);
  });

  it("inadimplência: 5% e 12% sem etiqueta; 24,7% Atenção; 30% Crítico; exatamente 15% já é Atenção", () => {
    expect(kinds(90, 5)).toEqual(["ok"]);
    expect(kinds(90, 12)).toEqual(["ok"]);
    expect(chips(90, 24.7)[0]).toEqual({ kind: "delinquency", tone: "warning", label: "Inadimplência 24,7% · 3 meses" });
    expect(chips(90, DEFAULT_RATE_CUTS.warning)[0].tone).toBe("critical");
    expect(chips(90, DEFAULT_RATE_CUTS.good)[0].kind).toBe("delinquency");
    expect(kinds(90, DEFAULT_RATE_CUTS.good - 0.1)).toEqual(["ok"]);
  });

  it("sem histórico (taxa null): etiqueta neutra, nunca junto com a de inadimplência", () => {
    expect(chips(90, null)).toEqual([{ kind: "no-billing", tone: "neutral", label: "Sem histórico de cobrança" }]);
  });

  it("capacidade não definida (ocupação null): sem etiqueta de ocupação", () => {
    expect(kinds(null, 2)).toEqual(["ok"]);
  });
});

describe("classHealthChips: ordem fixa", () => {
  it("causa do status primeiro, depois a outra causa, depois as informativas", () => {
    expect(kinds(54, 36, 2)).toEqual(["delinquency", "occupancy", "without-contract"]);
    expect(kinds(30, 20, 2)).toEqual(["occupancy", "delinquency", "without-contract"]);
  });

  it("empate de patamar segue classHealthStatus (ocupação primeiro)", () => {
    expect(kinds(50, 20)).toEqual(["occupancy", "delinquency"]);
    expect(kinds(30, 40)).toEqual(["occupancy", "delinquency"]);
  });

  it("informativas: sem contrato antes de sem histórico; no máximo 3", () => {
    expect(kinds(54, null, 3)).toEqual(["occupancy", "without-contract", "no-billing"]);
    expect(kinds(90, null, 1)).toEqual(["without-contract", "no-billing"]);
    expect(chips(54, null, 3).length).toBeLessThanOrEqual(MAX_HEALTH_CHIPS);
  });

  it("singular e plural de alunos sem contrato", () => {
    expect(chips(90, 2, 1)[0].label).toBe("1 aluno sem contrato ativo");
    expect(chips(90, 2, 4)[0].label).toBe("4 alunos sem contrato ativo");
  });

  it("nenhuma etiqueta: 'Sem alertas' em verde", () => {
    expect(chips(95, 1)).toEqual([{ kind: "ok", tone: "ok", label: "Sem alertas" }]);
  });
});
