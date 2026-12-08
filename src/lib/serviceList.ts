// Tela Serviços (PR 7): cobranças do mês pelo VENCIMENTO, em São Paulo; canceladas fora de valores, chips e lista.
// "Vencida" usa a função única isTuitionLate (delinquency.ts, #98): não paga (pending/overdue) com vencimento antes de hoje.
// Identidade: Em aberto = A vencer + Vencidas (no mês, em valor e em quantidade).
// "Recebido no mês" é por DATA DE PAGAMENTO, o mesmo critério dos "Serviços recebidos" do Dashboard (calculateMonthlyBalance).
import { isTuitionLate } from "./delinquency";

export interface ListCharge {
  id: string;
  amount: number;
  due_date: string;
  paid_date: string | null;
  status: string;
  student_id: string | null;
  service_id: string | null;
  studentName: string;
  serviceName: string;
  payment_method: string | null;
  description: string | null;
  /** Assinatura que gerou a cobrança (null = avulsa). */
  student_service_id?: string | null;
  /** A assinatura ainda está ativa (só faz sentido com student_service_id). */
  subscription_active?: boolean;
}

export type ChargeKind = "paid" | "late" | "upcoming" | "cancelled";

export const KIND_LABEL: Record<ChargeKind, string> = {
  paid: "Paga",
  late: "Atrasada",
  upcoming: "A vencer",
  cancelled: "Cancelada",
};

export function chargeKind(c: Pick<ListCharge, "status" | "due_date">, today: string): ChargeKind {
  if (c.status === "cancelled") return "cancelled";
  if (c.status === "paid") return "paid";
  return isTuitionLate(c, today) ? "late" : "upcoming";
}

export const ALL_MONTHS = "todos";
const dueInMonth = (c: { due_date: string }, month: string) => month === ALL_MONTHS || c.due_date.startsWith(month);
const paidInMonth = (c: { paid_date: string | null }, month: string) => !!c.paid_date && (month === ALL_MONTHS || c.paid_date.startsWith(month));

interface Total {
  count: number;
  value: number;
}
export interface ChargeTotals {
  open: Total;
  upcoming: Total;
  late: Total;
  /** Pagas com data de pagamento no mês (critério do Dashboard). */
  received: Total;
  /** Serviço com maior total cobrado no mês (pago + em aberto); empate pelo nome. */
  topService: ServiceOpen | null;
}

export function chargeTotals(rows: ListCharge[], month: string, today: string): ChargeTotals {
  const out: ChargeTotals = { open: { count: 0, value: 0 }, upcoming: { count: 0, value: 0 }, late: { count: 0, value: 0 }, received: { count: 0, value: 0 }, topService: null };
  for (const c of rows) {
    const kind = chargeKind(c, today);
    const v = Number(c.amount) || 0;
    if (kind === "paid" && paidInMonth(c, month)) {
      out.received.count += 1;
      out.received.value += v;
    }
    if ((kind === "late" || kind === "upcoming") && dueInMonth(c, month)) {
      out.open.count += 1;
      out.open.value += v;
      const bucket = kind === "late" ? out.late : out.upcoming;
      bucket.count += 1;
      bucket.value += v;
    }
  }
  out.topService = serviceStrip(rows, month, today)[0] ?? null;
  return out;
}

export interface ServiceOpen {
  key: string;
  name: string;
  /** Total cobrado no mês (pago + em aberto, pelo vencimento, sem canceladas). */
  total: number;
  /** Valor em aberto no mês. */
  value: number;
  /** Cobranças em aberto. */
  count: number;
  /** Alunos distintos com cobrança deste serviço no mês. */
  students: number;
}

/**
 * Faixa por serviço: TODOS os serviços com cobrança no mês (mesmo sem nada em aberto), pelo total cobrado (desc.) e,
 * no empate, pelo nome. O primeiro é o "Serviço com mais receita" do cartão.
 */
export function serviceStrip(rows: ListCharge[], month: string, today: string): ServiceOpen[] {
  const map = new Map<string, ServiceOpen & { ids: Set<string> }>();
  for (const c of rows) {
    const kind = chargeKind(c, today);
    if (kind === "cancelled" || !dueInMonth(c, month)) continue;
    const key = c.service_id ?? c.serviceName;
    const cur = map.get(key) ?? { key, name: c.serviceName, total: 0, value: 0, count: 0, students: 0, ids: new Set<string>() };
    const v = Number(c.amount) || 0;
    cur.total += v;
    if (kind === "late" || kind === "upcoming") {
      cur.value += v;
      cur.count += 1;
    }
    cur.ids.add(c.student_id ?? c.studentName);
    map.set(key, cur);
  }
  return [...map.values()]
    .map(({ ids, ...s }) => ({ ...s, students: ids.size }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, "pt-BR"));
}

export const CHIPS = [
  { value: "", label: "Todas" },
  { value: "em-aberto", label: "Em aberto" },
  { value: "atrasadas", label: "Atrasadas" },
  { value: "pagas", label: "Pagas" },
] as const;
export type ChargeChip = (typeof CHIPS)[number]["value"];

export function parseChip(raw: string | null | undefined): ChargeChip {
  return CHIPS.some((c) => c.value === raw) ? (raw as ChargeChip) : "";
}

/**
 * Lista do mês: cobranças com vencimento no mês, inclusive as canceladas, que só aparecem em "Todas" (selo neutro, sem
 * ação), como nas Mensalidades. Em aberto + Pagas + Canceladas = Todas; Atrasadas ⊂ Em aberto. Canceladas nunca entram
 * nos cartões (chargeTotals as ignora).
 */
export function listScope(rows: ListCharge[], month: string): ListCharge[] {
  return rows.filter((c) => dueInMonth(c, month));
}

export function matchesChip(c: ListCharge, chip: ChargeChip, today: string): boolean {
  const kind = chargeKind(c, today);
  if (chip === "em-aberto") return kind === "late" || kind === "upcoming";
  if (chip === "atrasadas") return kind === "late";
  if (chip === "pagas") return kind === "paid";
  return true;
}

export const FILTER_KEYS = ["mes", "status", "search", "servico"] as const;

export function matchesFilters(c: ListCharge, f: { search?: string; servico?: string }): boolean {
  if (f.search) {
    const q = f.search.toLowerCase();
    if (!c.studentName.toLowerCase().includes(q) && !c.serviceName.toLowerCase().includes(q)) return false;
  }
  if (f.servico && (c.service_id ?? c.serviceName) !== f.servico) return false;
  return true;
}

export type ChargeAction = "receive" | "edit" | "cancel" | "cancel-subscription" | "reverse";

/** Ações válidas para o estado: não paga = receber, editar, cancelar (e cancelar assinatura ativa); paga = estornar; cancelada = nenhuma. */
export function actionsFor(c: ListCharge, today: string): ChargeAction[] {
  const kind = chargeKind(c, today);
  if (kind === "paid") return ["reverse"];
  if (kind === "cancelled") return [];
  return c.student_service_id && c.subscription_active ? ["receive", "edit", "cancel", "cancel-subscription"] : ["receive", "edit", "cancel"];
}

/** Ordem padrão: atrasadas primeiro, depois vencimento crescente e aluno. */
export function sortDefault(rows: ListCharge[], today: string): ListCharge[] {
  const rank = (c: ListCharge) => ({ late: 0, upcoming: 1, paid: 2, cancelled: 3 })[chargeKind(c, today)];
  return [...rows].sort((a, b) => rank(a) - rank(b) || a.due_date.localeCompare(b.due_date) || a.studentName.localeCompare(b.studentName, "pt-BR"));
}

const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
const dias = (n: number) => `${n.toLocaleString("pt-BR")} ${n === 1 ? "dia" : "dias"}`;
const ddmm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

/** Texto sob o Vencimento: "hoje", "em N dias", "há N dias" (atrasada), "paga em dd/mm". */
export function dueHint(c: Pick<ListCharge, "status" | "due_date" | "paid_date">, today: string): { text: string; tone: "late" | "today" | "ahead" | "paid" } | null {
  const kind = chargeKind(c, today);
  if (kind === "paid") return c.paid_date ? { text: `paga em ${ddmm(c.paid_date)}`, tone: "paid" } : null;
  if (kind === "cancelled") return null;
  const n = days(today, c.due_date);
  if (n === 0) return { text: "hoje", tone: "today" };
  if (kind === "late") return { text: `há ${dias(-n)}`, tone: "late" };
  return { text: `em ${dias(n)}`, tone: "ahead" };
}
