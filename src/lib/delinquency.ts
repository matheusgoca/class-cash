// Inadimplência: definição ÚNICA do produto (fase 2b, 30/11/2026; janela revista em 12/2026). Usada pelo cartão do
// Dashboard, por "Saúde das Turmas", pela tela Turmas e pelos Relatórios. A janela é SEMPRE a de delinquencyPeriod():
// os 3 últimos meses fechados até o mês escolhido (mês em andamento ou futuro fica fora da taxa).
//
//   taxa = valor vencido e não pago ÷ valor vencido (pago + não pago)
//
//  - "vencido" = vencimento ANTES de hoje (data de São Paulo) e dentro da janela, pelo due_date;
//  - pendente já vencida conta como não paga (o job que promove para 'overdue' roda de madrugada);
//  - valor por getTuitionValue (final_amount ?? amount);
//  - canceladas e bolsa 100% ficam fora do numerador e do denominador;
//  - sem nada vencido na janela: taxa null ("Sem histórico de cobrança"), nunca 0%.
import { getTuitionValue } from "./calculations";
import { isScholarshipTuition } from "./scholarship";
import { addDaysToDateStr, todaySaoPaulo, toDateStr } from "./dateUtils";

export const NO_BILLING_HISTORY = "Sem histórico de cobrança";

export interface DelinquencyRow {
  status: string;
  due_date: string;
  amount: number | string;
  final_amount?: number | string | null;
  payment_method?: string | null;
}

export interface DateWindow {
  /** 'YYYY-MM-DD', inclusive */
  start: string;
  /** 'YYYY-MM-DD', inclusive */
  end: string;
}

export interface DelinquencyResult {
  /** valor vencido e não pago */
  overdue: number;
  /** valor vencido (pago + não pago) */
  dued: number;
  /** % (sem arredondar); null = sem base de cobrança na janela */
  rate: number | null;
}

/** Mês inteiro (month 0-indexed). */
export function monthWindow(year: number, month: number): DateWindow {
  return { start: toDateStr(new Date(year, month, 1)), end: toDateStr(new Date(year, month + 1, 0)) };
}

/** Quantos meses fechados a taxa considera. */
export const ROLLING_DELINQUENCY_MONTHS = 3;

export interface DelinquencyPeriod extends DateWindow {
  /** "set–nov"; com o ano quando a janela cruza a virada: "nov/2026–jan/2027". */
  label: string;
  /** false = o mês escolhido está em andamento (ou é futuro) e por isso fica fora da taxa. */
  selectedClosed: boolean;
}

const SHORT_MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

/**
 * ÚNICA janela da inadimplência. `month` = 'YYYY-MM' escolhido; `today` = 'YYYY-MM-DD' de São Paulo.
 * Mês fechado: a janela termina nele. Mês em andamento ou futuro: termina no último mês fechado.
 */
export function delinquencyPeriod(month: string, today: string = todaySaoPaulo()): DelinquencyPeriod {
  const selectedClosed = month < today.slice(0, 7);
  const [year, number] = (selectedClosed ? month : today.slice(0, 7)).split("-").map(Number);
  const last = new Date(year, number - (selectedClosed ? 1 : 2), 1);
  const first = new Date(last.getFullYear(), last.getMonth() - (ROLLING_DELINQUENCY_MONTHS - 1), 1);
  const sameYear = first.getFullYear() === last.getFullYear();
  const name = (d: Date) => SHORT_MONTHS[d.getMonth()] + (sameYear ? "" : `/${d.getFullYear()}`);
  return {
    start: toDateStr(first),
    end: toDateStr(new Date(last.getFullYear(), last.getMonth() + 1, 0)),
    label: `${name(first)}–${name(last)}`,
    selectedClosed,
  };
}

/**
 * Faixa de due_date que o servidor precisa devolver: do início da janela até ontem (só o que já pode ter vencido).
 * null quando nada da janela venceu ainda (janela futura).
 */
export function delinquencyServerRange(window: DateWindow, today: string): DateWindow | null {
  const yesterday = addDaysToDateStr(today, -1);
  const end = window.end < yesterday ? window.end : yesterday;
  return end < window.start ? null : { start: window.start, end };
}

/**
 * "Mensalidade atrasada", a mesma ideia da base abaixo sem janela: em aberto, sem bolsa 100% e com vencimento antes de
 * hoje em São Paulo. Despesas e cobranças de serviço continuam em isTuitionOverdue (calculations.ts).
 */
export function isTuitionLate(
  t: { status: string; due_date: string; payment_method?: string | null },
  today: string = todaySaoPaulo(),
): boolean {
  return (t.status === "pending" || t.status === "overdue") && !isScholarshipTuition(t) && t.due_date < today;
}

/** A mensalidade entra na base (já venceu na janela, sem cancelada e sem bolsa)? */
export function isInDelinquencyBase(t: DelinquencyRow, window: DateWindow, today: string): boolean {
  return (
    t.status !== "cancelled" &&
    !isScholarshipTuition(t) &&
    t.due_date >= window.start &&
    t.due_date <= window.end &&
    t.due_date < today
  );
}

export function computeDelinquency(rows: DelinquencyRow[], window: DateWindow, today: string): DelinquencyResult {
  let overdue = 0;
  let dued = 0;
  for (const t of rows) {
    if (!isInDelinquencyBase(t, window, today)) continue;
    const v = getTuitionValue(t);
    dued += v;
    if (t.status !== "paid") overdue += v;
  }
  return { overdue, dued, rate: dued > 0 ? (overdue / dued) * 100 : null };
}

/** Vencida e não paga dentro da janela (o numerador da taxa). */
export function isDelinquent(t: DelinquencyRow, window: DateWindow, today: string): boolean {
  return isInDelinquencyBase(t, window, today) && t.status !== "paid";
}

/** Mesma conta por chave (ex.: turma). Linhas sem chave ficam de fora; toda chave vista aparece no resultado. */
export function computeDelinquencyBy(
  rows: (DelinquencyRow & { key: string | null })[],
  window: DateWindow,
  today: string,
): Record<string, DelinquencyResult> {
  const groups: Record<string, DelinquencyRow[]> = {};
  for (const r of rows) {
    if (!r.key) continue;
    (groups[r.key] ||= []).push(r);
  }
  const out: Record<string, DelinquencyResult> = {};
  for (const [k, g] of Object.entries(groups)) out[k] = computeDelinquency(g, window, today);
  return out;
}

/** "24,7%" ou "Sem histórico de cobrança". */
export function formatDelinquencyRate(rate: number | null): string {
  if (rate === null || !Number.isFinite(rate)) return NO_BILLING_HISTORY;
  return `${rate.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
}
