import { describe, it, expect } from "vitest";
import { computeClassReceivedRevenue, monthBounds } from "./classRevenue";
import { calculateMonthlyBalance } from "./financialBalance";

// Mês de referência: novembro/2026 (month 0-indexed, como Date#getMonth())
const YEAR = 2026;
const NOV = 10;

describe("monthBounds", () => {
  it("devolve o primeiro e o último dia do mês, inclusive fevereiro e dezembro", () => {
    expect(monthBounds(2026, 10)).toEqual({ start: "2026-11-01", end: "2026-11-30" });
    expect(monthBounds(2028, 1)).toEqual({ start: "2028-02-01", end: "2028-02-29" });
    expect(monthBounds(2026, 11)).toEqual({ start: "2026-12-01", end: "2026-12-31" });
  });
});

describe("computeClassReceivedRevenue (mesmo critério do Saldo Realizado: paid_date no mês)", () => {
  const enrollments = [
    { student_id: "s1", class_id: "A" },
    { student_id: "s2", class_id: "B" },
  ];

  it("soma mensalidades pagas no mês pelo paid_date, não pelo due_date", () => {
    const r = computeClassReceivedRevenue({
      tuitions: [
        // vence em outubro, paga em novembro: entra em novembro
        { class_id: "A", status: "paid", amount: 500, final_amount: 480, due_date: "2026-10-05", paid_date: "2026-11-02" },
        // vence em novembro, paga em dezembro: não entra em novembro
        { class_id: "A", status: "paid", amount: 500, final_amount: 500, due_date: "2026-11-05", paid_date: "2026-12-01" },
        // pendente: não entra
        { class_id: "A", status: "pending", amount: 500, final_amount: null, due_date: "2026-11-10", paid_date: null },
        // limites do mês
        { class_id: "B", status: "paid", amount: 100, final_amount: 100, due_date: "2026-11-01", paid_date: "2026-11-01" },
        { class_id: "B", status: "paid", amount: 200, final_amount: 200, due_date: "2026-11-30", paid_date: "2026-11-30" },
      ],
      serviceCharges: [],
      enrollments,
      year: YEAR,
      month: NOV,
    });
    expect(r).toEqual({ A: 480, B: 300 });
  });

  it("usa getTuitionValue (final_amount ?? amount)", () => {
    const r = computeClassReceivedRevenue({
      tuitions: [{ class_id: "A", status: "paid", amount: 500, final_amount: null, due_date: "2026-11-05", paid_date: "2026-11-05" }],
      serviceCharges: [],
      enrollments,
      year: YEAR,
      month: NOV,
    });
    expect(r.A).toBe(500);
  });

  it("soma serviços pagos no mês na turma do aluno (pela matrícula)", () => {
    const r = computeClassReceivedRevenue({
      tuitions: [],
      serviceCharges: [
        { student_id: "s1", status: "paid", amount: 150, paid_date: "2026-11-10" },
        { student_id: "s1", status: "paid", amount: 999, paid_date: "2026-10-31" },
        { student_id: "s2", status: "pending", amount: 70, paid_date: null },
        // aluno sem matrícula: não tem turma
        { student_id: "sx", status: "paid", amount: 40, paid_date: "2026-11-10" },
      ],
      enrollments,
      year: YEAR,
      month: NOV,
    });
    expect(r).toEqual({ A: 150 });
  });

  it("ignora mensalidade sem turma e canceladas", () => {
    const r = computeClassReceivedRevenue({
      tuitions: [
        { class_id: null, status: "paid", amount: 500, final_amount: 500, due_date: "2026-11-05", paid_date: "2026-11-05" },
        { class_id: "A", status: "cancelled", amount: 500, final_amount: 500, due_date: "2026-11-05", paid_date: "2026-11-05" },
      ],
      serviceCharges: [{ student_id: "s1", status: "cancelled", amount: 90, paid_date: "2026-11-05" }],
      enrollments,
      year: YEAR,
      month: NOV,
    });
    expect(r).toEqual({});
  });

  it("a soma das turmas fecha com a Receita Realizada do Saldo quando tudo tem turma", () => {
    const tuitions = [
      { class_id: "A", status: "paid", amount: 500, final_amount: 450, due_date: "2026-10-05", paid_date: "2026-11-03" },
      { class_id: "B", status: "paid", amount: 300, final_amount: 0, due_date: "2026-11-05", paid_date: "2026-11-05", payment_method: "bolsa" },
      { class_id: "B", status: "paid", amount: 300, final_amount: 300, due_date: "2026-11-05", paid_date: "2026-12-02" },
      { class_id: "A", status: "overdue", amount: 500, final_amount: null, due_date: "2026-11-05", paid_date: null },
    ];
    const serviceCharges = [
      { student_id: "s2", status: "paid", amount: 120, due_date: "2026-11-01", paid_date: "2026-11-20" },
      { student_id: "s1", status: "pending", amount: 80, due_date: "2026-11-01", paid_date: null },
    ];
    const perClass = computeClassReceivedRevenue({ tuitions, serviceCharges, enrollments, year: YEAR, month: NOV });
    const balance = calculateMonthlyBalance({ tuitions, serviceCharges, expenses: [], monthlySalaries: 0, year: YEAR, month: NOV });
    const sum = Object.values(perClass).reduce((s, v) => s + v, 0);
    expect(sum).toBe(balance.realizedRevenue);
    expect(sum).toBe(570);
  });
});
