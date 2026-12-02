import { describe, it, expect } from "vitest";
import { isContractInForceToday, isContractScheduled, summarizeContracts } from "./contractVigency";
import { todaySaoPaulo } from "./dateUtils";

const today = "2026-11-15";
const C = (o: Record<string, unknown> = {}) => ({
  student_id: "a", status: "active", start_date: "2026-02-01", end_date: "2026-12-31", final_amount: 500 as number | string | null, ...o,
});

describe("contrato em vigor hoje", () => {
  it("hoje = início e hoje = fim contam; um dia fora não conta", () => {
    expect(isContractInForceToday(C({ start_date: today }), today)).toBe(true);
    expect(isContractInForceToday(C({ end_date: today }), today)).toBe(true);
    expect(isContractInForceToday(C({ start_date: today, end_date: today }), today)).toBe(true);
    expect(isContractInForceToday(C({ start_date: "2026-11-16" }), today)).toBe(false);
    expect(isContractInForceToday(C({ end_date: "2026-11-14" }), today)).toBe(false);
  });

  it("só status active", () => {
    expect(isContractInForceToday(C({ status: "suspended" }), today)).toBe(false);
    expect(isContractInForceToday(C({ status: "cancelled" }), today)).toBe(false);
  });

  it("agendado = active com início depois de hoje", () => {
    expect(isContractScheduled(C({ start_date: "2026-11-16" }), today)).toBe(true);
    expect(isContractScheduled(C({ start_date: today }), today)).toBe(false);
    expect(isContractScheduled(C({ start_date: "2027-01-01", status: "cancelled" }), today)).toBe(false);
  });

  it("a data é a de São Paulo: às 02:30 UTC de 1º de janeiro ainda é 31 de dezembro", () => {
    const sp = todaySaoPaulo(new Date("2027-01-01T02:30:00Z"));
    expect(isContractInForceToday(C({ end_date: "2026-12-31" }), sp)).toBe(true);
    expect(isContractScheduled(C({ start_date: "2027-01-01", end_date: "2027-12-31" }), sp)).toBe(true);
  });
});

describe("resumo dos contratos", () => {
  it("renovação com início futuro vai para Agendados e não duplica o aluno na receita", () => {
    const s = summarizeContracts(
      [C({ final_amount: 500 }), C({ start_date: "2027-01-01", end_date: "2027-12-31", final_amount: "550.00" })],
      today,
    );
    expect(s).toEqual({ total: 2, active: 1, activeRevenue: 500, scheduled: 1, suspended: 0, cancelled: 0 });
  });

  it("contrato com fim passado e status active não é ativo nem agendado", () => {
    const s = summarizeContracts([C({ start_date: "2025-01-01", end_date: "2025-12-31" })], today);
    expect(s).toEqual({ total: 1, active: 0, activeRevenue: 0, scheduled: 0, suspended: 0, cancelled: 0 });
  });

  it("suspensos e cancelados são contados à parte e não somam receita", () => {
    const s = summarizeContracts([C({ status: "suspended" }), C({ status: "cancelled" }), C({ final_amount: 0 })], today);
    expect(s).toEqual({ total: 3, active: 1, activeRevenue: 0, scheduled: 0, suspended: 1, cancelled: 1 });
  });

  it("soma final_amount (valor já líquido do desconto)", () => {
    const s = summarizeContracts([C({ final_amount: "450.50" }), C({ student_id: "b", final_amount: 99.5 })], today);
    expect(s.activeRevenue).toBe(550);
  });
});
