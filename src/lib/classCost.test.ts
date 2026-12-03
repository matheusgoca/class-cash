import { describe, it, expect } from "vitest";
import { computeClassCosts, unassignedSalary } from "./classCost";

describe("computeClassCosts", () => {
  it("divide o salário igualmente quando nem todas as turmas do professor têm weeklyHours", () => {
    const { salaryCost } = computeClassCosts(
      [{ id: "A", studentCount: 10 }, { id: "B", studentCount: 10 }],
      [
        { classId: "A", teacherId: "t1", salary: 1000, teacherStatus: "active", weeklyHours: 10 },
        { classId: "B", teacherId: "t1", salary: 1000, teacherStatus: "active", weeklyHours: null },
      ],
      []
    );
    expect(salaryCost["A"]).toBe(500);
    expect(salaryCost["B"]).toBe(500);
  });

  it("divide o salário proporcional às horas quando todas as turmas do professor têm weeklyHours", () => {
    const { salaryCost } = computeClassCosts(
      [{ id: "A", studentCount: 10 }, { id: "B", studentCount: 10 }],
      [
        { classId: "A", teacherId: "t1", salary: 1000, teacherStatus: "active", weeklyHours: 10 },
        { classId: "B", teacherId: "t1", salary: 1000, teacherStatus: "active", weeklyHours: 30 },
      ],
      []
    );
    expect(salaryCost["A"]).toBe(250);
    expect(salaryCost["B"]).toBe(750);
  });

  it("despesa com class_id é custo direto daquela turma", () => {
    const { expenseCost } = computeClassCosts(
      [{ id: "A", studentCount: 10 }, { id: "B", studentCount: 10 }],
      [],
      [{ amount: 300, classId: "A", allocationMethod: "per_class" }]
    );
    expect(expenseCost["A"]).toBe(300);
    expect(expenseCost["B"]).toBe(0);
  });

  it("despesa geral per_class é dividida igualmente entre as turmas ativas", () => {
    const { expenseCost } = computeClassCosts(
      [{ id: "A", studentCount: 10 }, { id: "B", studentCount: 30 }],
      [],
      [{ amount: 200, classId: null, allocationMethod: "per_class" }]
    );
    expect(expenseCost["A"]).toBe(100);
    expect(expenseCost["B"]).toBe(100);
  });

  it("despesa geral per_student é dividida proporcionalmente por aluno matriculado", () => {
    const { expenseCost } = computeClassCosts(
      [{ id: "A", studentCount: 10 }, { id: "B", studentCount: 30 }],
      [],
      [{ amount: 400, classId: null, allocationMethod: "per_student" }]
    );
    expect(expenseCost["A"]).toBe(100);
    expect(expenseCost["B"]).toBe(300);
  });

  it("despesa geral 'school' não entra no custo de nenhuma turma, mas soma em unallocatedSchoolCost", () => {
    const { expenseCost, unallocatedSchoolCost } = computeClassCosts(
      [{ id: "A", studentCount: 10 }, { id: "B", studentCount: 10 }],
      [],
      [
        { amount: 500, classId: null, allocationMethod: "school" },
        { amount: 150, classId: null, allocationMethod: "school" },
      ]
    );
    expect(expenseCost["A"]).toBe(0);
    expect(expenseCost["B"]).toBe(0);
    expect(unallocatedSchoolCost).toBe(650);
  });

  it("totalCost por turma é salaryCost + expenseCost, e não inclui unallocatedSchoolCost", () => {
    const { totalCost, unallocatedSchoolCost } = computeClassCosts(
      [{ id: "A", studentCount: 10 }],
      [{ classId: "A", teacherId: "t1", salary: 1000, teacherStatus: "active", weeklyHours: null }],
      [
        { amount: 50, classId: "A", allocationMethod: "per_class" },
        { amount: 999, classId: null, allocationMethod: "school" },
      ]
    );
    expect(totalCost["A"]).toBe(1050);
    expect(unallocatedSchoolCost).toBe(999);
  });
});

// Reconciliação com o Dashboard: custos de salário das turmas + "Salários sem turma" = folha da RPC.
describe("salários sem turma", () => {
  type Teacher = { id: string; salary: number; status: string | null };
  const classes = [{ id: "A", studentCount: 10 }, { id: "B", studentCount: 5 }, { id: "C", studentCount: 0 }];
  // Mesma regra da RPC get_active_teachers_salary_sum: soma de salary com status = 'active'.
  const rpcRule = (teachers: Teacher[]) => teachers.filter((t) => t.status === "active").reduce((s, t) => s + t.salary, 0);
  const t = (id: string, salary: number, status: string | null = "active"): Teacher => ({ id, salary, status });

  const scenarios: { name: string; teachers: Teacher[]; links: [string, string, number?][]; unassigned: number }[] = [
    { name: "todos vinculados", teachers: [t("p1", 3000), t("p2", 2000)], links: [["p1", "A"], ["p2", "B"]], unassigned: 0 },
    { name: "nenhum vinculado", teachers: [t("p1", 3000), t("p2", 2000)], links: [], unassigned: 5000 },
    { name: "parte vinculada", teachers: [t("p1", 3000), t("p2", 2000.5)], links: [["p1", "A"]], unassigned: 2000.5 },
    { name: "professor em duas turmas", teachers: [t("p1", 1000), t("p2", 700)], links: [["p1", "A"], ["p1", "B"]], unassigned: 700 },
    { name: "três turmas com dízima", teachers: [t("p1", 1000)], links: [["p1", "A"], ["p1", "B"], ["p1", "C"]], unassigned: 0 },
    { name: "horas semanais proporcionais", teachers: [t("p1", 1000)], links: [["p1", "A", 7], ["p1", "B", 13]], unassigned: 0 },
    { name: "inativo vinculado", teachers: [t("p1", 3000), t("p2", 2000, "inactive")], links: [["p1", "A"], ["p2", "B"]], unassigned: 0 },
    { name: "inativo sem turma e status vazio", teachers: [t("p1", 3000, "inactive"), t("p2", 900, null), t("p3", 100)], links: [["p2", "A"]], unassigned: 100 },
  ];

  it.each(scenarios)("$name", ({ teachers, links, unassigned }) => {
    const assignments = links.map(([teacherId, classId, weeklyHours]) => {
      const teacher = teachers.find((x) => x.id === teacherId)!;
      return { classId, teacherId, salary: teacher.salary, teacherStatus: teacher.status, weeklyHours: weeklyHours ?? null };
    });
    const { salaryCost } = computeClassCosts(classes, assignments, []);
    const rest = unassignedSalary(rpcRule(teachers), salaryCost, classes.map((c) => c.id));
    expect(rest).toBe(unassigned);
    const allocated = classes.reduce((s, c) => s + salaryCost[c.id], 0);
    expect(allocated + rest).toBeCloseTo(rpcRule(teachers), 2);
  });

  it("professor inativo não gera custo na turma", () => {
    const { salaryCost, totalCost } = computeClassCosts(
      classes,
      [{ classId: "A", teacherId: "p1", salary: 2000, teacherStatus: "inactive" }],
      []
    );
    expect(salaryCost["A"]).toBe(0);
    expect(totalCost["A"]).toBe(0);
  });

  it("salário alocado a turma que não está na tabela entra em sem turma", () => {
    expect(unassignedSalary(1500, { A: 1000, X: 500 }, ["A"])).toBe(500);
  });

  it("nunca devolve valor negativo", () => {
    expect(unassignedSalary(0, { A: 10 }, ["A"])).toBe(0);
  });
});
