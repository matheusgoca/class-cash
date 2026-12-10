// Inadimplência por turma: a MESMA busca e a MESMA conta para o Dashboard, a tela Turmas e a Rentabilidade (delinquency.ts,
// janela de delinquencyPeriod; "hoje" em São Paulo). Devolve a taxa por turma; sem nada vencido na janela = null.
import { fetchAllRows } from "./fetchAllRows";
import {
  computeDelinquencyBy,
  delinquencyServerRange,
  delinquencyPeriod,
} from "./delinquency";
import { addDaysToDateStr, todaySaoPaulo } from "./dateUtils";
import { oldOverdueByClass } from "./classHealth";

interface TuitionWithClass {
  amount: number | string;
  final_amount: number | string | null;
  status: string;
  due_date: string;
  payment_method?: string | null;
  contracts: { class_id: string | null } | null;
}

interface OpenTuition extends Omit<TuitionWithClass, "contracts"> {
  id: string;
  student_id: string;
  contracts: { class_id: string | null; classes: { name: string } | null } | null;
}

/** Alunos com atraso antigo por turma, hoje. Baixa todo o vencido em aberto: a turma do aluno é a da parcela mais recente. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function fetchClassOldOverdue(db: any, schoolId: string, today = todaySaoPaulo()): Promise<Record<string, number>> {
  const rows = await fetchAllRows<OpenTuition>(
    () =>
      db.from("tuitions")
        .select("id, student_id, amount, final_amount, status, due_date, payment_method, contracts(class_id, classes(name))")
        .eq("school_id", schoolId)
        .neq("status", "cancelled")
        .neq("status", "paid")
        .lte("due_date", addDaysToDateStr(today, -1)),
    { label: "mensalidades em atraso" },
  );
  return oldOverdueByClass(
    rows.map(({ contracts, ...t }) => ({
      ...t,
      student_name: "",
      class_id: contracts?.class_id ?? null,
      class_name: contracts?.classes?.name ?? null,
      renegotiation_id: null,
    })),
    today,
  );
}

/** `month` é 0-indexado (como no restante do card). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function fetchClassDelinquencyRates(db: any, schoolId: string, year: number, month: number, today = todaySaoPaulo()): Promise<Record<string, number | null>> {
  const window = delinquencyPeriod(`${year}-${String(month + 1).padStart(2, "0")}`, today);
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
