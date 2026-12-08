import { describe, it, expect } from "vitest";
import { actionsFor, ALL_MONTHS, chargeKind, chargeTotals, dueHint, listScope, matchesChip, matchesFilters, parseChip, serviceStrip, sortDefault, type ListCharge } from "./serviceList";
import { isTuitionLate } from "./delinquency";
import { calculateMonthlyBalance } from "./financialBalance";

// Escola fictícia; "hoje" fixo passado às funções.
const today = "2026-12-07";
let n = 0;
const c = (o: Partial<ListCharge>): ListCharge => ({
  id: `c${n++}`, amount: 100, due_date: "2026-12-10", paid_date: null, status: "pending", student_id: `s${n}`, service_id: "uni",
  studentName: `Aluno ${n}`, serviceName: "Uniforme", payment_method: null, description: null, ...o,
});

const rows = [
  c({ due_date: "2026-12-02", status: "paid", paid_date: "2026-12-02", amount: 300 }),
  c({ due_date: "2026-12-03", amount: 50, service_id: "pas", serviceName: "Passeio" }), // vencida
  c({ due_date: "2026-12-05", status: "overdue", amount: 70 }), // vencida
  c({ due_date: "2026-12-07", amount: 20, student_id: "s-dup" }), // vence hoje: a vencer
  c({ due_date: "2026-12-20", amount: 40, student_id: "s-dup" }), // a vencer, mesmo aluno
  c({ due_date: "2026-12-15", status: "cancelled", amount: 9999 }),
  c({ due_date: "2026-11-20", status: "paid", paid_date: "2026-12-01", amount: 500 }), // de novembro, paga em dezembro
  c({ due_date: "2026-11-10", status: "overdue", amount: 15 }), // vencida de novembro
  c({ due_date: "2027-01-10", amount: 80 }),
];

describe("classificação (função única de vencida)", () => {
  it("paga, atrasada, a vencer e cancelada", () => {
    expect(rows.map((r) => chargeKind(r, today))).toEqual(["paid", "late", "late", "upcoming", "upcoming", "cancelled", "paid", "late", "upcoming"]);
  });
  it("vencida é exatamente isTuitionLate", () => {
    for (const r of rows.filter((x) => x.status !== "paid" && x.status !== "cancelled")) expect(chargeKind(r, today) === "late").toBe(isTuitionLate(r, today));
  });
});

describe("cartões", () => {
  it("dezembro: em aberto, a vencer, vencidas, recebido por data de pagamento e serviço com mais receita", () => {
    const t = chargeTotals(rows, "2026-12", today);
    expect(t.open).toEqual({ count: 4, value: 180 });
    expect(t.upcoming).toEqual({ count: 2, value: 60 });
    expect(t.late).toEqual({ count: 2, value: 120 });
    expect(t.received).toEqual({ count: 2, value: 800 });
    expect(t.topService).toEqual({ key: "uni", name: "Uniforme", total: 430, value: 130, count: 3, students: 3 });
  });
  it.each(["2026-11", "2026-12", "2027-01", ALL_MONTHS])("%s: Em aberto = A vencer + Vencidas (valor e quantidade)", (m) => {
    const t = chargeTotals(rows, m, today);
    expect(t.upcoming.value + t.late.value).toBe(t.open.value);
    expect(t.upcoming.count + t.late.count).toBe(t.open.count);
  });
  it("Recebido no mês é o mesmo número dos 'Serviços recebidos' do Dashboard", () => {
    for (const [year, month, key] of [[2026, 11, "2026-12"], [2026, 10, "2026-11"]] as const) {
      const dash = calculateMonthlyBalance({ tuitions: [], serviceCharges: rows, expenses: [], monthlySalaries: 0, year, month });
      expect(chargeTotals(rows, key, today).received.value).toBe(dash.realizedRevenue);
    }
  });
  it("Em aberto + pagas pelo vencimento = previsto de serviços do Dashboard (sem canceladas)", () => {
    const dash = calculateMonthlyBalance({ tuitions: [], serviceCharges: rows, expenses: [], monthlySalaries: 0, year: 2026, month: 11 });
    const scope = listScope(rows, "2026-12");
    const paidByDue = scope.filter((r) => chargeKind(r, today) === "paid").reduce((s, r) => s + r.amount, 0);
    expect(chargeTotals(rows, "2026-12", today).open.value + paidByDue).toBe(dash.forecastRevenue);
  });
});

describe("lista, chips e faixa por serviço", () => {
  it("chips: a cancelada só aparece em Todas; Em aberto + Pagas + Canceladas = Todas; Atrasadas dentro de Em aberto", () => {
    const scope = listScope(rows, "2026-12");
    const count = (chip: Parameters<typeof matchesChip>[1]) => scope.filter((r) => matchesChip(r, chip, today)).length;
    const cancelled = scope.filter((r) => chargeKind(r, today) === "cancelled").length;
    expect([count(""), count("em-aberto"), count("atrasadas"), count("pagas"), cancelled]).toEqual([6, 4, 2, 1, 1]);
    expect(count("em-aberto") + count("pagas") + cancelled).toBe(count(""));
    expect(parseChip("x")).toBe("");
  });
  it("ações por estado: não paga, com e sem assinatura ativa; paga; cancelada", () => {
    expect(actionsFor(c({}), today)).toEqual(["receive", "edit", "cancel"]);
    expect(actionsFor(c({ student_service_id: "sub", subscription_active: true }), today)).toEqual(["receive", "edit", "cancel", "cancel-subscription"]);
    expect(actionsFor(c({ student_service_id: "sub", subscription_active: false }), today)).toEqual(["receive", "edit", "cancel"]);
    expect(actionsFor(c({ status: "paid", paid_date: today }), today)).toEqual(["reverse"]);
    expect(actionsFor(c({ status: "cancelled" }), today)).toEqual([]);
  });
  it("a soma do em aberto da faixa é o Em aberto", () => {
    const strip = serviceStrip(rows, "2026-12", today);
    expect(strip.map((s) => [s.name, s.total, s.value, s.count])).toEqual([["Uniforme", 430, 130, 3], ["Passeio", 50, 50, 1]]);
    expect(strip.reduce((s, x) => s + x.value, 0)).toBe(chargeTotals(rows, "2026-12", today).open.value);
  });
  it("cartão: ranqueia pelo total cobrado, não pelo em aberto", () => {
    const set = [
      c({ service_id: "a", serviceName: "Alfa", amount: 500, status: "paid", paid_date: "2026-12-02" }), // total 500, aberto 0
      c({ service_id: "b", serviceName: "Beta", amount: 300 }), // total 300, aberto 300
    ];
    expect(chargeTotals(set, "2026-12", today).topService).toMatchObject({ name: "Alfa", total: 500, value: 0 });
  });
  it("empate no total: desempate pelo nome; sem cobrança no mês: sem serviço", () => {
    const set = [c({ service_id: "z", serviceName: "Zeta", amount: 200 }), c({ service_id: "m", serviceName: "Mu", amount: 200 })];
    expect(serviceStrip(set, "2026-12", today).map((s) => s.name)).toEqual(["Mu", "Zeta"]);
    expect(chargeTotals(set, "2026-12", today).topService?.name).toBe("Mu");
    expect(chargeTotals(set, "2027-03", today).topService).toBeNull();
  });
  it("mês encerrado com serviço 100% pago aparece na faixa com R$ 0 em aberto", () => {
    const set = [c({ service_id: "p", serviceName: "Passeio", due_date: "2026-11-05", status: "paid", paid_date: "2026-11-05", amount: 90 })];
    expect(serviceStrip(set, "2026-11", today)).toEqual([{ key: "p", name: "Passeio", total: 90, value: 0, count: 0, students: 1 }]);
  });
  it("busca por aluno ou serviço e filtro de serviço", () => {
    expect(matchesFilters(c({ studentName: "Bia", serviceName: "Passeio" }), { search: "pass" })).toBe(true);
    expect(matchesFilters(c({ service_id: "pas" }), { servico: "uni" })).toBe(false);
  });
  it("ordem padrão: atrasadas, depois vencimento", () => {
    expect(sortDefault(listScope(rows, "2026-12"), today).map((r) => r.due_date)).toEqual(["2026-12-03", "2026-12-05", "2026-12-07", "2026-12-20", "2026-12-02", "2026-12-15"]);
  });
  it("texto sob o vencimento", () => {
    expect(dueHint(c({ due_date: today }), today)?.text).toBe("hoje");
    expect(dueHint(c({ due_date: "2026-12-09" }), today)?.text).toBe("em 2 dias");
    expect(dueHint(c({ due_date: "2026-12-06" }), today)).toEqual({ text: "há 1 dia", tone: "late" });
    expect(dueHint(c({ status: "paid", paid_date: "2026-12-04" }), today)?.text).toBe("paga em 04/12");
  });
});
