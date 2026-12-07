// Folha de professores mês a mês (D6, "professor inativo desde").
//
// A REGRA vive no banco (função public.teacher_in_payroll, usada por get_payroll_by_month). O que está aqui só CONSOME essa
// função (fetchPayrollByMonth) e formata. Os poucos cálculos que precisam rodar no cliente (a Rentabilidade, que reparte o
// salário de cada professor entre as turmas dele) usam teacherInPayroll, o espelho puro da mesma regra; payroll.test.ts lê a
// matriz SQL e confere que as duas dão o mesmo resultado. Mudar uma exige mudar a outra.
//
// Regra (mês M = dia 1 de M): ativo entra em todos os meses; inativo com data entra em M somente se inactive_since > dia 1 de M
// (inativado em 01/12 NÃO entra em dezembro; em 15/12 entra em dezembro e não em janeiro); inativo sem data não entra em mês
// nenhum. Sem rateio por dias: salário cheio ou nada. "Hoje" é sempre o de São Paulo (dateUtils.ts).
import { formatDate } from "./format";
import { parseLocalDate, toDateStr } from "./dateUtils";

/** Folha total por mês, indexada por 'yyyy-MM'. */
export type PayrollByMonth = Record<string, number>;

/** Espelho cliente de public.teacher_in_payroll. `month` = 'yyyy-MM' (ou uma data qualquer daquele mês). */
export function teacherInPayroll(status: string | null | undefined, inactiveSince: string | null | undefined, month: string): boolean {
  if ((status ?? "") === "active") return true;
  if (!inactiveSince) return false;
  return inactiveSince.slice(0, 10) > `${month.slice(0, 7)}-01`;
}

/** Soma o salário de quem entra na folha do mês (cálculo do cliente; o do servidor é get_payroll_by_month). */
export function sumPayroll(
  teachers: { salary: number | string | null; status: string | null; inactive_since?: string | null }[],
  month: string,
): number {
  return teachers.reduce((s, t) => (teacherInPayroll(t.status, t.inactive_since, month) ? s + Number(t.salary || 0) : s), 0);
}

/** Folha de um mês. Mês que o servidor não devolveu é falha (nunca zero em silêncio). */
export function payrollOf(payroll: PayrollByMonth, month: string): number {
  const v = payroll[month];
  if (v === undefined) throw new Error(`Folha de ${month} não carregada`);
  return v;
}

/** Cliente mínimo (o `supabase` real ou um dublê de teste). */
interface RpcClient {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
}

/** Folha de cada mês entre `fromMonth` e `toMonth` ('yyyy-MM', inclusive), pela regra do servidor. */
export async function fetchPayrollByMonth(db: RpcClient, schoolId: string, fromMonth: string, toMonth: string): Promise<PayrollByMonth> {
  const { data, error } = await db.rpc("get_payroll_by_month", {
    p_school_id: schoolId,
    p_from: `${fromMonth}-01`,
    p_to: `${toMonth}-01`,
  });
  if (error) throw error;
  const out: PayrollByMonth = {};
  for (const row of (data ?? []) as { month: string; payroll: number | string | null }[]) {
    out[row.month.slice(0, 7)] = Number(row.payroll ?? 0);
  }
  return out;
}

/** dd/mm/aaaa, ou vazio. */
export function formatInactiveSince(value: string | null | undefined): string {
  return value ? formatDate(value) : "";
}

/** Rótulo da situação do professor na lista: "Ativo", "Inativo desde dd/mm/aaaa" ou "Inativo (sem data)" (os antigos). */
export function teacherStatusLabel(status: string | null | undefined, inactiveSince: string | null | undefined): string {
  if (status === "active") return "Ativo";
  return inactiveSince ? `Inativo desde ${formatInactiveSince(inactiveSince)}` : "Inativo (sem data)";
}

/** Erro do campo "Inativo desde" do formulário. Vazio é permitido (o banco grava hoje); futuro e data inexistente, não. */
export function inactiveSinceFormError(value: string | null | undefined, today: string): string | null {
  if (!value) return null;
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(value) && toDateStr(parseLocalDate(value)) === value;
  if (!valid) return "Data inválida.";
  if (value > today) return "A data não pode ser no futuro.";
  return null;
}
