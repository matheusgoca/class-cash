import { describe, it, expect } from "vitest";
import { analysisMonths, occupancyBars, formatThousands } from "./dashboardAnalysis";

describe("janela da Análise", () => {
  it("mês fechado: os 6 meses terminando nele", () => {
    expect(analysisMonths("2026-11", "2026-12-01").map((m) => m.key)).toEqual(["2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"]);
  });
  it("mês em andamento: os 6 meses fechados anteriores, atravessando o ano", () => {
    const m = analysisMonths("2027-02", "2027-02-10");
    expect(m.map((x) => x.key)).toEqual(["2026-08", "2026-09", "2026-10", "2026-11", "2026-12", "2027-01"]);
    expect(m[4].name).toBe("dez/26");
  });
});

describe("ocupação por turma", () => {
  it("da menor para a maior; sem capacidade no fim com rótulo", () => {
    const bars = occupancyBars(
      [
        { id: "a", name: "Turma A", max_capacity: 20 },
        { id: "b", name: "Turma B", max_capacity: null },
        { id: "c", name: "Turma C", max_capacity: 10 },
        { id: "d", name: "Turma D", max_capacity: 0 },
      ],
      { a: 18, b: 5, c: 3 },
    );
    expect(bars.map((b) => b.name)).toEqual(["Turma C", "Turma A", "Turma B", "Turma D"]);
    expect(bars[0]).toMatchObject({ alunos: 3, capacidade: 10, ocupacao: 30, rotulo: "3/10 · 30%" });
    expect(bars[2]).toMatchObject({ capacidade: 0, ocupacao: null, rotulo: "5 alunos · sem capacidade" });
    expect(bars[3].rotulo).toBe("0 alunos · sem capacidade");
  });
});

describe("milhares", () => {
  it("arredonda e mantém o sinal", () => {
    expect(formatThousands(12400)).toBe("R$ 12 mil");
    expect(formatThousands(-3600)).toBe("−R$ 4 mil");
    expect(formatThousands(1250000)).toBe("R$ 1.250 mil");
  });
});
