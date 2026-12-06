import { describe, it, expect } from "vitest";
import { OCCUPANCY_CUTS, classCapacity, classOccupancyLabel, computeClassHealthMetrics, countActiveStudentsByClass } from "./classHealth";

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

  // Faixas de Turmas: abaixo do corte do "Bom" do Dashboard = disponível; do corte até 90% = moderada;
  // de 90% até a capacidade = quase lotada; acima da capacidade = acima.
  it.each([
    [0, 100, "available"],
    [59, 100, "available"],
    [599, 1000, "available"],
    [60, 100, "moderate"],
    [89, 100, "moderate"],
    [90, 100, "full"],
    [100, 100, "full"],
    [101, 100, "over"],
    [12, 10, "over"],
  ])("%i de %i vagas: %s", (n, cap, label) => {
    expect(classOccupancyLabel(n as number, cap as number)).toBe(label);
  });

  it("o corte de Disponível/Moderada é o do Dashboard (OCCUPANCY_CUTS.good), sem número próprio", () => {
    const cap = 1000;
    const at = Math.round((OCCUPANCY_CUTS.good / 100) * cap);
    expect(classOccupancyLabel(at - 1, cap)).toBe("available");
    expect(classOccupancyLabel(at, cap)).toBe("moderate");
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
