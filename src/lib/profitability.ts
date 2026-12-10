// Rentabilidade por turma (Relatórios, PR 10a): receita, custo e resultado do mês, no regime Previsto (competência, por vencimento)
// ou Realizado (caixa, por pagamento), os MESMOS regimes do Saldo do Dashboard (calculateMonthlyBalance).
//
// Fechamento: Σ turmas + "sem turma" = totais da escola, nos dois regimes (teste de identidade contra calculateMonthlyBalance):
//  - Receita sem turma: mensalidade sem contrato com turma e serviço de aluno sem matrícula (classRevenue.ts).
//  - Salários sem turma: folha do mês (get_payroll_by_month, regra D6) menos o salário rateado nas turmas (unassignedSalary).
//  - Custos gerais: despesas de categoria "school" e as que não puderam ser rateadas (per_class sem turmas, per_student sem alunos).
// A folha entra INTEGRAL nos dois regimes: não há histórico de pagamento de salário.
// O rateio (per_class, per_student, geral) é SEMPRE calculado sobre a escola inteira; o filtro de turma só recorta o resultado
// (`filterProfitability`), então os números de uma turma filtrada são idênticos à linha dela sem filtro.
import { applyOldOverdue, classCapacity, classHealthStatus, type CappedHealth } from "./classHealth";
import { computeClassCosts, unassignedSalary, type ClassCostExpenseInput } from "./classCost";
import { computeClassRevenueSplit, monthBounds, type RevenueRegime, type RevenueSplitService, type RevenueSplitTuition } from "./classRevenue";
import { countActiveStudentsByClass, type HealthEnrollment, type HealthStudent } from "./classHealth";

export interface ProfitClass {
  id: string;
  name: string;
  max_capacity?: number | null;
  class_teachers?: {
    teacher_id: string | null;
    weekly_hours?: number | null;
    teachers?: { salary: number | string | null; status: string | null; inactive_since: string | null } | null;
  }[] | null;
}

/** Saúde da turma na Rentabilidade: a MESMA do card Saúde das Turmas (ocupação, inadimplência de 3 meses e atraso antigo). */
export function profitHealth(students: number, maxCapacity: number | null | undefined, defaultRate: number | null | undefined, oldOverdueStudents: number): CappedHealth {
  const cap = classCapacity(maxCapacity);
  return applyOldOverdue(classHealthStatus(cap === null ? null : (students / cap) * 100, defaultRate ?? null), oldOverdueStudents);
}

export interface ProfitExpense {
  amount: number | string;
  status: string;
  due_date: string;
  paid_date: string | null;
  class_id: string | null;
  expense_categories?: { allocation_method: "school" | "per_class" | "per_student" } | null;
}

export interface ProfitRow {
  id: string;
  name: string;
  students: number;
  revenue: number;
  salaryCost: number;
  expenseCost: number;
  cost: number;
  result: number;
  /** % do resultado sobre a receita; null sem receita e sem custo. Sem receita e com custo = -100. */
  margin: number | null;
}

export interface ProfitTotals {
  revenue: number;
  salaries: number;
  expenses: number;
  costs: number;
  result: number;
  margin: number | null;
}

export interface ProfitUnassigned {
  revenue: number;
  salaries: number;
  generalCosts: number;
}

export interface ProfitabilityResult {
  regime: RevenueRegime;
  rows: ProfitRow[];
  /** Linhas "sem turma"; zeradas quando a visão está filtrada por turma. */
  unassigned: ProfitUnassigned;
  totals: ProfitTotals;
  /** Visão recortada em uma turma (as linhas "sem turma" somem). */
  filtered: boolean;
}

export const margin = (revenue: number, cost: number): number | null =>
  revenue > 0 ? ((revenue - cost) / revenue) * 100 : cost > 0 ? -100 : null;

const num = (v: number | string | null | undefined) => Number(v ?? 0) || 0;
const cents = (v: number) => Math.round(v * 100) / 100;

/** Despesas do regime: previsto = não canceladas com vencimento no mês; realizado = pagas com paid_date no mês. */
export function expensesOfRegime(expenses: ProfitExpense[], regime: RevenueRegime, month: string): ProfitExpense[] {
  const [y, m] = month.split("-").map(Number);
  const { start, end } = monthBounds(y, m - 1);
  const inside = (d: string | null) => !!d && d >= start && d <= end;
  return expenses.filter((e) => (regime === "previsto" ? e.status !== "cancelled" && inside(e.due_date) : e.status === "paid" && inside(e.paid_date)));
}

export function computeProfitability({
  regime,
  month,
  classes,
  students,
  enrollments,
  tuitions,
  serviceCharges,
  expenses,
  payroll,
}: {
  regime: RevenueRegime;
  month: string;
  classes: ProfitClass[];
  students: HealthStudent[];
  enrollments: HealthEnrollment[];
  tuitions: RevenueSplitTuition[];
  serviceCharges: RevenueSplitService[];
  expenses: ProfitExpense[];
  payroll: number;
}): ProfitabilityResult {
  const [year, m] = month.split("-").map(Number);
  const monthIndex = m - 1;
  const activeByClass = countActiveStudentsByClass(students, enrollments);
  const studentsOf = (id: string) => activeByClass[id]?.length ?? 0;

  const revenue = computeClassRevenueSplit({ regime, tuitions, serviceCharges, enrollments, year, month: monthIndex });

  const assignments = classes.flatMap((cls) =>
    (cls.class_teachers ?? [])
      .filter((ct) => ct.teacher_id)
      .map((ct) => ({
        classId: cls.id,
        teacherId: ct.teacher_id as string,
        salary: num(ct.teachers?.salary),
        teacherStatus: ct.teachers?.status ?? null,
        inactiveSince: ct.teachers?.inactive_since ?? null,
        weeklyHours: ct.weekly_hours ?? null,
      })),
  );
  const chosen = expensesOfRegime(expenses, regime, month);
  const expenseInputs: ClassCostExpenseInput[] = chosen.map((e) => ({
    amount: num(e.amount),
    classId: e.class_id ?? null,
    allocationMethod: e.expense_categories?.allocation_method || "school",
  }));
  const classInputs = classes.map((c) => ({ id: c.id, studentCount: studentsOf(c.id) }));
  const costs = computeClassCosts(classInputs, assignments, expenseInputs, month);

  const rows: ProfitRow[] = classes.map((c) => {
    const rev = revenue.byClass[c.id] || 0;
    const salaryCost = costs.salaryCost[c.id] || 0;
    const expenseCost = costs.expenseCost[c.id] || 0;
    const cost = salaryCost + expenseCost;
    return { id: c.id, name: c.name, students: studentsOf(c.id), revenue: rev, salaryCost, expenseCost, cost, result: rev - cost, margin: margin(rev, cost) };
  });

  const allocatedExpenses = rows.reduce((s, r) => s + r.expenseCost, 0);
  const unassigned: ProfitUnassigned = {
    // receita de turma fora da lista (arquivada, por exemplo) também fica sem turma, para o total fechar
    revenue: cents(revenue.unassigned + Object.entries(revenue.byClass).filter(([id]) => !classes.some((c) => c.id === id)).reduce((s, [, v]) => s + v, 0)),
    salaries: unassignedSalary(payroll, costs.salaryCost, classes.map((c) => c.id)),
    generalCosts: Math.max(0, cents(chosen.reduce((s, e) => s + num(e.amount), 0) - allocatedExpenses)),
  };
  return { regime, rows, unassigned, totals: totalsOf(rows, unassigned), filtered: false };
}

function totalsOf(rows: ProfitRow[], u: ProfitUnassigned): ProfitTotals {
  const revenue = rows.reduce((s, r) => s + r.revenue, 0) + u.revenue;
  const salaries = rows.reduce((s, r) => s + r.salaryCost, 0) + u.salaries;
  const expenses = rows.reduce((s, r) => s + r.expenseCost, 0) + u.generalCosts;
  const costs = salaries + expenses;
  return { revenue, salaries, expenses, costs, result: revenue - costs, margin: margin(revenue, costs) };
}

/** Recorta o resultado da escola inteira em uma turma. As linhas "sem turma" somem; a linha da turma não muda. */
export function filterProfitability(result: ProfitabilityResult, classId: string): ProfitabilityResult {
  const rows = result.rows.filter((r) => r.id === classId);
  const none: ProfitUnassigned = { revenue: 0, salaries: 0, generalCosts: 0 };
  return { ...result, rows, unassigned: none, totals: totalsOf(rows, none), filtered: true };
}
