import { describe, it, expect, vi, afterEach } from "vitest";
import { EDGE_DATES } from "../../scripts/test-dates-lib.mjs";
import { computeDelinquency, isTuitionLate } from "./delinquency";
import { addDaysToDateStr, todaySaoPaulo } from "./dateUtils";

const t = (over: Record<string, unknown>) => ({ status: "pending", due_date: "2026-01-10", amount: 100, ...over });

afterEach(() => vi.useRealTimers());

describe("isTuitionLate: mensalidade atrasada, no padrão da inadimplência", () => {
  it("pendente ou atrasada com vencimento antes de hoje", () => {
    expect(isTuitionLate(t({}), "2026-01-11")).toBe(true);
    expect(isTuitionLate(t({ status: "overdue" }), "2026-01-11")).toBe(true);
  });
  it("no dia do vencimento ainda não está atrasada", () => {
    expect(isTuitionLate(t({}), "2026-01-10")).toBe(false);
  });
  it("paga, cancelada ou bolsa 100% nunca", () => {
    for (const over of [{ status: "paid" }, { status: "cancelled" }, { payment_method: "bolsa" }]) {
      expect(isTuitionLate(t(over), "2026-02-01")).toBe(false);
    }
  });
  it("marcada como atrasada com vencimento futuro: não venceu", () => {
    expect(isTuitionLate(t({ status: "overdue", due_date: "2026-03-01" }), "2026-02-01")).toBe(false);
  });
  it.each(EDGE_DATES as string[])("em %s concorda com a base da inadimplência", (iso) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(iso));
    const today = todaySaoPaulo();
    for (const delta of [-1, 0, 1]) {
      const row = t({ due_date: addDaysToDateStr(today, delta) });
      const inBase = computeDelinquency([row], { start: "2000-01-01", end: "2100-01-01" }, today).overdue > 0;
      expect(isTuitionLate(row)).toBe(inBase);
      expect(isTuitionLate(row)).toBe(delta < 0);
    }
  });
});
