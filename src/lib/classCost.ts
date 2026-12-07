/**
 * Rateio de custo por turma — usado tanto no relatório de Rentabilidade
 * quanto no card de Saúde da Turma no Dashboard, para os dois nunca
 * divergirem no critério de cálculo.
 *
 * Duas fontes de custo por turma:
 *  1. Salário de professor — dividido entre as turmas em que ele leciona
 *     (evita contar o salário inteiro em cada turma quando um professor
 *     dá aula em mais de uma). Dois critérios possíveis:
 *       - Sem `weeklyHours` preenchido em todas as turmas do professor:
 *         divide igualmente pelo nº de turmas (comportamento padrão).
 *       - Com `weeklyHours` preenchido em TODAS as turmas do professor:
 *         divide proporcional às horas semanais em cada turma — reflete
 *         melhor o Fundamental Anos Finais/Ensino Médio, onde cada
 *         professor de matéria dá um nº diferente de aulas por turma.
 *       Preenchimento parcial (só algumas turmas com horas) cai no split
 *       igual, pra não fazer conta com dado incompleto.
 *     Quem gera custo no mês é decidido por `teacherInPayroll` (payroll.ts), a regra
 *     mensal da folha (D6): ativo sempre; inativo só no mês anterior ao dia 1 da
 *     data de inativação; inativo sem data, nunca. É o espelho da função SQL que o
 *     Dashboard usa (get_payroll_by_month). A parte da folha que não chega a turma
 *     nenhuma é calculada por `unassignedSalary`.
 *  2. Despesas — uma despesa com `class_id` preenchido é custo direto
 *     daquela turma. Uma despesa geral (class_id nulo) é rateada conforme
 *     `allocation_method` da categoria:
 *       - 'school'      → custo geral da escola, NÃO entra no custo por turma
 *       - 'per_class'   → dividido igualmente entre todas as turmas ativas
 *       - 'per_student' → dividido proporcionalmente por aluno matriculado
 */

import { teacherInPayroll } from './payroll';

export interface ClassCostClassInput {
  id: string;
  studentCount: number;
}

export interface ClassCostTeacherAssignment {
  classId: string;
  teacherId: string;
  salary: number;
  /** teachers.status. Obrigatório (com inactiveSince) para nenhuma tela esquecer o filtro da folha. */
  teacherStatus: string | null;
  /** teachers.inactive_since ('YYYY-MM-DD'); vazio para ativo e para o inativo antigo, sem data. */
  inactiveSince: string | null;
  weeklyHours?: number | null;
}

export interface ClassCostExpenseInput {
  amount: number;
  classId: string | null;
  allocationMethod: 'school' | 'per_class' | 'per_student';
}

export interface ClassCostResult {
  salaryCost: Record<string, number>;
  expenseCost: Record<string, number>;
  totalCost: Record<string, number>;
  // Soma das despesas allocation_method='school' — custo geral real da
  // escola que, por desenho, não entra no custo de nenhuma turma. Exposto
  // para o relatório de Rentabilidade poder fechar com o custo total real.
  unallocatedSchoolCost: number;
}

export function computeClassCosts(
  classes: ClassCostClassInput[],
  teacherAssignments: ClassCostTeacherAssignment[],
  expenses: ClassCostExpenseInput[],
  /** Mês da folha, 'yyyy-MM': o mesmo do seletor da tela. */
  month: string,
): ClassCostResult {
  const salaryCost: Record<string, number> = {};
  const expenseCost: Record<string, number> = {};
  for (const cls of classes) {
    salaryCost[cls.id] = 0;
    expenseCost[cls.id] = 0;
  }

  // 1. Salário — cada professor divide seu salário entre as turmas em que dá aula
  const assignmentsByTeacher: Record<string, ClassCostTeacherAssignment[]> = {};
  for (const a of teacherAssignments) {
    if (!teacherInPayroll(a.teacherStatus, a.inactiveSince, month)) continue;
    (assignmentsByTeacher[a.teacherId] ??= []).push(a);
  }

  for (const teacherId of Object.keys(assignmentsByTeacher)) {
    const assignments = assignmentsByTeacher[teacherId];
    const totalHours = assignments.reduce((s, a) => s + (a.weeklyHours ?? 0), 0);
    const allHaveHours = assignments.every(a => (a.weeklyHours ?? 0) > 0);

    for (const a of assignments) {
      if (salaryCost[a.classId] === undefined) salaryCost[a.classId] = 0;
      const share = allHaveHours
        ? a.salary * ((a.weeklyHours as number) / totalHours)
        : a.salary / assignments.length;
      salaryCost[a.classId] += share;
    }
  }

  // 2. Despesas — diretas (class_id preenchido) ou rateadas (class_id nulo)
  const totalStudents = classes.reduce((s, c) => s + c.studentCount, 0);
  const activeClassCount = classes.length;

  let unallocatedSchoolCost = 0;
  for (const e of expenses) {
    if (e.classId) {
      if (expenseCost[e.classId] === undefined) expenseCost[e.classId] = 0;
      expenseCost[e.classId] += e.amount;
      continue;
    }
    if (e.allocationMethod === 'school') {
      unallocatedSchoolCost += e.amount; // custo geral, fora do rateio por turma
      continue;
    }
    if (e.allocationMethod === 'per_class') {
      if (activeClassCount === 0) continue;
      const share = e.amount / activeClassCount;
      for (const cls of classes) expenseCost[cls.id] += share;
    } else if (e.allocationMethod === 'per_student') {
      if (totalStudents === 0) continue;
      for (const cls of classes) {
        expenseCost[cls.id] += e.amount * (cls.studentCount / totalStudents);
      }
    }
  }

  const totalCost: Record<string, number> = {};
  for (const cls of classes) {
    totalCost[cls.id] = (salaryCost[cls.id] || 0) + (expenseCost[cls.id] || 0);
  }

  return { salaryCost, expenseCost, totalCost, unallocatedSchoolCost };
}

/**
 * "Salários sem turma": folha do mês (RPC get_payroll_by_month, a mesma do Dashboard)
 * menos o salário já rateado nas turmas exibidas. Entra aqui o professor ativo sem vínculo com turma e qualquer salário
 * ativo não alocado a uma turma da tabela. Por ser a diferença, turmas + esta linha fecham com a folha do Dashboard.
 * Arredondado em centavos (o rateio gera dízima) e nunca negativo.
 */
export function unassignedSalary(payroll: number, salaryCost: Record<string, number>, classIds: string[]): number {
  const allocated = classIds.reduce((s, id) => s + (salaryCost[id] || 0), 0);
  return Math.max(0, Math.round((payroll - allocated) * 100) / 100);
}
