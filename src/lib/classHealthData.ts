// Inadimplência por turma: a MESMA busca e a MESMA conta para o Dashboard e para a tela Turmas (delinquency.ts, 3 meses móveis
// terminando no mês pedido; "hoje" em São Paulo). Devolve a taxa por turma; sem nada vencido na janela = null.
import { fetchAllRows } from "./fetchAllRows";
import {
  computeDelinquencyBy,
  delinquencyServerRange,
  rollingMonthsWindow,
  ROLLING_DELINQUENCY_MONTHS,
} from "./delinquency";
import { todaySaoPaulo } from "./dateUtils";

interface TuitionWithClass {
  amount: number | string;
  final_amount: number | string | null;
  status: string;
  due_date: string;
  payment_method?: string | null;
  contracts: { class_id: string | null } | null;
}

/** `month` é 0-indexado (como no restante do card). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function fetchClassDelinquencyRates(db: any, schoolId: string, year: number, month: number, today = todaySaoPaulo()): Promise<Record<string, number | null>> {
  const window = rollingMonthsWindow(year, month, ROLLING_DELINQUENCY_MONTHS);
  const range = delinquencyServerRange(window, today);
  if (!range) return {};
  // Só baixa o que pode ter vencido na janela (vencimento até ontem); a conta é a de delinquency.ts.
  const rows = await fetchAllRows<TuitionWithClass>(
    () =>
      db.from("tuitions")
        .select("final_amount, amount, status, due_date, payment_method, contracts(class_id)")
        .eq("school_id", schoolId)
        .neq("status", "cancelled")
        .gte("due_date", range.start)
        .lte("due_date", range.end),
    { label: "mensalidades da janela de inadimplência" },
  );
  const byClass = computeDelinquencyBy(rows.map((t) => ({ ...t, key: t.contracts?.class_id ?? null })), window, today);
  return Object.fromEntries(Object.entries(byClass).map(([k, r]) => [k, r.rate]));
}
