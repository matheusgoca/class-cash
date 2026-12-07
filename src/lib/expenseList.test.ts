import { describe, it, expect } from "vitest";
import {
  ALL_MONTHS, categoryBars, dueHint, earlierLate, expenseKind, expenseTotals, listScope, matchesChip, matchesFilters, parseChip,
  sortDefault, CHIPS, type ListExpense,
} from "./expenseList";
import { isTuitionLate } from "./delinquency";

// Escola fictícia; "hoje" fixo passado às funções (nada depende do relógio real).
const today = "2026-12-07";
let n = 0;
const e = (o: Partial<ListExpense>): ListExpense => ({
  id: `e${n++}`, description: `Despesa ${n}`, amount: 100, due_date: "2026-12-10", paid_date: null, status: "pending",
  category_id: "c1", category: { name: "Água", color: "#0EA5E9" }, class_id: null, className: null, recurring_expense_id: null, ...o,
});

const rows = [
  e({ due_date: "2026-12-02", status: "paid", paid_date: "2026-12-02", amount: 300 }),
  e({ due_date: "2026-12-03", status: "pending", amount: 50 }), // atrasada (pendente vencida)
  e({ due_date: "2026-12-05", status: "overdue", amount: 70 }), // atrasada
  e({ due_date: "2026-12-07", status: "pending", amount: 20 }), // vence hoje: a pagar
  e({ due_date: "2026-12-20", status: "pending", amount: 40, recurring_expense_id: "r1" }),
  e({ due_date: "2026-12-15", status: "cancelled", amount: 9999 }), // fora de tudo
  e({ due_date: "2026-11-10", status: "overdue", amount: 15 }), // atrasada de mês anterior
  e({ due_date: "2026-11-12", status: "paid", paid_date: "2026-12-01", amount: 500 }),
  e({ due_date: "2027-01-10", status: "pending", amount: 80 }), // mês futuro
];

describe("classificação (função única de atrasada)", () => {
  it("paga, atrasada (pendente ou overdue vencida), a pagar (de hoje em diante) e cancelada", () => {
    expect(rows.map((r) => expenseKind(r, today))).toEqual(["paid", "late", "late", "upcoming", "upcoming", "cancelled", "late", "paid", "upcoming"]);
  });
  it("atrasada é exatamente isTuitionLate", () => {
    for (const r of rows.filter((x) => x.status !== "cancelled" && x.status !== "paid")) {
      expect(expenseKind(r, today) === "late").toBe(isTuitionLate(r, today));
    }
  });
});

describe("cartões: Lançado = Pagas + A pagar + Atrasadas", () => {
  const months = ["2026-11", "2026-12", "2027-01", ALL_MONTHS];
  it.each(months)("%s: em valor e em quantidade", (month) => {
    const t = expenseTotals(rows, month, today);
    expect(t.paid.count + t.toPay.count + t.late.count).toBe(t.launched.count);
    expect(t.paid.value + t.toPay.value + t.late.value).toBeCloseTo(t.launched.value, 10);
  });
  it("dezembro: valores e vencimento mais próximo a pagar; cancelada fora", () => {
    const t = expenseTotals(rows, "2026-12", today);
    expect(t).toEqual({
      launched: { count: 5, value: 480 },
      paid: { count: 1, value: 300 },
      toPay: { count: 2, value: 60, nextDue: "2026-12-07" },
      late: { count: 2, value: 120 },
    });
  });
  it("conjunto sintético maior: a identidade vale em todos os meses", () => {
    const big: ListExpense[] = Array.from({ length: 300 }, (_, i) =>
      e({ due_date: `2026-${String((i % 12) + 1).padStart(2, "0")}-${String((i % 28) + 1).padStart(2, "0")}`, status: ["paid", "pending", "overdue", "cancelled"][i % 4], amount: 10 + i }),
    );
    for (const m of [...Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, "0")}`), ALL_MONTHS]) {
      const t = expenseTotals(big, m, today);
      expect(t.paid.value + t.toPay.value + t.late.value).toBe(t.launched.value);
      expect(t.paid.count + t.toPay.count + t.late.count).toBe(t.launched.count);
    }
  });
});

describe("atrasadas de meses anteriores e escopo da lista", () => {
  it("aviso conta só as atrasadas com vencimento antes do mês; nada em Todos os meses", () => {
    expect(earlierLate(rows, "2026-12", today)).toEqual({ count: 1, value: 15 });
    expect(earlierLate(rows, ALL_MONTHS, today)).toEqual({ count: 0, value: 0 });
  });
  it("lista do mês = o mês sem canceladas + atrasadas anteriores; chips de status exclusivos somam Todas", () => {
    const scope = listScope(rows, "2026-12", today);
    expect(scope).toHaveLength(6);
    const count = (chip: Parameters<typeof matchesChip>[1]) => scope.filter((r) => matchesChip(r, chip, today)).length;
    expect(count("atrasadas") + count("a-pagar") + count("pagas")).toBe(count(""));
    expect(count("recorrentes")).toBe(1);
  });
  it("ordem padrão: atrasadas anteriores no topo, depois vencimento crescente", () => {
    const sorted = sortDefault(listScope(rows, "2026-12", today), "2026-12");
    expect(sorted.map((r) => r.due_date)).toEqual(["2026-11-10", "2026-12-02", "2026-12-03", "2026-12-05", "2026-12-07", "2026-12-20"]);
  });
  it("chip da URL desconhecido vira Todas", () => {
    expect(parseChip("xyz")).toBe("");
    expect(CHIPS.map((c) => c.label)).toEqual(["Todas", "Atrasadas", "A pagar", "Pagas", "Recorrentes"]);
  });
});

describe("legenda do vencimento e filtros", () => {
  it("hoje, em N dias, há N dias (atrasada); paga sem legenda", () => {
    expect(dueHint(e({ due_date: today }), today)).toEqual({ text: "hoje", tone: "today" });
    expect(dueHint(e({ due_date: "2026-12-08" }), today)).toEqual({ text: "em 1 dia", tone: "ahead" });
    expect(dueHint(e({ due_date: "2026-11-10", status: "overdue" }), today)).toEqual({ text: "há 27 dias", tone: "late" });
    expect(dueHint(e({ status: "paid" }), today)).toBeNull();
  });
  it("busca, categoria (e sem categoria) e turma (e escola toda)", () => {
    const x = e({ description: "Conta de luz", category_id: null, class_id: "t1" });
    expect(matchesFilters(x, { search: "LUZ" })).toBe(true);
    expect(matchesFilters(x, { categoria: "sem-categoria" })).toBe(true);
    expect(matchesFilters(x, { turma: "escola" })).toBe(false);
    expect(matchesFilters(x, { turma: "t1" })).toBe(true);
  });
});

describe("maiores categorias do mês", () => {
  it("5 maiores + Demais + Sem categoria; a soma é exatamente o Lançado no mês", () => {
    const cat = (id: string, amount: number) => e({ category_id: id, category: { name: `Cat ${id}`, color: "#000000" }, amount });
    const set = [cat("a", 500), cat("b", 400), cat("c", 300), cat("d", 200), cat("e", 100), cat("f", 50), cat("g", 25), e({ category_id: null, category: null, amount: 7 }),
      e({ status: "cancelled", amount: 1000 })];
    const bars = categoryBars(set, "2026-12", today);
    expect(bars.map((b) => [b.name, b.value])).toEqual([["Cat a", 500], ["Cat b", 400], ["Cat c", 300], ["Cat d", 200], ["Cat e", 100], ["Demais", 75], ["Sem categoria", 7]]);
    expect(bars.reduce((s, b) => s + b.value, 0)).toBe(expenseTotals(set, "2026-12", today).launched.value);
  });
});
