import { describe, it, expect, vi, afterAll } from "vitest";
import {
  actionsFor,
  ALL_MONTHS,
  inMonth,
  dueHint,
  installmentLabel,
  matchesChip,
  monthRange,
  monthTotals,
  overdueByStudent,
  paidShare,
  parseMonthParam,
  sortDefault,
  tuitionKind,
} from "./tuitionList";

// Relógio fixo: 10/05/2026 em São Paulo. Dados fictícios.
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(new Date("2026-05-10T15:00:00Z"));
afterAll(() => vi.useRealTimers());
const TODAY = "2026-05-10";

let n = 0;
const t = (o: Record<string, unknown> = {}) => ({
  id: `t${++n}`,
  student_id: "s1",
  student_name: "Ana",
  class_id: "c1" as string | null,
  class_name: "1º Ano" as string | null,
  amount: 100,
  final_amount: null as number | null,
  status: "pending",
  due_date: "2026-05-20",
  payment_method: null as string | null,
  renegotiation_id: null as string | null,
  ...o,
});

const overdue = t({ id: "atrasada", due_date: "2026-05-01" });
const upcoming = t({ id: "avencer" });
const paid = t({ id: "paga", status: "paid", final_amount: 102, payment_method: "PIX", due_date: "2026-05-05" });
const scholarship = t({ id: "bolsa", status: "paid", amount: 0, final_amount: 0, payment_method: "bolsa" });
const cancelled = t({ id: "cancelada", status: "cancelled" });
const renegotiated = t({ id: "reneg", status: "cancelled", renegotiation_id: "r1" });
const newInstallment = t({ id: "parcela-nova", renegotiation_id: "r1" });

describe("tipo e ações por status", () => {
  it.each([
    [overdue, "overdue", ["receive", "edit"]],
    [upcoming, "upcoming", ["receive", "edit"]],
    [paid, "paid", ["reverse"]],
    [scholarship, "scholarship", []],
    [cancelled, "cancelled", []],
    [renegotiated, "renegotiated", []],
    // Parcela nova de um acordo também tem renegotiation_id, mas segue o próprio status.
    [newInstallment, "upcoming", ["receive", "edit"]],
  ])("%o → %s", (row, kind, actions) => {
    expect(tuitionKind(row, TODAY)).toBe(kind);
    expect(actionsFor(row, TODAY)).toEqual(actions);
  });

  it("vence hoje ainda é 'a vencer'", () => {
    expect(tuitionKind(t({ due_date: TODAY }), TODAY)).toBe("upcoming");
  });

  it("chips: Todas inclui canceladas; Renegociadas só as originais canceladas; Pagas sem bolsa", () => {
    const all = [overdue, upcoming, paid, scholarship, cancelled, renegotiated, newInstallment];
    const ids = (chip: string) => all.filter((r) => matchesChip(r, chip, TODAY)).map((r) => r.id);
    expect(ids("")).toHaveLength(7);
    expect(ids("overdue")).toEqual(["atrasada"]);
    expect(ids("pending")).toEqual(["avencer", "parcela-nova"]);
    expect(ids("paid")).toEqual(["paga"]);
    expect(ids("renegotiated")).toEqual(["reneg"]);
    expect(ids("scholarship")).toEqual(["bolsa"]);
  });
});

describe("etiqueta de parcela de acordo", () => {
  const p = (o: Record<string, unknown>) => t({ renegotiation_id: "r1", description: "Parcela renegociada 2/12", ...o });
  it("parcela gerada pelo acordo mostra i/n, em aberto ou paga", () => {
    expect(installmentLabel(p({}))).toBe("Parcela renegociada 2/12");
    expect(installmentLabel(p({ status: "paid" }))).toBe("Parcela renegociada 2/12");
  });
  it("mensalidade comum e a original cancelada pelo acordo não têm etiqueta", () => {
    expect(installmentLabel(t({ description: "Mensalidade maio 2026" }))).toBeNull();
    expect(installmentLabel(t({ description: "Parcela renegociada 1/3" }))).toBeNull(); // sem acordo vinculado
    expect(installmentLabel(p({ status: "cancelled" }))).toBeNull();
  });
  it("descrição editada: diz que é parcela, sem inventar o número", () => {
    expect(installmentLabel(p({ description: "Acordo com a família" }))).toBe("Parcela renegociada");
  });
});

describe("cartões do mês", () => {
  it("Previsto = Pagas + A vencer + Em atraso, inclusive com multa, desconto, bolsa e cancelada", () => {
    const rows = [
      t({ status: "paid", amount: 1000, final_amount: 1020.5, due_date: "2026-05-02" }), // paga com multa
      t({ status: "paid", amount: 500, final_amount: 480, due_date: "2026-05-03" }), // paga com desconto
      t({ status: "pending", amount: 300.1, due_date: "2026-05-01" }), // atrasada
      t({ status: "pending", amount: 200.2, due_date: "2026-05-28" }), // a vencer
      scholarship,
      cancelled,
    ];
    const m = monthTotals(rows);
    expect(m.paid).toBeCloseTo(1500.5, 2);
    expect(m.overdue).toEqual({ value: 300.1, count: 1 });
    expect(m.upcoming).toBeCloseTo(200.2, 2);
    expect(m.forecast).toBeCloseTo(m.paid + m.upcoming + m.overdue.value, 2);
  });

  it("o mês é o do vencimento; 'todos' não filtra", () => {
    expect(inMonth(t({ due_date: "2026-05-31" }), "2026-05")).toBe(true);
    expect(inMonth(t({ due_date: "2026-06-01" }), "2026-05")).toBe(false);
    expect(inMonth(t({ due_date: "2020-01-01" }), ALL_MONTHS)).toBe(true);
  });

  it("o seletor vai do mais antigo ao mês mais futuro com mensalidade (no mínimo 24 meses até o corrente)", () => {
    expect(monthRange([t({ due_date: "2027-03-10" }), t({ due_date: "2023-01-10" })], "2026-05")).toEqual({ first: "2023-01", last: "2027-03" });
    expect(monthRange([], "2026-05")).toEqual({ first: "2024-06", last: "2026-05" });
    // mês pedido na URL fora do intervalo entra nele
    expect(monthRange([], "2026-05", "2028-01").last).toBe("2028-01");
  });
});

describe("mês na URL", () => {
  const parse = (q: string) => parseMonthParam(new URLSearchParams(q), "2026-05");
  it("sem nada: mês corrente; explícito: o pedido; inválido: mês corrente", () => {
    expect(parse("")).toBe("2026-05");
    expect(parse("mes=2026-12")).toBe("2026-12");
    expect(parse("mes=todos")).toBe(ALL_MONTHS);
    expect(parse("mes=2026-13")).toBe("2026-05");
    expect(parse("mes=abc")).toBe("2026-05");
  });
  it("links antigos (?status=, ?search=) abrem em todos os meses, como antes", () => {
    expect(parse("status=overdue")).toBe(ALL_MONTHS);
    expect(parse("search=Ana")).toBe(ALL_MONTHS);
    expect(parse("aluno=s1")).toBe(ALL_MONTHS);
    expect(parse("status=overdue&mes=2026-04")).toBe("2026-04");
  });
});

describe("ordem padrão", () => {
  it("atrasadas (mais antigas no topo), depois a vencer (mais próximas), depois pagas e demais (mais recentes)", () => {
    const rows = [
      t({ id: "paga-antiga", status: "paid", due_date: "2026-03-01" }),
      t({ id: "avencer-longe", due_date: "2026-06-20" }),
      t({ id: "atrasada-nova", due_date: "2026-05-01" }),
      t({ id: "cancelada", status: "cancelled", due_date: "2026-04-15" }),
      t({ id: "avencer-perto", due_date: "2026-05-12" }),
      t({ id: "atrasada-velha", due_date: "2026-02-01" }),
    ];
    expect(sortDefault(rows, TODAY).map((r) => r.id)).toEqual([
      "atrasada-velha", "atrasada-nova", "avencer-perto", "avencer-longe", "cancelada", "paga-antiga",
    ]);
  });
});

describe("Em atraso: uma linha por aluno, todo o vencido", () => {
  it("agrupa valor (sem multa), parcelas, atraso mais antigo em dias; maior valor primeiro", () => {
    const rows = [
      t({ student_id: "s1", student_name: "Ana", amount: 100, due_date: "2025-01-10" }), // fora de qualquer janela de 3 meses
      t({ student_id: "s1", student_name: "Ana", amount: 100, due_date: "2026-05-01", status: "overdue", penalty_amount: 30 }),
      t({ student_id: "s2", student_name: "Bia", class_id: null, class_name: null, amount: 500, due_date: "2026-04-30" }),
      t({ student_id: "s3", student_name: "Caio", due_date: "2026-05-20" }),
      t({ student_id: "s4", student_name: "Davi", status: "cancelled", due_date: "2026-04-01" }),
      t({ student_id: "s5", student_name: "Eva", status: "paid", due_date: "2026-04-01" }),
      t({ student_id: "s6", student_name: "Fê", payment_method: "bolsa", amount: 0, final_amount: 0, status: "paid", due_date: "2026-04-01" }),
    ];
    expect(overdueByStudent(rows, TODAY)).toEqual([
      { studentId: "s2", studentName: "Bia", classId: null, className: null, count: 1, value: 500, oldestDue: "2026-04-30", oldestDays: 10 },
      { studentId: "s1", studentName: "Ana", classId: "c1", className: "1º Ano", count: 2, value: 200, oldestDue: "2025-01-10", oldestDays: 485 },
    ]);
  });
});

describe("texto relativo do Vencimento", () => {
  it.each([
    ["hoje", TODAY, TODAY, { text: "hoje", tone: "today" }],
    ["1 dia de atraso", "2026-05-09", TODAY, { text: "há 1 dia", tone: "late" }],
    ["vários dias", "2026-05-01", TODAY, { text: "há 9 dias", tone: "late" }],
    ["virada de mês", "2026-04-30", "2026-05-01", { text: "há 1 dia", tone: "late" }],
    ["virada de ano", "2026-12-31", "2027-01-02", { text: "há 2 dias", tone: "late" }],
    ["amanhã", "2026-05-11", TODAY, { text: "em 1 dia", tone: "ahead" }],
    ["futuro em outro mês", "2026-06-05", TODAY, { text: "em 26 dias", tone: "ahead" }],
  ])("%s", (_nome, due_date, today, expected) => {
    expect(dueHint(t({ due_date }), today)).toEqual(expected);
  });

  it("paga, bolsa, cancelada e renegociada não têm a linha", () => {
    for (const o of [{ status: "paid" }, { status: "paid", payment_method: "bolsa" }, { status: "cancelled" }, { status: "cancelled", renegotiation_id: "r1" }]) {
      expect(dueHint(t({ due_date: "2026-05-01", ...o }), TODAY)).toBeNull();
    }
  });

  it("status 'overdue' gravado pela tela segue a mesma regra", () => {
    expect(dueHint(t({ due_date: "2026-05-08", status: "overdue" }), TODAY)).toEqual({ text: "há 2 dias", tone: "late" });
  });
});

describe("contagens dos cartões e fração paga", () => {
  const rows = [
    t({ status: "paid", amount: 300, final_amount: 300, due_date: "2026-04-01" }),
    t({ amount: 100, due_date: "2026-04-05" }),
    t({ status: "paid", payment_method: "bolsa", amount: 0, final_amount: 0, due_date: "2026-04-05" }),
    t({ status: "cancelled", due_date: "2026-04-05" }),
  ];

  it("bolsa 100% fica fora das contagens dos cartões, sem mudar os valores", () => {
    const m = monthTotals(rows);
    expect(m.counts).toEqual({ forecast: 2, paid: 1, upcoming: 0 });
    expect(m.overdue.count).toBe(1);
    expect(m.forecast).toBe(400);
  });

  it("contagem: Previsto = Pagas + A vencer + Em atraso, em cada mês e em todos, com 1 parcela de bolsa 100%", () => {
    const all = [
      ...rows,
      t({ amount: 100, due_date: "2026-05-28" }),
      t({ status: "paid", amount: 100, final_amount: 100, due_date: "2026-05-01" }),
      t({ amount: 100, due_date: "2026-06-05" }),
    ];
    expect(all.filter((r) => r.payment_method === "bolsa")).toHaveLength(1);
    for (const month of ["2026-04", "2026-05", "2026-06", ALL_MONTHS]) {
      const m = monthTotals(all.filter((r) => inMonth(r, month)));
      expect(m.counts.forecast).toBe(m.counts.paid + m.counts.upcoming + m.overdue.count);
      expect(m.forecast).toBeCloseTo(m.paid + m.upcoming + m.overdue.value, 2);
    }
    expect(monthTotals(all).counts.forecast).toBe(5);
  });

  it("fração paga só em mês encerrado e com previsto", () => {
    const totals = monthTotals(rows);
    expect(paidShare(totals, "2026-04", TODAY)).toBe(75);
    expect(paidShare(totals, "2026-05", TODAY)).toBeNull();
    expect(paidShare(totals, "2026-06", TODAY)).toBeNull();
    expect(paidShare(totals, ALL_MONTHS, TODAY)).toBeNull();
    expect(paidShare(monthTotals([]), "2026-04", TODAY)).toBeNull();
  });

  it("nunca arredonda para 100% com saldo em aberto", () => {
    const quase = monthTotals([t({ status: "paid", amount: 999, final_amount: 999 }), t({ amount: 1 })]);
    expect(paidShare(quase, "2026-04", TODAY)).toBe(99);
  });
});
