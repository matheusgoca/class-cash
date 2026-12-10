// Atraso antigo (mais de 90 dias) limita a saúde da turma a Atenção.
import { describe, it, expect } from "vitest";
import {
  OLD_OVERDUE_DAYS,
  applyOldOverdue,
  computeClassHealthMetrics,
  oldOverdueByClass,
  type ClassHealthStatus,
} from "./classHealth";
import { classHealthChips } from "./classHealthChips";
import { oldOverdueLabel } from "./classHealthView";
import { addDaysToDateStr, todaySaoPaulo } from "./dateUtils";
import type { ListTuition } from "./tuitionList";

// Sem relógio fixo de propósito: o `npm run test:dates` passa por aqui com cada data de borda.
const today = todaySaoPaulo();
const ago = (days: number) => addDaysToDateStr(today, -days);
let n = 0;
const t = (student: string, classId: string | null, days: number, extra: Partial<ListTuition> = {}): ListTuition => ({
  id: `t${++n}`, student_id: student, student_name: student, class_id: classId, class_name: classId ? `Turma ${classId}` : null,
  amount: 100, final_amount: null, status: "overdue", due_date: ago(days), payment_method: null, renegotiation_id: null, ...extra,
});

describe("oldOverdueByClass", () => {
  it("o corte é 90 dias: 90 não conta, 91 conta", () => {
    expect(OLD_OVERDUE_DAYS).toBe(90);
    expect(oldOverdueByClass([t("s1", "A", 90)], today)).toEqual({});
    expect(oldOverdueByClass([t("s1", "A", 91)], today)).toEqual({ A: 1 });
    expect(oldOverdueByClass([t("s1", "A", 91, { status: "pending" })], today)).toEqual({ A: 1 });
  });

  it("conta alunos, não parcelas", () => {
    expect(oldOverdueByClass([t("s1", "A", 200), t("s1", "A", 100), t("s2", "A", 91), t("s3", "B", 91)], today)).toEqual({ A: 2, B: 1 });
  });

  it("paga, cancelada e bolsa 100% ficam fora", () => {
    const rows = [
      t("s1", "A", 200, { status: "paid" }),
      t("s2", "A", 200, { status: "cancelled" }),
      t("s3", "A", 200, { payment_method: "bolsa" }),
      t("s4", "A", 200, { status: "pending", payment_method: "Bolsa" }),
    ];
    expect(oldOverdueByClass(rows, today)).toEqual({});
  });

  it("a turma do aluno é a da parcela atrasada mais recente, como na aba Em atraso", () => {
    expect(oldOverdueByClass([t("s1", "A", 200), t("s1", "B", 10)], today)).toEqual({ B: 1 });
    expect(oldOverdueByClass([t("s1", "A", 200), t("s1", null, 10)], today)).toEqual({ A: 1 });
  });
});

describe("applyOldOverdue: teto Atenção", () => {
  it.each<[ClassHealthStatus, ClassHealthStatus]>([
    ["excellent", "warning"],
    ["good", "warning"],
    ["warning", "warning"],
    ["critical", "critical"],
    ["nodata", "warning"],
  ])("%s com um aluno em atraso antigo vira %s", (base, expected) => {
    expect(applyOldOverdue(base, 1)).toEqual({ status: expected, oldOverdueStudents: 1 });
  });

  it("sem atraso antigo o estado não muda", () => {
    for (const s of ["excellent", "good", "warning", "critical", "nodata"] as const) {
      expect(applyOldOverdue(s, 0)).toEqual({ status: s, oldOverdueStudents: 0 });
    }
  });

  it("computeClassHealthMetrics devolve o estado com o teto e a razão; a taxa não muda", () => {
    const m = computeClassHealthMetrics({
      classes: [{ id: "A", max_capacity: null, monthly_fee: null }],
      students: [], enrollments: [], contracts: [], receivedByClass: {}, defaultRateByClass: {},
      oldOverdueStudentsByClass: { A: 3 }, year: 2026, month: 0,
    }).A;
    expect(m.status).toBe("warning");
    expect(m.oldOverdueStudents).toBe(3);
    expect(m.defaultRate).toBeNull();
  });
});

describe("selo e etiquetas", () => {
  it("singular e plural", () => {
    expect(oldOverdueLabel(1)).toBe("Atraso antigo: 1 aluno");
    expect(oldOverdueLabel(2)).toBe("Atraso antigo: 2 alunos");
  });

  it("é a primeira etiqueta do card e tira o 'Sem alertas'", () => {
    const chips = classHealthChips({ occupancyPct: 100, defaultRate: 40, studentsWithoutContract: 2, oldOverdueStudents: 2 });
    expect(chips[0]).toEqual({ kind: "old-overdue", tone: "warning", label: "Atraso antigo: 2 alunos" });
    expect(chips).toHaveLength(3);
    expect(classHealthChips({ occupancyPct: 100, defaultRate: 0, studentsWithoutContract: 0, oldOverdueStudents: 1 }).map((c) => c.kind)).toEqual(["old-overdue"]);
    expect(classHealthChips({ occupancyPct: 100, defaultRate: 0, studentsWithoutContract: 0, oldOverdueStudents: 0 }).map((c) => c.kind)).toEqual(["ok"]);
  });
});
