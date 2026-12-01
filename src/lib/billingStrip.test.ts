import { describe, it, expect } from "vitest";
import { computeBillingStrip, billingServerFilter } from "./billingStrip";

const today = "2026-05-10";
const may = { start: "2026-05-01", end: "2026-05-31" };
const r = (o: Partial<{ amount: number; final_amount: number | null; status: string; due_date: string; paid_date: string | null; payment_method: string | null }>) => ({
  amount: 100, final_amount: null, status: "pending", due_date: today, paid_date: null, payment_method: null, ...o,
});

describe("faixa de cobrança", () => {
  it("vencidas (qualquer mês), hoje, próximos 7 dias e pagas no mês", () => {
    const s = computeBillingStrip(
      [
        r({ status: "overdue", due_date: "2026-01-05" }), // vencida antiga
        r({ status: "pending", due_date: "2026-05-09" }), // pendente já vencida (job da madrugada ainda não rodou)
        r({ status: "pending", due_date: today, amount: 200 }), // vence hoje
        r({ status: "pending", due_date: "2026-05-11" }),
        r({ status: "pending", due_date: "2026-05-17", amount: 50 }), // hoje + 7: entra
        r({ status: "pending", due_date: "2026-05-18" }), // hoje + 8: fora
        r({ status: "cancelled", due_date: "2026-05-01" }), // fora
        r({ status: "overdue", due_date: "2026-05-01", payment_method: "bolsa" }), // bolsa: fora
        r({ status: "paid", due_date: "2026-05-05", paid_date: "2026-05-05", final_amount: 98 }),
        r({ status: "paid", due_date: "2026-04-05", paid_date: "2026-04-30" }), // paga em abril: fora
        r({ status: "paid", due_date: "2026-05-05", paid_date: "2026-05-05", amount: 0, final_amount: 0, payment_method: "bolsa" }), // bolsa: fora
      ],
      today,
      may,
    );
    expect(s).toEqual({
      overdue: { count: 2, value: 200 },
      dueToday: { count: 1, value: 200 },
      next7Days: { count: 2, value: 150 },
      paidInMonth: { count: 1, value: 98 },
    });
  });
  it("filtro do servidor: em aberto até hoje + 7 ou paga no mês", () => {
    expect(billingServerFilter(today, may)).toBe(
      "and(status.eq.pending,due_date.lte.2026-05-17),and(status.eq.overdue,due_date.lte.2026-05-17),and(status.eq.paid,paid_date.gte.2026-05-01,paid_date.lte.2026-05-31)",
    );
  });
});
