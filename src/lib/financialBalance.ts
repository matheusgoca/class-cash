import { getTuitionValue, isTuitionOverdue } from "./calculations";
import { isScholarshipTuition } from "./scholarship";
import { parseLocalDate } from "./dateUtils";

interface TuitionLike {
  amount: number | string;
  final_amount?: number | string | null;
  status: string;
  due_date: string;
  paid_date: string | null;
}

interface AmountLike {
  amount: number | string;
  status: string;
  due_date: string;
  paid_date: string | null;
}

interface MonthlyBalanceInput {
  tuitions: TuitionLike[];
  serviceCharges: AmountLike[];
  expenses: AmountLike[];
  monthlySalaries: number;
  year: number;
  month: number; // 0-indexed, como Date#getMonth()
}

interface MonthlyBalanceResult {
  realized: number;
  realizedRevenue: number;
  realizedExpenses: number;
  forecast: number;
  forecastRevenue: number;
  forecastExpenses: number;
}

function isInMonth(dateStr: string, year: number, month: number): boolean {
  const d = parseLocalDate(dateStr);
  return d.getFullYear() === year && d.getMonth() === month;
}

/**
 * Saldo Realizado (caixa, por `paid_date`) e Previsto (competência, por
 * `due_date`) do mesmo mês — decisão tomada em docs/PLANO_SPRINTS_NOV2026.md
 * (seção 1, item C, 12/11/2026). Salário entra integral nos dois regimes:
 * não há histórico de pagamento de salário no sistema ainda (item F do plano).
 */
export function calculateMonthlyBalance({
  tuitions,
  serviceCharges,
  expenses,
  monthlySalaries,
  year,
  month,
}: MonthlyBalanceInput): MonthlyBalanceResult {
  let realizedRevenue = 0;
  let forecastRevenue = 0;
  for (const t of tuitions) {
    if (t.status === "cancelled") continue;
    if (isInMonth(t.due_date, year, month)) forecastRevenue += getTuitionValue(t);
    if (t.status === "paid" && t.paid_date && isInMonth(t.paid_date, year, month)) {
      realizedRevenue += getTuitionValue(t);
    }
  }
  for (const s of serviceCharges) {
    if (s.status === "cancelled") continue;
    if (isInMonth(s.due_date, year, month)) forecastRevenue += Number(s.amount);
    if (s.status === "paid" && s.paid_date && isInMonth(s.paid_date, year, month)) {
      realizedRevenue += Number(s.amount);
    }
  }

  let realizedExpenses = 0;
  let forecastExpenses = 0;
  for (const e of expenses) {
    if (e.status === "cancelled") continue;
    if (isInMonth(e.due_date, year, month)) forecastExpenses += Number(e.amount);
    if (e.status === "paid" && e.paid_date && isInMonth(e.paid_date, year, month)) {
      realizedExpenses += Number(e.amount);
    }
  }

  return {
    realizedRevenue,
    realizedExpenses,
    realized: realizedRevenue - monthlySalaries - realizedExpenses,
    forecastRevenue,
    forecastExpenses,
    forecast: forecastRevenue - monthlySalaries - forecastExpenses,
  };
}

/**
 * Inadimplência do mês (competência): entre as mensalidades com vencimento no mês, quanto já está vencido e não pago
 * (numerador) sobre o que já venceu (pagas + vencidas; pendente ainda no prazo não entra). Mesma conta do cartão do Dashboard.
 * Canceladas e BOLSAS 100% (bloco H) ficam fora do numerador e do denominador.
 */
export function calculateMonthlyDelinquency({
  tuitions,
  year,
  month,
}: {
  tuitions: (TuitionLike & { payment_method?: string | null })[];
  year: number;
  month: number; // 0-indexed
}): { overdue: number; dued: number; rate: number } {
  let overdue = 0;
  let dued = 0;
  for (const t of tuitions) {
    if (t.status === "cancelled" || isScholarshipTuition(t)) continue;
    if (!isInMonth(t.due_date, year, month)) continue;
    const late = isTuitionOverdue(t.due_date, t.status);
    if (t.status === "paid" || late) dued += getTuitionValue(t);
    if (late) overdue += getTuitionValue(t);
  }
  const rate = dued > 0 ? Math.round((overdue / dued) * 1000) / 10 : 0;
  return { overdue, dued, rate };
}

/**
 * Filtro PostgREST (`.or(...)`) das linhas que as contas do mês usam: vencimento OU pagamento entre `start` e `end`
 * ('YYYY-MM-DD', inclusive). calculateMonthlyBalance, calculateMonthlyDelinquency e as despesas/serviços previstos só
 * olham due_date ou paid_date no mês, então buscar só essa janela no servidor não muda nenhum resultado.
 */
export function dueOrPaidBetween(start: string, end: string): string {
  return `and(due_date.gte.${start},due_date.lte.${end}),and(paid_date.gte.${start},paid_date.lte.${end})`;
}
