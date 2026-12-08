// Tela Despesas (PR 6): o mês M é o do VENCIMENTO, em São Paulo; despesas canceladas ficam fora de valores, chips e lista.
// "Atrasada" usa a função única isTuitionLate (delinquency.ts, #98): não paga (pending/overdue) com vencimento antes de hoje.
// Identidade: Lançado = Pagas + A pagar + Atrasadas, em valor e em quantidade (cada despesa não cancelada cai em um só grupo).
import { isTuitionLate } from "./delinquency";
import { shiftMonth } from "./dashboardMonth";

export interface ListExpense {
  id: string;
  description: string;
  amount: number;
  due_date: string;
  paid_date: string | null;
  status: string;
  category_id: string | null;
  category: { name: string; color: string } | null;
  class_id: string | null;
  className: string | null;
  recurring_expense_id: string | null;
}

export type ExpenseKind = "paid" | "late" | "upcoming" | "cancelled";

export const KIND_LABEL: Record<ExpenseKind, string> = {
  paid: "Paga",
  late: "Atrasada",
  upcoming: "A pagar",
  cancelled: "Cancelada",
};

export function expenseKind(e: Pick<ListExpense, "status" | "due_date">, today: string): ExpenseKind {
  if (e.status === "cancelled") return "cancelled";
  if (e.status === "paid") return "paid";
  return isTuitionLate(e, today) ? "late" : "upcoming";
}

export const ALL_MONTHS = "todos";
export const inMonth = (e: { due_date: string }, month: string): boolean => month === ALL_MONTHS || e.due_date.startsWith(month);

interface Total {
  count: number;
  value: number;
}
export interface ExpenseTotals {
  launched: Total;
  paid: Total;
  toPay: Total & { nextDue: string | null };
  late: Total;
}

/** Cartões do mês (ou de todos os meses com ALL_MONTHS). */
export function expenseTotals(rows: ListExpense[], month: string, today: string): ExpenseTotals {
  const out: ExpenseTotals = {
    launched: { count: 0, value: 0 },
    paid: { count: 0, value: 0 },
    toPay: { count: 0, value: 0, nextDue: null },
    late: { count: 0, value: 0 },
  };
  for (const e of rows) {
    if (!inMonth(e, month)) continue;
    const kind = expenseKind(e, today);
    if (kind === "cancelled") continue;
    const v = Number(e.amount) || 0;
    out.launched.count += 1;
    out.launched.value += v;
    const bucket = kind === "paid" ? out.paid : kind === "late" ? out.late : out.toPay;
    bucket.count += 1;
    bucket.value += v;
    if (kind === "upcoming" && (!out.toPay.nextDue || e.due_date < out.toPay.nextDue)) out.toPay.nextDue = e.due_date;
  }
  return out;
}

/** Atrasadas com vencimento antes do mês selecionado (o aviso abaixo dos cartões). Em "Todos os meses" não há. */
export function earlierLate(rows: ListExpense[], month: string, today: string): Total {
  const out = { count: 0, value: 0 };
  if (month === ALL_MONTHS) return out;
  for (const e of rows) {
    if (e.due_date < `${month}-01` && expenseKind(e, today) === "late") {
      out.count += 1;
      out.value += Number(e.amount) || 0;
    }
  }
  return out;
}

/**
 * Linhas da aba Lista no mês: as do mês (sem canceladas) e, no topo, as atrasadas de meses anteriores.
 * Em "Todos os meses": todas, sem canceladas.
 */
export function listScope(rows: ListExpense[], month: string, today: string): ListExpense[] {
  return rows.filter((e) => {
    const kind = expenseKind(e, today);
    if (kind === "cancelled") return false;
    return inMonth(e, month) || (month !== ALL_MONTHS && e.due_date < `${month}-01` && kind === "late");
  });
}

export const CHIPS = [
  { value: "", label: "Todas" },
  { value: "atrasadas", label: "Atrasadas" },
  { value: "a-pagar", label: "A pagar" },
  { value: "pagas", label: "Pagas" },
  { value: "recorrentes", label: "Recorrentes" },
] as const;
export type ExpenseChip = (typeof CHIPS)[number]["value"];

export function parseChip(raw: string | null | undefined): ExpenseChip {
  return CHIPS.some((c) => c.value === raw) ? (raw as ExpenseChip) : "";
}

/** Atrasadas, A pagar e Pagas são exclusivos e somam "Todas"; Recorrentes cruza os três. */
export function matchesChip(e: ListExpense, chip: ExpenseChip, today: string): boolean {
  const kind = expenseKind(e, today);
  if (chip === "atrasadas") return kind === "late";
  if (chip === "a-pagar") return kind === "upcoming";
  if (chip === "pagas") return kind === "paid";
  if (chip === "recorrentes") return !!e.recurring_expense_id;
  return true;
}

/** Ordem padrão: atrasadas de meses anteriores no topo, depois vencimento crescente (e descrição). */
export function sortDefault(rows: ListExpense[], month: string): ListExpense[] {
  const start = month === ALL_MONTHS ? "" : `${month}-01`;
  return [...rows].sort((a, b) => {
    const ea = a.due_date < start ? 0 : 1;
    const eb = b.due_date < start ? 0 : 1;
    return ea - eb || a.due_date.localeCompare(b.due_date) || a.description.localeCompare(b.description, "pt-BR");
  });
}

const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
const dias = (n: number) => `${n.toLocaleString("pt-BR")} ${n === 1 ? "dia" : "dias"}`;

/** Legenda sob o Vencimento (padrão do #104): "hoje", "em N dias", "há N dias" (atrasada). Paga e cancelada não têm. */
export function dueHint(e: Pick<ListExpense, "status" | "due_date">, today: string): { text: string; tone: "late" | "today" | "ahead" } | null {
  const kind = expenseKind(e, today);
  if (kind !== "late" && kind !== "upcoming") return null;
  const n = days(today, e.due_date);
  if (n === 0) return { text: "hoje", tone: "today" };
  if (kind === "late") return { text: `há ${dias(-n)}`, tone: "late" };
  return { text: `em ${dias(n)}`, tone: "ahead" };
}

export const FILTER_KEYS = ["mes", "status", "search", "categoria", "turma"] as const;
export const SCHOOL_WIDE = "escola";
export const NO_CATEGORY = "sem-categoria";

export function matchesFilters(e: ListExpense, f: { search?: string; categoria?: string; turma?: string }): boolean {
  if (f.search && !e.description.toLowerCase().includes(f.search.toLowerCase())) return false;
  if (f.categoria && (f.categoria === NO_CATEGORY ? !!e.category_id : e.category_id !== f.categoria)) return false;
  if (f.turma && (f.turma === SCHOOL_WIDE ? !!e.class_id : e.class_id !== f.turma)) return false;
  return true;
}

export interface CategoryBar {
  key: string;
  name: string;
  color: string;
  value: number;
}

const OTHERS_COLOR = "#94A3B8";

/** Maiores categorias do mês: as 5 maiores, "Demais" e "Sem categoria". A soma é exatamente o Lançado no mês. */
export function categoryBars(rows: ListExpense[], month: string, today: string, top = 5): CategoryBar[] {
  const byCat = new Map<string, CategoryBar>();
  let uncategorized = 0;
  for (const e of rows) {
    if (!inMonth(e, month) || expenseKind(e, today) === "cancelled") continue;
    const v = Number(e.amount) || 0;
    if (!e.category_id) {
      uncategorized += v;
      continue;
    }
    const cur = byCat.get(e.category_id) ?? { key: e.category_id, name: e.category?.name ?? "Categoria", color: e.category?.color ?? OTHERS_COLOR, value: 0 };
    cur.value += v;
    byCat.set(e.category_id, cur);
  }
  const sorted = [...byCat.values()].sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, "pt-BR"));
  const bars = sorted.slice(0, top);
  const rest = sorted.slice(top).reduce((s, c) => s + c.value, 0);
  if (rest > 0) bars.push({ key: "demais", name: "Demais", color: OTHERS_COLOR, value: rest });
  if (uncategorized > 0) bars.push({ key: NO_CATEGORY, name: "Sem categoria", color: OTHERS_COLOR, value: uncategorized });
  return bars;
}

/** Mês anterior ('YYYY-MM'); null em "Todos os meses". */
export const previousMonth = (month: string): string | null => (month === ALL_MONTHS ? null : shiftMonth(month, -1));
