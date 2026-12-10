import { describe, it, expect } from "vitest";
import { createFakePostgrest } from "./fakePostgrest";
import { fetchDelinquencyData, fetchProfitabilityData, fetchTuitionList } from "./reportData";
import { computeProfitability } from "./profitability";
import { computeDelinquencyReport } from "./delinquencyReport";

const SCHOOL = "s1";
const TODAY = "2026-12-08";

const tuition = (i: number, due: string, status = "paid", classId = "A") => ({
  id: `t${i}`, school_id: SCHOOL, student_id: `s${i % 50}`, amount: 100, final_amount: status === "paid" ? 100 : null, status, due_date: due,
  paid_date: status === "paid" ? due : null, description: null, payment_method: null, renegotiation_id: null,
  students: { full_name: `Aluno ${i % 50}` }, contracts: { class_id: classId, classes: { name: `Turma ${classId}` } },
});

function db(tables: Record<string, Record<string, unknown>[]>) {
  const fake = createFakePostgrest(tables);
  return { fake, client: { ...fake.client, rpc: async () => ({ data: [{ month: "2026-11-01", payroll: 1000 }], error: null }) } };
}

describe("dados dos Relatórios: acima de 1.000 linhas e sempre por período", () => {
  it("Rentabilidade: 1.200 mensalidades do mês chegam inteiras e as de outros meses nem são baixadas", async () => {
    const inMonth = Array.from({ length: 1200 }, (_, i) => tuition(i, `2026-11-${String((i % 28) + 1).padStart(2, "0")}`));
    const other = Array.from({ length: 300 }, (_, i) => tuition(5000 + i, "2026-03-10"));
    const { fake, client } = db({
      classes: [{ id: "A", school_id: SCHOOL, name: "Turma A", max_capacity: 20, class_teachers: [] }],
      students: [{ id: "s1", school_id: SCHOOL, status: "active" }],
      enrollments: [],
      tuitions: [...inMonth, ...other],
      service_charges: [], expenses: [],
    });
    const data = await fetchProfitabilityData(client, SCHOOL, "2026-11", TODAY);
    expect(data.tuitions).toHaveLength(1200);
    expect(data.tuitions.every((t) => t.due_date.startsWith("2026-11"))).toBe(true);
    expect(data.payroll).toBe(1000);
    // o filtro de período foi enviado ao servidor; a única consulta sem início é a das vencidas em aberto (atraso antigo)
    const calls = fake.calls.filter((c) => c.table === "tuitions");
    const openOverdue = calls.filter((c) => c.filters.some(([op, column, value]) => op === "neq" && column === "status" && value === "paid"));
    expect(openOverdue.length).toBeGreaterThan(0);
    for (const c of openOverdue) expect(c.filters.some(([op, column]) => op === "lte" && column === "due_date")).toBe(true);
    for (const c of calls.filter((x) => !openOverdue.includes(x))) expect(c.filters.some(([op]) => op === "or" || op === "gte")).toBe(true);
    const r = computeProfitability({ regime: "previsto", month: "2026-11", classes: data.classes, students: data.students, enrollments: data.enrollments, tuitions: data.tuitions, serviceCharges: data.serviceCharges, expenses: data.expenses, payroll: data.payroll });
    expect(r.totals.revenue).toBe(1200 * 100);
  });

  it("Inadimplência: 1.200 na janela e 1.100 em atraso, sem cortar em 1.000; canceladas e futuras ficam de fora", async () => {
    const windowRows = Array.from({ length: 1200 }, (_, i) => tuition(i, "2026-11-05", i % 6 === 0 ? "overdue" : "paid"));
    const late = Array.from({ length: 1100 }, (_, i) => tuition(9000 + i, "2026-02-01", "overdue"));
    const noise = [tuition(99999, "2026-11-05", "cancelled"), tuition(99998, "2027-01-05", "pending")];
    const { fake, client } = db({ tuitions: [...windowRows, ...late, ...noise], classes: [{ id: "A", school_id: SCHOOL, name: "Turma A" }] });
    const data = await fetchDelinquencyData(client, SCHOOL, "2026-11", TODAY);
    expect(data.windowRows).toHaveLength(1200);
    expect(data.lateRows).toHaveLength(1200 / 6 + 1100);
    expect(data.lateRows.some((t) => t.status === "cancelled" || t.due_date > TODAY)).toBe(false);
    expect(fake.calls.some((c) => c.table === "tuitions" && c.range && c.range[0] >= 1000)).toBe(true);
    const rep = computeDelinquencyReport({ month: "2026-11", today: TODAY, classes: data.classes, windowRows: data.windowRows, lateRows: data.lateRows });
    expect(rep.rows[0].rate).toBeCloseTo(100 / 6, 5);
    expect(rep.late.tuitions).toBe(1300);
  });

  it("Mensalidades: só o intervalo pedido", async () => {
    const { client } = db({ tuitions: [tuition(1, "2026-10-31"), tuition(2, "2026-11-01"), tuition(3, "2026-11-30"), tuition(4, "2026-12-01")] });
    const rows = await fetchTuitionList(client, SCHOOL, { start: "2026-11-01", end: "2026-11-30" });
    expect(rows.map((r) => r.id).sort()).toEqual(["t2", "t3"]);
    expect(rows[0].student_name).toMatch(/Aluno/);
  });
});
