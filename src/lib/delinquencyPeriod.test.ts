// Janela única da inadimplência: os 3 últimos meses FECHADOS até o mês escolhido. Mês em andamento (e futuro) fica fora.
import { describe, it, expect } from "vitest";
import { delinquencyPeriod } from "./delinquency";
import { todaySaoPaulo } from "./dateUtils";
import { shiftMonth } from "./dashboardMonth";

const period = (month: string, today: string) => delinquencyPeriod(month, today);

describe("delinquencyPeriod", () => {
  it.each([
    ["primeiro dia do mês", "2026-12-01"],
    ["meio do mês", "2026-12-10"],
    ["último dia do mês", "2026-12-31"],
  ])("mês em andamento (%s): os 3 meses fechados antes dele", (_, today) => {
    expect(period("2026-12", today)).toEqual({ start: "2026-09-01", end: "2026-11-30", label: "set–nov", selectedClosed: false });
  });

  it("mês fechado: a janela termina nele", () => {
    expect(period("2026-11", "2026-12-10")).toEqual({ start: "2026-09-01", end: "2026-11-30", label: "set–nov", selectedClosed: true });
    expect(period("2026-10", "2026-12-10")).toEqual({ start: "2026-08-01", end: "2026-10-31", label: "ago–out", selectedClosed: true });
  });

  it("no dia 1º o mês que acabou de virar já é fechado", () => {
    expect(period("2026-11", "2026-12-01").end).toBe("2026-11-30");
    expect(period("2026-11", "2026-11-30")).toMatchObject({ start: "2026-08-01", end: "2026-10-31", selectedClosed: false });
  });

  it("mês futuro é tratado como mês em andamento", () => {
    expect(period("2027-01", "2026-12-10")).toEqual(period("2026-12", "2026-12-10"));
    expect(period("2027-08", "2026-12-10")).toEqual(period("2026-12", "2026-12-10"));
  });

  it("virada de ano: janela dentro do ano anterior e janela que cruza o ano (rótulo com o ano)", () => {
    expect(period("2027-01", "2027-01-01")).toEqual({ start: "2026-10-01", end: "2026-12-31", label: "out–dez", selectedClosed: false });
    expect(period("2027-01", "2027-03-15")).toEqual({ start: "2026-11-01", end: "2027-01-31", label: "nov/2026–jan/2027", selectedClosed: true });
  });

  it("fevereiro bissexto: fechado termina em 29/02; em andamento fica fora", () => {
    expect(period("2028-02", "2028-03-01")).toEqual({ start: "2027-12-01", end: "2028-02-29", label: "dez/2027–fev/2028", selectedClosed: true });
    expect(period("2028-02", "2028-02-29")).toMatchObject({ start: "2027-11-01", end: "2028-01-31" });
  });

  // Sem relógio fixo de propósito: o `npm run test:dates` passa por aqui com cada data de borda.
  it("qualquer que seja hoje, o mês em andamento nunca entra e a janela tem 3 meses inteiros", () => {
    const today = todaySaoPaulo();
    const current = today.slice(0, 7);
    for (const month of [current, shiftMonth(current, 1), shiftMonth(current, -1)]) {
      const p = period(month, today);
      expect(p.end < `${current}-01`).toBe(true);
      expect(p.start).toBe(`${shiftMonth(p.end.slice(0, 7), -2)}-01`);
    }
  });
});
