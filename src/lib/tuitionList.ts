// Regras da tela Mensalidades (puro). Atrasada, Total e Pagos continuam vindo de isTuitionLate e summarizeTuitions.
import type { useUrlListState } from "@/hooks/use-url-list-state";
import { getTuitionValue } from "./calculations";
import { shiftMonth } from "./dashboardMonth";
import { isTuitionLate } from "./delinquency";
import { isScholarshipTuition } from "./scholarship";
import { canReverseTuition } from "./tuitionReversal";
import { summarizeTuitions } from "./tuitionSummary";

export interface ListTuition {
  id: string;
  student_id: string;
  student_name: string;
  class_id: string | null;
  class_name: string | null;
  amount: number | string;
  final_amount?: number | string | null;
  status: string;
  due_date: string;
  payment_method?: string | null;
  renegotiation_id?: string | null;
}

type StatusRow = Pick<ListTuition, "status" | "due_date" | "payment_method" | "renegotiation_id">;

export type TuitionKind = "overdue" | "upcoming" | "paid" | "scholarship" | "renegotiated" | "cancelled";

export const KIND_LABEL: Record<TuitionKind, string> = {
  overdue: "Atrasada",
  upcoming: "A vencer",
  paid: "Paga",
  scholarship: "Bolsa 100%",
  renegotiated: "Renegociada",
  cancelled: "Cancelada",
};

export function tuitionKind(t: StatusRow, today: string): TuitionKind {
  if (t.status === "cancelled") return t.renegotiation_id ? "renegotiated" : "cancelled";
  if (t.status === "paid") return isScholarshipTuition(t) ? "scholarship" : "paid";
  // Mesmo critério de summarizeTuitions, para a linha, o chip e o cartão concordarem.
  return isTuitionLate(t, today) || t.status === "overdue" ? "overdue" : "upcoming";
}

/**
 * Etiqueta da parcela gerada por um acordo (a original cancelada já tem o selo "Renegociada"). O i/n vem da descrição
 * gravada pela RPC renegotiate_tuitions; se a descrição foi editada, não se inventa número.
 */
export function installmentLabel(t: { status: string; renegotiation_id?: string | null; description?: string | null }): string | null {
  if (!t.renegotiation_id || t.status === "cancelled") return null;
  const n = /^Parcela renegociada ([0-9]+[/][0-9]+)/.exec(t.description ?? "");
  return n ? `Parcela renegociada ${n[1]}` : "Parcela renegociada";
}

const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
const plural = (n: number) => `${n.toLocaleString("pt-BR")} ${n === 1 ? "dia" : "dias"}`;

export interface DueHint {
  text: string;
  tone: "late" | "today" | "ahead";
}

/** Linha sob o Vencimento. Quem decide se está atrasada é tuitionKind (isTuitionLate); paga e cancelada não têm linha. */
export function dueHint(t: StatusRow, today: string): DueHint | null {
  const kind = tuitionKind(t, today);
  if (kind !== "overdue" && kind !== "upcoming") return null;
  const ahead = days(today, t.due_date);
  if (ahead === 0) return { text: "hoje", tone: "today" };
  if (kind === "overdue") return ahead < 0 ? { text: `há ${plural(-ahead)}`, tone: "late" } : null;
  return { text: `em ${plural(ahead)}`, tone: "ahead" };
}

export type TuitionAction = "receive" | "edit" | "reverse";

export function actionsFor(t: StatusRow, today: string): TuitionAction[] {
  const kind = tuitionKind(t, today);
  if (kind === "overdue" || kind === "upcoming") return isScholarshipTuition(t) ? ["edit"] : ["receive", "edit"];
  if (kind === "paid" && canReverseTuition({ status: t.status, payment_method: t.payment_method ?? null })) return ["reverse"];
  return [];
}

/** Valor do chip (o mesmo do parâmetro `status` da URL) → tipo. "" = Todas. */
export const CHIP_KIND: Record<string, TuitionKind> = {
  overdue: "overdue",
  pending: "upcoming",
  paid: "paid",
  renegotiated: "renegotiated",
  scholarship: "scholarship",
};

export function matchesChip(t: StatusRow, chip: string, today: string): boolean {
  const kind = CHIP_KIND[chip];
  return !kind || tuitionKind(t, today) === kind;
}

/** Parâmetros de filtro da tela na URL (além de aba, página e ordenação, do hook). */
export const FILTER_KEYS = ["mes", "status", "search", "turma", "aluno"] as const;
export type UrlList = ReturnType<typeof useUrlListState<(typeof FILTER_KEYS)[number]>>;
export const NO_CLASS = "sem-turma";

export const ALL_MONTHS = "todos";

export const inMonth = (t: { due_date: string }, month: string): boolean => month === ALL_MONTHS || t.due_date.startsWith(month);

/** `?mes=`. Sem ele, um link antigo (status, search) ou de aluno vale para todos os meses; senão, o mês corrente. */
export function parseMonthParam(params: URLSearchParams, current: string): string {
  const raw = params.get("mes");
  if (raw === ALL_MONTHS || (raw && /^\d{4}-(0[1-9]|1[0-2])$/.test(raw))) return raw;
  if (raw) return current;
  return params.get("status") || params.get("search") || params.get("aluno") ? ALL_MONTHS : current;
}

/** Limites do seletor de mês: dos 24 meses até o corrente, esticados pelas mensalidades (inclusive futuras) e pela URL. */
export function monthRange(rows: { due_date: string }[], current: string, selected?: string): { first: string; last: string } {
  let first = shiftMonth(current, -23);
  let last = current;
  const months = rows.map((r) => r.due_date.slice(0, 7));
  if (selected && selected !== ALL_MONTHS) months.push(selected);
  for (const m of months) {
    if (m < first) first = m;
    if (m > last) last = m;
  }
  return { first, last };
}

/**
 * Os quatro cartões, sempre a partir de summarizeTuitions: forecast = paid + upcoming + overdue, em valor e em contagem.
 * Bolsa 100% vale R$ 0 e fica fora das contagens (aparece só no chip "Bolsa 100%"). summarizeTuitions().total continua
 * contando a bolsa, porque Relatórios e a exportação usam essa quantidade.
 */
export function monthTotals(rows: ListTuition[]) {
  const s = summarizeTuitions(rows);
  const counted = summarizeTuitions(rows.filter((t) => !isScholarshipTuition(t)));
  return {
    forecast: s.totalAmount,
    paid: s.paidAmount,
    upcoming: s.pendingAmount,
    overdue: { value: s.overdueAmount, count: counted.overdue },
    counts: { forecast: counted.total, paid: counted.paid, upcoming: counted.pending },
  };
}

/** "X% do previsto" só em mês encerrado: no mês em andamento ou futuro a barra pareceria atraso. Arredonda para baixo. */
export function paidShare(totals: { forecast: number; paid: number }, month: string, today: string): number | null {
  if (month === ALL_MONTHS || month >= today.slice(0, 7) || totals.forecast <= 0) return null;
  return Math.min(100, Math.floor((totals.paid / totals.forecast) * 100 + 1e-9));
}

const GROUP: Record<TuitionKind, number> = { overdue: 0, upcoming: 1, paid: 2, scholarship: 2, renegotiated: 2, cancelled: 2 };

/** Atrasadas (mais antigas no topo), depois a vencer (mais próximas), depois as demais (mais recentes). */
export function sortDefault<Row extends StatusRow & { student_name: string }>(rows: Row[], today: string): Row[] {
  return [...rows].sort((a, b) => {
    const ga = GROUP[tuitionKind(a, today)];
    const gb = GROUP[tuitionKind(b, today)];
    if (ga !== gb) return ga - gb;
    const byDate = a.due_date.localeCompare(b.due_date) * (ga === 2 ? -1 : 1);
    return byDate || a.student_name.localeCompare(b.student_name, "pt-BR");
  });
}

export interface OverdueStudent {
  studentId: string;
  studentName: string;
  classId: string | null;
  className: string | null;
  count: number;
  /** Dívida pelo valor base (getTuitionValue), sem multa — o mesmo que o modal de renegociação soma. */
  value: number;
  oldestDue: string;
  oldestDays: number;
}

/** Todo o vencido, de qualquer mês, por aluno; maior valor primeiro. */
export function overdueByStudent(rows: ListTuition[], today: string): OverdueStudent[] {
  const map = new Map<string, OverdueStudent & { classFrom: string }>();
  for (const t of rows) {
    if (tuitionKind(t, today) !== "overdue") continue;
    let s = map.get(t.student_id);
    if (!s) {
      s = { studentId: t.student_id, studentName: t.student_name, classId: null, className: null, classFrom: "", count: 0, value: 0, oldestDue: t.due_date, oldestDays: 0 };
      map.set(t.student_id, s);
    }
    s.count += 1;
    s.value += getTuitionValue(t);
    if (t.due_date < s.oldestDue) s.oldestDue = t.due_date;
    // Turma da parcela atrasada mais recente que tenha turma (parcela renegociada pode não ter contrato).
    if (t.class_name && t.due_date >= s.classFrom) {
      s.classId = t.class_id;
      s.className = t.class_name;
      s.classFrom = t.due_date;
    }
  }
  return Array.from(map.values())
    .map(({ classFrom: _classFrom, ...s }) => ({ ...s, value: Math.round(s.value * 100) / 100, oldestDays: days(s.oldestDue, today) }))
    .sort((a, b) => b.value - a.value || a.oldestDue.localeCompare(b.oldestDue) || a.studentName.localeCompare(b.studentName, "pt-BR"));
}
