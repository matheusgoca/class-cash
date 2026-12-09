import { describe, it, expect } from "vitest";
import { calculateMonthlyBalance } from "./financialBalance";
import { computeClassReceivedRevenue } from "./classRevenue";
import { sumPayroll } from "./payroll";
import { computeProfitability, filterProfitability, margin, expensesOfRegime, type ProfitClass, type ProfitExpense } from "./profitability";

// Escola fictícia, novembro de 2026.
const MONTH = "2026-11";
const T = (id: string, name: string, salary: number, status = "active", inactive_since: string | null = null) => ({ id, name, salary, status, inactive_since });
const ana = T("t1", "Ana", 3000);
const bia = T("t2", "Bia", 2000);
const caio = T("t3", "Caio", 1000); // sem turma
const dora = T("t4", "Dora", 900, "inactive", "2026-11-20"); // inativada em 20/11: ainda entra na folha de novembro
const edu = T("t5", "Edu", 800, "inactive", "2026-11-01"); // inativado em 01/11: fora de novembro
const teachers = [ana, bia, caio, dora, edu];
const link = (t: (typeof teachers)[number], hours: number | null = null) => ({ teacher_id: t.id, weekly_hours: hours, teachers: { salary: t.salary, status: t.status, inactive_since: t.inactive_since } });

const classes: ProfitClass[] = [
  { id: "A", name: "Turma A", class_teachers: [link(ana), link(bia)] },
  { id: "B", name: "Turma B", class_teachers: [link(ana), link(dora), link(edu)] },
  { id: "C", name: "Turma C", class_teachers: [] },
];
const stu = (id: string, status = "active") => ({ id, status });
const students = [stu("a1"), stu("a2"), stu("a3"), stu("b1"), stu("b2"), stu("b3", "inactive"), stu("x1")];
const enrollments = [
  { student_id: "a1", class_id: "A" }, { student_id: "a2", class_id: "A" }, { student_id: "a3", class_id: "A" },
  { student_id: "b1", class_id: "B" }, { student_id: "b2", class_id: "B" }, { student_id: "b3", class_id: "B" },
];
const tu = (class_id: string | null, amount: number, status: string, due_date: string, paid_date: string | null = null, final_amount: number | null = null) => ({ class_id, amount, final_amount, status, due_date, paid_date });
const tuitions = [
  tu("A", 1000, "paid", "2026-11-05", "2026-11-04"),
  tu("A", 1000, "pending", "2026-11-25"),
  tu("A", 1000, "paid", "2026-10-28", "2026-11-03", 1020), // vencia em outubro, pago em novembro (multa)
  tu("A", 1000, "paid", "2026-11-28", "2026-12-02"), // vence em novembro, pago em dezembro
  tu("B", 800, "overdue", "2026-11-10"),
  tu("B", 800, "paid", "2026-11-12", "2026-11-12"),
  tu("B", 800, "cancelled", "2026-11-15"),
  tu(null, 500, "paid", "2026-11-20", "2026-11-21"), // parcela de renegociação, sem turma
  tu(null, 300, "pending", "2026-11-29"),
  tu("A", 0, "paid", "2026-11-05", "2026-11-05", 0), // bolsa 100%
];
const svc = (student_id: string, amount: number, status: string, due_date: string, paid_date: string | null = null) => ({ student_id, amount, status, due_date, paid_date });
const serviceCharges = [
  svc("a1", 150, "paid", "2026-11-10", "2026-11-10"),
  svc("b1", 90, "pending", "2026-11-20"),
  svc("x1", 70, "paid", "2026-11-15", "2026-11-16"), // aluno sem matrícula: sem turma
  svc("a2", 60, "cancelled", "2026-11-10"),
];
const exp = (amount: number, status: string, due_date: string, paid_date: string | null, class_id: string | null, method: "school" | "per_class" | "per_student"): ProfitExpense => ({
  amount, status, due_date, paid_date, class_id, expense_categories: { allocation_method: method },
});
const expenses: ProfitExpense[] = [
  exp(400, "paid", "2026-11-03", "2026-11-03", "A", "school"), // direta da turma A
  exp(300, "pending", "2026-11-20", null, null, "per_class"),
  exp(500, "paid", "2026-11-08", "2026-11-08", null, "per_student"),
  exp(600, "paid", "2026-11-09", "2026-11-09", null, "school"), // custo geral
  exp(250, "cancelled", "2026-11-09", null, null, "school"),
  exp(120, "paid", "2026-10-30", "2026-11-02", null, "per_class"), // vencia em outubro, paga em novembro
];
const payroll = sumPayroll(teachers.map((t) => ({ salary: t.salary, status: t.status, inactive_since: t.inactive_since })), MONTH);

const input = (regime: "previsto" | "realizado") => ({ regime, month: MONTH, classes, students, enrollments, tuitions, serviceCharges, expenses, payroll });
const [Y, M0] = [2026, 10];
const balance = calculateMonthlyBalance({
  tuitions, serviceCharges, expenses, monthlySalaries: payroll, year: Y, month: M0,
});

describe("Rentabilidade: identidade com o Saldo do Dashboard, nos dois regimes", () => {
  it("a folha de teste inclui quem saiu no mês e exclui quem saiu no dia 1", () => {
    expect(payroll).toBe(3000 + 2000 + 1000 + 900);
  });

  it("Previsto: Σ turmas + sem turma = receita, custos e resultado do calculateMonthlyBalance", () => {
    const r = computeProfitability(input("previsto"));
    expect(r.totals.revenue).toBeCloseTo(balance.forecastRevenue, 2);
    expect(r.totals.costs).toBeCloseTo(payroll + balance.forecastExpenses, 2);
    expect(r.totals.result).toBeCloseTo(balance.forecast, 2);
    expect(r.rows.reduce((s, x) => s + x.revenue, 0) + r.unassigned.revenue).toBeCloseTo(balance.forecastRevenue, 2);
    expect(r.rows.reduce((s, x) => s + x.salaryCost, 0) + r.unassigned.salaries).toBeCloseTo(payroll, 2);
    expect(r.rows.reduce((s, x) => s + x.expenseCost, 0) + r.unassigned.generalCosts).toBeCloseTo(balance.forecastExpenses, 2);
  });

  it("Realizado: Σ turmas + sem turma = receita, custos e resultado do calculateMonthlyBalance", () => {
    const r = computeProfitability(input("realizado"));
    expect(r.totals.revenue).toBeCloseTo(balance.realizedRevenue, 2);
    expect(r.totals.costs).toBeCloseTo(payroll + balance.realizedExpenses, 2);
    expect(r.totals.result).toBeCloseTo(balance.realized, 2);
  });

  it("os regimes diferem de verdade (o teste não passa por acaso)", () => {
    expect(balance.forecastRevenue).not.toBeCloseTo(balance.realizedRevenue, 2);
    expect(balance.forecastExpenses).not.toBeCloseTo(balance.realizedExpenses, 2);
  });

  it("a receita sem turma é a parcela sem contrato e o serviço de aluno sem matrícula", () => {
    expect(computeProfitability(input("previsto")).unassigned.revenue).toBe(500 + 300 + 70);
    expect(computeProfitability(input("realizado")).unassigned.revenue).toBe(500 + 70);
  });

  it("o realizado por turma é o de computeClassReceivedRevenue (Dashboard e Saúde das Turmas)", () => {
    const received = computeClassReceivedRevenue({ tuitions, serviceCharges, enrollments, year: Y, month: M0 });
    const r = computeProfitability(input("realizado"));
    for (const row of r.rows) expect(row.revenue).toBeCloseTo(received[row.id] ?? 0, 2);
  });

  it("salários sem turma: o professor sem vínculo; o inativado no dia 1 não conta em lugar nenhum", () => {
    const r = computeProfitability(input("previsto"));
    expect(r.unassigned.salaries).toBe(1000);
    // Ana divide 3000 entre A e B (1500 cada); Bia só em A; Dora (900) só em B; Edu fora da folha
    expect(r.rows.find((x) => x.id === "A")!.salaryCost).toBeCloseTo(1500 + 2000, 2);
    expect(r.rows.find((x) => x.id === "B")!.salaryCost).toBeCloseTo(1500 + 900, 2);
  });

  it("custos gerais: categoria 'school' e o que não pôde ser rateado", () => {
    expect(computeProfitability(input("previsto")).unassigned.generalCosts).toBe(600);
    expect(computeProfitability(input("realizado")).unassigned.generalCosts).toBe(600);
    // sem alunos ativos, a despesa per_student não tem para onde ir: vai para custos gerais e o total continua fechando
    const semAlunos = computeProfitability({ ...input("previsto"), students: [], enrollments: [] });
    expect(semAlunos.unassigned.generalCosts).toBe(600 + 500);
    const real = computeProfitability({ ...input("realizado"), students: [], enrollments: [] });
    expect(real.unassigned.generalCosts).toBe(600 + 500);
    expect(real.totals.expenses).toBeCloseTo(balance.realizedExpenses, 2);
  });

  it("escola sem nenhuma turma: toda a receita, folha e despesa ficam 'sem turma' e o total fecha", () => {
    const r = computeProfitability({ ...input("previsto"), classes: [], enrollments: [] });
    expect(r.rows).toEqual([]);
    expect(r.totals.result).toBeCloseTo(balance.forecast, 2);
  });
});

describe("Rentabilidade: turma filtrada = linha da turma sem filtro", () => {
  for (const regime of ["previsto", "realizado"] as const) {
    it(`${regime}: o rateio é da escola inteira e só depois recortado`, () => {
      const full = computeProfitability(input(regime));
      for (const c of classes) {
        const one = filterProfitability(full, c.id);
        const row = full.rows.find((x) => x.id === c.id)!;
        expect(one.rows).toEqual([row]);
        expect(one.totals.revenue).toBe(row.revenue);
        expect(one.totals.costs).toBeCloseTo(row.salaryCost + row.expenseCost, 10);
        expect(one.totals.result).toBeCloseTo(row.result, 10);
        expect(one.totals.margin).toBe(row.margin);
        expect(one.unassigned).toEqual({ revenue: 0, salaries: 0, generalCosts: 0 });
        expect(one.filtered).toBe(true);
      }
    });
  }

  it("a despesa per_class divide pela escola inteira, não pela turma filtrada", () => {
    const full = computeProfitability(input("previsto"));
    const a = filterProfitability(full, "A").rows[0];
    // 300 per_class entre 3 turmas = 100 cada; mais a direta de 400 na A
    // e a per_student de 500 (paga em 08/11, vence em novembro) pelo peso de 3 de 5 alunos = 300
    expect(a.expenseCost).toBeCloseTo(100 + 300 + 400, 2);
    const real = filterProfitability(computeProfitability(input("realizado")), "A").rows[0];
    // 120 per_class (3 turmas) = 40; 500 per_student: A tem 3 de 5 alunos ativos matriculados = 300; direta 400
    expect(real.expenseCost).toBeCloseTo(40 + 300 + 400, 2);
  });

  it("turma que não existe: nenhuma linha e totais zerados", () => {
    const r = filterProfitability(computeProfitability(input("previsto")), "nao-existe");
    expect(r.rows).toEqual([]);
    expect(r.totals.revenue).toBe(0);
    expect(r.totals.margin).toBeNull();
  });
});

describe("margem e despesas por regime", () => {
  it("margem: percentual; sem receita e com custo = -100%; sem nada = nula", () => {
    expect(margin(200, 150)).toBeCloseTo(25);
    expect(margin(0, 50)).toBe(-100);
    expect(margin(0, 0)).toBeNull();
    expect(margin(100, 150)).toBeCloseTo(-50);
  });
  it("despesas: previsto por vencimento sem canceladas; realizado só pagas, por paid_date", () => {
    expect(expensesOfRegime(expenses, "previsto", MONTH).map((e) => Number(e.amount)).sort((a, b) => a - b)).toEqual([300, 400, 500, 600]);
    expect(expensesOfRegime(expenses, "realizado", MONTH).map((e) => Number(e.amount)).sort((a, b) => a - b)).toEqual([120, 400, 500, 600]);
  });
});
