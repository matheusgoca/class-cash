import { describe, it, expect } from "vitest";
import { classCapacity, computeClassHealthMetrics, countActiveStudentsByClass } from "./classHealth";

const students = [
  { id: "a", status: "active" },
  { id: "b", status: "inactive" },
  { id: "c", status: "active" },
];
const enrollments = [
  { student_id: "a", class_id: "t1" },
  { student_id: "b", class_id: "t1" },
  { student_id: "c", class_id: "t2" },
  { student_id: "de-outra-escola", class_id: "t1" },
];

describe("ocupação da turma (mesma regra em Turmas e no Dashboard)", () => {
  it("conta só alunos ativos da escola", () => {
    const m = countActiveStudentsByClass(students, enrollments);
    expect(m.t1).toEqual(["a"]);
    expect(m.t2).toEqual(["c"]);
  });

  it("sem capacidade (null, vazia ou 0): não definida", () => {
    for (const max of [null, undefined, 0]) expect(classCapacity(max)).toBeNull();
    expect(classCapacity(10)).toBe(10);
  });

  it("o Dashboard chega à mesma contagem", () => {
    const m = computeClassHealthMetrics({
      classes: [{ id: "t1", max_capacity: null, monthly_fee: null }],
      students, enrollments, contracts: [], receivedByClass: {}, defaultRateByClass: {}, oldOverdueStudentsByClass: {}, year: 2026, month: 12,
    });
    expect(m.t1.activeStudents).toBe(1);
    expect(m.t1.occupancyPct).toBeNull();
  });
});
