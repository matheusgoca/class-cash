// Receita recebida por turma no mês: fonte única para o card "Saúde das Turmas" (Dashboard) e a Rentabilidade por Turma
// (Relatórios). Critério = o do Saldo Realizado (`calculateMonthlyBalance` em financialBalance.ts): caixa, pelo `paid_date`
// dentro do mês, somando mensalidades (getTuitionValue) e serviços pagos. A mensalidade vai para a turma do contrato; o serviço,
// para a turma da matrícula do aluno. Assim a soma das turmas fecha com a "Receita Recebida no Mês" do Dashboard sempre que
// toda mensalidade tem contrato com turma e todo aluno com serviço tem matrícula.
import { getTuitionValue } from "./calculations";
import { toDateStr } from "./dateUtils";

export interface ReceivedTuition {
  class_id: string | null;
  status: string;
  amount: number | string;
  final_amount?: number | string | null;
  /** Não entra no critério (o mês é o do paid_date); aceito porque as linhas reais o trazem. */
  due_date?: string;
  paid_date: string | null;
}

export interface ReceivedServiceCharge {
  student_id: string;
  status: string;
  amount: number | string;
  paid_date: string | null;
}

/** Primeiro e último dia do mês como 'YYYY-MM-DD' (month 0-indexed, como Date#getMonth()). */
export function monthBounds(year: number, month: number): { start: string; end: string } {
  return {
    start: toDateStr(new Date(year, month, 1)),
    end: toDateStr(new Date(year, month + 1, 0)),
  };
}

function paidInMonth(r: { status: string; paid_date: string | null }, start: string, end: string): boolean {
  return r.status === "paid" && !!r.paid_date && r.paid_date >= start && r.paid_date <= end;
}

export function computeClassReceivedRevenue({
  tuitions,
  serviceCharges,
  enrollments,
  year,
  month,
}: {
  tuitions: ReceivedTuition[];
  serviceCharges: ReceivedServiceCharge[];
  enrollments: { student_id: string; class_id: string | null }[];
  year: number;
  month: number;
}): Record<string, number> {
  const { start, end } = monthBounds(year, month);
  const out: Record<string, number> = {};
  const add = (classId: string, v: number) => {
    out[classId] = (out[classId] || 0) + v;
  };

  for (const t of tuitions) {
    if (!t.class_id || !paidInMonth(t, start, end)) continue;
    add(t.class_id, getTuitionValue(t));
  }

  const classByStudent: Record<string, string> = {};
  for (const e of enrollments) {
    if (e.class_id) classByStudent[e.student_id] = e.class_id;
  }
  for (const s of serviceCharges) {
    const classId = classByStudent[s.student_id];
    if (!classId || !paidInMonth(s, start, end)) continue;
    add(classId, Number(s.amount) || 0);
  }
  return out;
}
