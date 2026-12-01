// Faixa "Cobrança" do Dashboard: quatro totais de mensalidades.
//  - Vencidas: vencimento antes de hoje e não paga (mesma regra de delinquency.ts: sem canceladas e sem bolsa 100%), qualquer mês;
//  - Vencem hoje e Próximos 7 dias (de amanhã até hoje + 7): em aberto (pendente ou vencida), sem bolsa;
//  - Pagas no mês: pagamento (paid_date) no mês do seletor, sem bolsa (a bolsa nasce paga e não é recebimento).
// Datas em São Paulo (`today` de todaySaoPaulo()); valores por getTuitionValue.
import { getTuitionValue } from "./calculations";
import { addDaysToDateStr } from "./dateUtils";
import { isDelinquent, type DelinquencyRow } from "./delinquency";
import { isScholarshipTuition } from "./scholarship";

export const UPCOMING_DAYS = 7;

export interface BillingRow extends DelinquencyRow {
  paid_date: string | null;
}

export interface BillingTotal {
  count: number;
  value: number;
}
export interface BillingStrip {
  overdue: BillingTotal;
  dueToday: BillingTotal;
  next7Days: BillingTotal;
  paidInMonth: BillingTotal;
}

const open = (t: BillingRow) => (t.status === "pending" || t.status === "overdue") && !isScholarshipTuition(t);

export function computeBillingStrip(rows: BillingRow[], today: string, month: { start: string; end: string }): BillingStrip {
  const until = addDaysToDateStr(today, UPCOMING_DAYS);
  const allTime = { start: "0000-01-01", end: today };
  const out: BillingStrip = {
    overdue: { count: 0, value: 0 },
    dueToday: { count: 0, value: 0 },
    next7Days: { count: 0, value: 0 },
    paidInMonth: { count: 0, value: 0 },
  };
  const add = (k: keyof BillingStrip, t: BillingRow) => {
    out[k].count += 1;
    out[k].value += getTuitionValue(t);
  };
  for (const t of rows) {
    if (isDelinquent(t, allTime, today)) add("overdue", t);
    else if (open(t) && t.due_date === today) add("dueToday", t);
    else if (open(t) && t.due_date > today && t.due_date <= until) add("next7Days", t);
    if (t.status === "paid" && !isScholarshipTuition(t) && t.paid_date && t.paid_date >= month.start && t.paid_date <= month.end) add("paidInMonth", t);
  }
  return out;
}

/** Filtro do servidor (`.or`): em aberto com vencimento até hoje + 7, ou paga no mês. */
export function billingServerFilter(today: string, month: { start: string; end: string }): string {
  const until = addDaysToDateStr(today, UPCOMING_DAYS);
  return [
    `and(status.eq.pending,due_date.lte.${until})`,
    `and(status.eq.overdue,due_date.lte.${until})`,
    `and(status.eq.paid,paid_date.gte.${month.start},paid_date.lte.${month.end})`,
  ].join(",");
}
