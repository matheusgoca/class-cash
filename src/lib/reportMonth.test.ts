import { describe, it, expect } from "vitest";
import { closedMonthsWindow, defaultView, isPartialView, monthStateChip, negativeInRed, parseReportMonth, parseReportTab, parseReportView } from "./reportMonth";

const TODAY = "2026-12-09"; // mês em andamento: dezembro de 2026

describe("estado do mês e regime", () => {
  it("chip de estado", () => {
    expect(monthStateChip("2026-12", TODAY)).toBe("Em andamento · dia 9 de 31");
    expect(monthStateChip("2026-11", TODAY)).toBe("Mês anterior fechado: novembro de 2026");
    expect(monthStateChip("2026-09", TODAY)).toBe("Mês fechado: setembro de 2026");
    expect(monthStateChip("2027-01", TODAY)).toBe("Mês futuro: janeiro de 2027");
  });
  it("em andamento abre em Previsto; fechado abre em Realizado; a URL vale quando válida", () => {
    expect(defaultView("current")).toBe("previsto");
    expect(defaultView("future")).toBe("previsto");
    expect(defaultView("closed")).toBe("realizado");
    expect(parseReportView(null, "closed")).toBe("realizado");
    expect(parseReportView("previsto", "closed")).toBe("previsto");
    expect(parseReportView("lixo", "current")).toBe("previsto");
  });
  it("vermelho só no Previsto e no Realizado de mês fechado; Realizado em andamento é parcial e neutro", () => {
    expect(negativeInRed("previsto", "current")).toBe(true);
    expect(negativeInRed("previsto", "closed")).toBe(true);
    expect(negativeInRed("realizado", "closed")).toBe(true);
    expect(negativeInRed("realizado", "current")).toBe(false);
    expect(negativeInRed("realizado", "future")).toBe(false);
    expect(isPartialView("realizado", "current")).toBe(true);
    expect(isPartialView("realizado", "closed")).toBe(false);
    expect(isPartialView("previsto", "current")).toBe(false);
  });
  it("parâmetros inválidos da URL caem no padrão", () => {
    expect(parseReportTab("inadimplencia")).toBe("inadimplencia");
    expect(parseReportTab("lixo")).toBe("rentabilidade");
    expect(parseReportTab(null)).toBe("rentabilidade");
    expect(parseReportMonth("2026-13", "2026-12")).toBe("2026-12");
    expect(parseReportMonth("26-11", "2026-12")).toBe("2026-12");
    expect(parseReportMonth("2026-11", "2026-12")).toBe("2026-11");
  });
});

describe("janela das barras de 6 meses fechados", () => {
  it("mês fechado: termina nele", () => {
    expect(closedMonthsWindow("2026-10", TODAY)).toEqual(["2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10"]);
  });
  it("mês em andamento ou futuro: termina no último mês fechado, nunca inclui o corrente", () => {
    const expected = ["2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"];
    expect(closedMonthsWindow("2026-12", TODAY)).toEqual(expected);
    expect(closedMonthsWindow("2027-03", TODAY)).toEqual(expected);
    expect(closedMonthsWindow("2026-12", TODAY)).not.toContain("2026-12");
  });
  it("vira o ano", () => {
    expect(closedMonthsWindow("2027-02", "2027-03-01")).toEqual(["2026-09", "2026-10", "2026-11", "2026-12", "2027-01", "2027-02"]);
    expect(closedMonthsWindow("2027-03", "2027-03-01")).toEqual(["2026-09", "2026-10", "2026-11", "2026-12", "2027-01", "2027-02"]);
  });
});
