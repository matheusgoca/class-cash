import { describe, it, expect } from "vitest";
import {
  computeDelinquency,
  computeDelinquencyBy,
  monthWindow,
  rollingMonthsWindow,
  delinquencyServerRange,
  formatDelinquencyRate,
  NO_BILLING_HISTORY,
} from "./delinquency";
import { todaySaoPaulo, currentMonthSaoPaulo } from "./dateUtils";

const T = (o: Record<string, unknown> = {}) => ({
  amount: 100,
  final_amount: null as number | null,
  status: "pending",
  due_date: "2026-11-10",
  payment_method: null as string | null,
  ...o,
});
const NOV = monthWindow(2026, 10);
const TODAY = "2026-11-30";

describe("janelas", () => {
  it("mês e 3 meses móveis terminando no mês, inclusive virada de ano", () => {
    expect(monthWindow(2026, 10)).toEqual({ start: "2026-11-01", end: "2026-11-30" });
    expect(rollingMonthsWindow(2026, 10, 3)).toEqual({ start: "2026-09-01", end: "2026-11-30" });
    expect(rollingMonthsWindow(2027, 0, 3)).toEqual({ start: "2026-11-01", end: "2027-01-31" });
    expect(rollingMonthsWindow(2028, 1, 1)).toEqual({ start: "2028-02-01", end: "2028-02-29" });
  });

  it("faixa para o servidor: início da janela até ontem (o que pode ter vencido); vazia se a janela é futura", () => {
    expect(delinquencyServerRange(NOV, TODAY)).toEqual({ start: "2026-11-01", end: "2026-11-29" });
    expect(delinquencyServerRange(monthWindow(2026, 9), TODAY)).toEqual({ start: "2026-10-01", end: "2026-10-31" });
    expect(delinquencyServerRange(monthWindow(2026, 11), TODAY)).toBeNull();
    expect(delinquencyServerRange(NOV, "2026-11-01")).toBeNull();
  });
});

describe("computeDelinquency: vencido e não pago ÷ vencido (pago + não pago)", () => {
  it("conta pelo valor (getTuitionValue) só o que já venceu na janela", () => {
    const r = computeDelinquency(
      [
        T({ status: "paid", final_amount: 90, due_date: "2026-11-05" }), // vencida e paga: 90 no denominador
        T({ status: "overdue", amount: 30, due_date: "2026-11-10" }), // vencida e não paga
        T({ status: "pending", amount: 20, due_date: "2026-11-29" }), // pendente já vencida (ontem) conta como vencida
        T({ status: "pending", amount: 999, due_date: "2026-11-30" }), // vence hoje: ainda não venceu
        T({ status: "paid", final_amount: 999, due_date: "2026-11-30" }), // paga antes de vencer: fora
      ],
      NOV,
      TODAY,
    );
    expect(r.overdue).toBe(50);
    expect(r.dued).toBe(140);
    expect(r.rate).toBeCloseTo((50 / 140) * 100);
  });

  it("canceladas e bolsa 100% ficam fora do numerador e do denominador", () => {
    const base = [T({ status: "paid", final_amount: 100, due_date: "2026-11-05" }), T({ status: "overdue", due_date: "2026-11-05" })];
    const sem = computeDelinquency(base, NOV, TODAY);
    const com = computeDelinquency(
      [
        ...base,
        T({ status: "cancelled", amount: 5000, due_date: "2026-11-05" }),
        T({ status: "paid", payment_method: "bolsa", amount: 800, due_date: "2026-11-05" }),
        T({ status: "overdue", payment_method: " Bolsa ", amount: 900, due_date: "2026-11-05" }),
      ],
      NOV,
      TODAY,
    );
    expect(com).toEqual(sem);
    expect(sem.rate).toBe(50);
  });

  it("fora da janela não conta (mês anterior e seguinte)", () => {
    const r = computeDelinquency(
      [T({ status: "overdue", due_date: "2026-10-31" }), T({ status: "overdue", due_date: "2026-12-01" }), T({ status: "paid", due_date: "2026-11-01" })],
      NOV,
      "2027-01-10",
    );
    expect(r).toEqual({ overdue: 0, dued: 100, rate: 0 });
  });

  it("limites da janela: primeiro e último dia contam", () => {
    const r = computeDelinquency(
      [T({ status: "overdue", due_date: "2026-11-01" }), T({ status: "overdue", due_date: "2026-11-30" }), T({ status: "paid", due_date: "2026-11-15" })],
      NOV,
      "2026-12-05",
    );
    expect(r).toEqual({ overdue: 200, dued: 300, rate: (200 / 300) * 100 });
  });

  it("sem base de cobrança na janela: taxa null (Sem histórico de cobrança), nunca 0", () => {
    expect(computeDelinquency([], NOV, TODAY).rate).toBeNull();
    expect(computeDelinquency([T({ status: "pending", due_date: "2026-11-30" })], NOV, TODAY).rate).toBeNull();
    expect(computeDelinquency([T({ status: "cancelled", due_date: "2026-11-05" })], NOV, TODAY).rate).toBeNull();
    expect(computeDelinquency([T({ status: "overdue", due_date: "2026-11-05" })], monthWindow(2026, 11), TODAY).rate).toBeNull();
  });

  it("mudança de mês: o mesmo dado dá resultados diferentes conforme a janela", () => {
    const rows = [T({ status: "overdue", due_date: "2026-10-10" }), T({ status: "paid", due_date: "2026-11-10" })];
    expect(computeDelinquency(rows, monthWindow(2026, 9), TODAY).rate).toBe(100);
    expect(computeDelinquency(rows, NOV, TODAY).rate).toBe(0);
    expect(computeDelinquency(rows, rollingMonthsWindow(2026, 10, 3), TODAY).rate).toBe(50);
  });

  it("mais de 1.000 mensalidades", () => {
    const rows = [
      ...Array.from({ length: 1500 }, () => T({ status: "paid", final_amount: 10, due_date: "2026-11-05" })),
      ...Array.from({ length: 500 }, () => T({ status: "overdue", amount: 10, due_date: "2026-11-05" })),
      ...Array.from({ length: 700 }, () => T({ status: "pending", amount: 10, due_date: "2026-12-05" })),
    ];
    const r = computeDelinquency(rows, rollingMonthsWindow(2026, 11, 3), TODAY);
    expect(r).toEqual({ overdue: 5000, dued: 20000, rate: 25 });
  });

  it("status pending, overdue e paid com a mesma data e valor", () => {
    const r = computeDelinquency(
      [T({ status: "pending", due_date: "2026-11-10" }), T({ status: "overdue", due_date: "2026-11-10" }), T({ status: "paid", due_date: "2026-11-10" })],
      NOV,
      TODAY,
    );
    expect(r.overdue).toBe(200);
    expect(r.dued).toBe(300);
  });
});

describe("computeDelinquencyBy (por turma)", () => {
  it("agrupa pela chave; linha sem chave fica de fora; chave sem base devolve null", () => {
    const r = computeDelinquencyBy(
      [
        { ...T({ status: "overdue", due_date: "2026-11-05" }), key: "A" },
        { ...T({ status: "paid", due_date: "2026-11-05" }), key: "A" },
        { ...T({ status: "pending", due_date: "2026-12-05" }), key: "B" },
        { ...T({ status: "overdue", due_date: "2026-11-05" }), key: null },
      ],
      NOV,
      TODAY,
    );
    expect(r.A.rate).toBe(50);
    expect(r.B.rate).toBeNull();
    expect(Object.keys(r).sort()).toEqual(["A", "B"]);
  });
});

describe("formatDelinquencyRate", () => {
  it("1 casa em pt-BR; null vira Sem histórico de cobrança", () => {
    expect(formatDelinquencyRate(24.66)).toBe("24,7%");
    expect(formatDelinquencyRate(0)).toBe("0,0%");
    expect(formatDelinquencyRate(null)).toBe(NO_BILLING_HISTORY);
    expect(NO_BILLING_HISTORY).toBe("Sem histórico de cobrança");
  });
});

describe("datas de São Paulo (não UTC)", () => {
  it("01:30 UTC de 1º/12 ainda é 30/11 em São Paulo", () => {
    const now = new Date("2026-12-01T01:30:00Z");
    expect(now.toISOString().slice(0, 10)).toBe("2026-12-01");
    expect(todaySaoPaulo(now)).toBe("2026-11-30");
    expect(currentMonthSaoPaulo(now)).toBe("2026-11");
  });
  it("03:00 UTC de 1º/12 já é 1º/12 em São Paulo", () => {
    expect(todaySaoPaulo(new Date("2026-12-01T03:00:00Z"))).toBe("2026-12-01");
    expect(currentMonthSaoPaulo(new Date("2026-12-01T03:00:00Z"))).toBe("2026-12");
  });
});
