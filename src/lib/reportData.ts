// Busca de dados dos Relatórios. Tudo filtrado por período no servidor e paginado com fetchAllRows (nunca baixa o histórico
// inteiro nem para no corte de 1.000 linhas). Toda consulta filtra por school_id, mesmo com RLS.
import { fetchAllRows } from "./fetchAllRows";
import { dueOrPaidBetween } from "./financialBalance";
import { fetchPayrollByMonth, payrollOf } from "./payroll";
import { fetchClassDelinquencyRates, fetchClassOldOverdue } from "./classHealthData";
import { monthBounds } from "./classRevenue";
import { delinquencyFetchRange, type ReportTuition } from "./delinquencyReport";
import { parseMonthKey } from "./dashboardMonth";
import { addDaysToDateStr } from "./dateUtils";
import type { ProfitClass, ProfitExpense } from "./profitability";
import type { RevenueSplitService, RevenueSplitTuition } from "./classRevenue";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export interface ProfitabilityData {
  classes: (ProfitClass & { max_capacity: number | null })[];
  students: { id: string; status: string | null }[];
  enrollments: { student_id: string; class_id: string | null }[];
  tuitions: RevenueSplitTuition[];
  serviceCharges: RevenueSplitService[];
  expenses: ProfitExpense[];
  payroll: number;
  /** Inadimplência de 3 meses por turma (a mesma do card Saúde das Turmas). */
  defaultRates: Record<string, number | null>;
  /** Alunos com atraso antigo por turma, hoje. */
  oldOverdue: Record<string, number>;
}

/** Rentabilidade do mês `month` ('yyyy-MM'): só o que vence ou é pago no mês (os dois regimes olham due_date ou paid_date). */
export async function fetchProfitabilityData(db: Db, schoolId: string, month: string, today: string): Promise<ProfitabilityData> {
  const p = parseMonthKey(month);
  const { start, end } = monthBounds(p.year, p.month);
  const inMonth = dueOrPaidBetween(start, end);
  const [classes, students, enrollments, tuitionRows, serviceCharges, expenses, payroll, defaultRates, oldOverdue] = await Promise.all([
    fetchAllRows<ProfitabilityData["classes"][number]>(
      () => db.from("classes").select("id, name, max_capacity, class_teachers ( teacher_id, weekly_hours, teachers ( salary, status, inactive_since ) )").eq("school_id", schoolId),
      { label: "turmas" },
    ),
    fetchAllRows<ProfitabilityData["students"][number]>(() => db.from("students").select("id, status").eq("school_id", schoolId), { label: "alunos" }),
    // enrollments não tem school_id: o RLS escopa pela turma.
    fetchAllRows<ProfitabilityData["enrollments"][number]>(() => db.from("enrollments").select("student_id, class_id"), { label: "matrículas" }),
    fetchAllRows<Omit<RevenueSplitTuition, "class_id"> & { contracts: { class_id: string | null } | null }>(
      () => db.from("tuitions").select("amount, final_amount, status, due_date, paid_date, contracts(class_id)").eq("school_id", schoolId).or(inMonth),
      { label: "mensalidades do mês" },
    ),
    fetchAllRows<RevenueSplitService>(
      () => db.from("service_charges").select("amount, student_id, status, due_date, paid_date").eq("school_id", schoolId).or(inMonth),
      { label: "serviços do mês" },
    ),
    fetchAllRows<ProfitExpense>(
      () => db.from("expenses").select("amount, status, due_date, paid_date, class_id, expense_categories(allocation_method)").eq("school_id", schoolId).or(inMonth),
      { label: "despesas do mês" },
    ),
    fetchPayrollByMonth(db, schoolId, month, month),
    fetchClassDelinquencyRates(db, schoolId, p.year, p.month, today),
    fetchClassOldOverdue(db, schoolId, today),
  ]);
  return {
    classes,
    students,
    enrollments,
    tuitions: tuitionRows.map(({ contracts, ...t }) => ({ ...t, class_id: contracts?.class_id ?? null })),
    serviceCharges,
    expenses,
    payroll: payrollOf(payroll, month),
    defaultRates,
    oldOverdue,
  };
}

interface RawTuition {
  id: string;
  student_id: string;
  amount: number | string;
  final_amount: number | string | null;
  status: string;
  due_date: string;
  paid_date: string | null;
  description: string | null;
  payment_method: string | null;
  renegotiation_id: string | null;
  students: { full_name: string } | null;
  contracts: { class_id: string | null; classes: { name: string } | null } | null;
}

const TUITION_COLUMNS =
  "id, student_id, amount, final_amount, status, due_date, paid_date, description, payment_method, renegotiation_id, students(full_name), contracts(class_id, classes(name))";

export interface ReportTuitionRow extends ReportTuition {
  paid_date: string | null;
  description: string;
}

const toReportTuition = (t: RawTuition): ReportTuitionRow => ({
  id: t.id,
  student_id: t.student_id,
  student_name: t.students?.full_name ?? "N/A",
  class_id: t.contracts?.class_id ?? null,
  class_name: t.contracts?.classes?.name ?? null,
  amount: Number(t.amount),
  final_amount: t.final_amount === null || t.final_amount === undefined ? null : Number(t.final_amount),
  status: t.status,
  due_date: t.due_date,
  paid_date: t.paid_date,
  description: t.description ?? "",
  payment_method: t.payment_method,
  renegotiation_id: t.renegotiation_id,
});

export interface DelinquencyData {
  windowRows: ReportTuitionRow[];
  lateRows: ReportTuitionRow[];
  classes: { id: string; name: string }[];
}

/** Inadimplência: a faixa de vencimento das barras e dos 3 meses (até ontem) e, à parte, TODO o vencido em aberto. */
export async function fetchDelinquencyData(db: Db, schoolId: string, month: string, today: string): Promise<DelinquencyData> {
  const range = delinquencyFetchRange(month, today);
  const [windowRaw, lateRaw, classes] = await Promise.all([
    fetchAllRows<RawTuition>(
      () => db.from("tuitions").select(TUITION_COLUMNS).eq("school_id", schoolId).neq("status", "cancelled").gte("due_date", range.start).lte("due_date", range.end),
      { label: "mensalidades da janela de inadimplência" },
    ),
    fetchAllRows<RawTuition>(
      () => db.from("tuitions").select(TUITION_COLUMNS).eq("school_id", schoolId).neq("status", "cancelled").neq("status", "paid").lte("due_date", addDaysToDateStr(today, -1)),
      { label: "mensalidades em atraso" },
    ),
    fetchAllRows<{ id: string; name: string }>(() => db.from("classes").select("id, name").eq("school_id", schoolId).order("name"), { label: "turmas" }),
  ]);
  return {
    windowRows: windowRaw.map(toReportTuition),
    lateRows: lateRaw.map(toReportTuition),
    classes,
  };
}

/** Lista da aba Mensalidades: por mês de vencimento ou, se houver, pelo intervalo livre (de/até). */
export async function fetchTuitionList(db: Db, schoolId: string, range: { start: string; end: string }): Promise<ReportTuitionRow[]> {
  const rows = await fetchAllRows<RawTuition>(
    () => db.from("tuitions").select(TUITION_COLUMNS).eq("school_id", schoolId).gte("due_date", range.start).lte("due_date", range.end),
    { label: "mensalidades", order: [{ column: "due_date", ascending: false }] },
  );
  return rows.map(toReportTuition);
}
