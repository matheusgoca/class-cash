import { describe, it, expect } from "vitest";
import { classCapacity, classOccupancyLabel, computeClassHealthMetrics, countActiveStudentsByClass } from "./classHealth";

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

  it("sem capacidade (null ou 0): não definida, nunca 'Quase Lotada'", () => {
    for (const max of [null, undefined, 0]) {
      expect(classCapacity(max)).toBeNull();
      expect(classOccupancyLabel(5, max)).toBe("undefined");
      expect(classOccupancyLabel(0, max)).toBe("undefined");
    }
  });

  it.each([
    [0, "available"],
    [6, "available"],
    [7, "moderate"],
    [8, "moderate"],
    [9, "full"],
    [12, "full"],
  ])("%i de 10 vagas: %s", (n, label) => {
    expect(classOccupancyLabel(n as number, 10)).toBe(label);
  });

  it("o Dashboard chega à mesma contagem", () => {
    const m = computeClassHealthMetrics({
      classes: [{ id: "t1", max_capacity: null, monthly_fee: null }],
      students, enrollments, contracts: [], receivedByClass: {}, defaultRateByClass: {}, year: 2026, month: 12,
    });
    expect(m.t1.activeStudents).toBe(1);
    expect(m.t1.occupancyPct).toBeNull();
  });
});
