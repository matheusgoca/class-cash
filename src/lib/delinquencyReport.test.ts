import { describe, it, expect } from "vitest";
import { computeDelinquency, delinquencyPeriod } from "./delinquency";
import { computeDelinquencyReport, delinquencyFetchRange, statusOfRate, type ReportTuition } from "./delinquencyReport";

// Hoje fixo: 08/12/2026. Mês do filtro: novembro (fechado).
const TODAY = "2026-12-08";
const classes = [{ id: "A", name: "Turma A" }, { id: "B", name: "Turma B" }, { id: "C", name: "Turma C" }];
let n = 0;
const t = (class_id: string | null, student: string, due_date: string, status: string, amount = 1000, extra: Partial<ReportTuition> = {}): ReportTuition => ({
  id: `t${++n}`, student_id: student, student_name: `Aluno ${student}`, class_id, class_name: class_id ? `Turma ${class_id}` : null,
  amount, final_amount: status === "paid" ? amount : null, status, due_date, payment_method: null, renegotiation_id: null, ...extra,
});

const rows: ReportTuition[] = [
  // Turma A: 4 vencidas em nov, 1 não paga
  t("A", "a1", "2026-11-05", "paid"), t("A", "a2", "2026-11-05", "paid"), t("A", "a3", "2026-11-05", "paid"), t("A", "a4", "2026-11-05", "overdue"),
  // Turma B: tudo pago → 0% (com base: não é "sem histórico")
  t("B", "b1", "2026-11-10", "paid"),
  // Turma C: só a vencer (nada vencido) → sem histórico
  t("C", "c1", "2026-12-20", "pending"),
  // canceladas e bolsa 100% não entram
  t("A", "a1", "2026-11-06", "cancelled"),
  t("A", "a5", "2026-11-06", "paid", 1000, { final_amount: 0 }),
  // meses anteriores para as barras
  t("A", "a1", "2026-10-05", "paid"), t("A", "a2", "2026-10-05", "overdue"),
  t("A", "a1", "2026-06-05", "paid"),
];
const lateRows = rows.filter((r) => r.status === "overdue" || r.status === "pending").filter((r) => r.due_date < TODAY).concat(
  [t("A", "a9", "2026-02-01", "overdue", 500)], // vencida há muito tempo, fora da janela
);

const run = (classId?: string) => computeDelinquencyReport({ month: "2026-11", today: TODAY, classes, windowRows: rows, lateRows, classId });

describe("Inadimplência dos Relatórios", () => {
  it("o cartão de 3 meses é exatamente computeDelinquency (a mesma regra do Dashboard e da tela Turmas)", () => {
    const r = run();
    expect(r.rolling).toEqual(computeDelinquency(rows, delinquencyPeriod("2026-11", TODAY), TODAY));
    expect(r.period.label).toBe("set–nov");
  });

  it("mês em andamento no filtro: a taxa e a tabela são as dos 3 meses fechados", () => {
    const current = computeDelinquencyReport({ month: "2026-12", today: TODAY, classes, windowRows: rows, lateRows });
    expect(current.period.label).toBe("set–nov");
    expect(current.rolling).toEqual(run().rolling);
    expect(current.rows).toEqual(run().rows);
  });

  it("sem nada vencido a taxa é nula (Sem histórico) e nunca 0%; com tudo pago é 0% de verdade", () => {
    const r = run();
    expect(r.rows.find((x) => x.id === "C")!.rate).toBeNull();
    expect(r.rows.find((x) => x.id === "C")!.status).toBe("nodata");
    expect(r.rows.find((x) => x.id === "B")!.rate).toBe(0);
    expect(r.rows.find((x) => x.id === "B")!.status).toBe("excellent");
  });

  it("a situação usa os cortes 5/15/30 de classHealth", () => {
    expect(statusOfRate(4.9)).toBe("excellent");
    expect(statusOfRate(5)).toBe("good");
    expect(statusOfRate(15)).toBe("warning");
    expect(statusOfRate(30)).toBe("critical");
    expect(statusOfRate(null)).toBe("nodata");
  });

  it("turma A: 2 em aberto de 6 vencidas em 3 meses (33%) → Crítico; turmas críticas conta só as com ≥ 30%", () => {
    const r = run();
    const a = r.rows.find((x) => x.id === "A")!;
    expect(a.rate).toBeCloseTo(100 / 3, 5);
    expect(a.status).toBe("critical");
    expect(r.criticalClasses).toBe(1);
  });

  it("as barras são 6 meses fechados terminando no mês fechado do filtro e cada uma bate com computeDelinquency", () => {
    const r = run();
    expect(r.bars.map((b) => b.month)).toEqual(["2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"]);
    expect(r.bars[0].rate).toBe(0); // junho: só uma paga
    expect(r.bars[1].rate).toBeNull(); // julho: sem cobrança → sem histórico, nunca 0%
    expect(r.bars[5].rate).toBeCloseTo(20, 5); // novembro: A 4 (1 aberta) + B 1 = 1/5
  });

  it("mês em andamento nunca entra nas barras: a janela termina no último mês fechado", () => {
    const r = computeDelinquencyReport({ month: "2026-12", today: TODAY, classes, windowRows: rows, lateRows });
    expect(r.bars.at(-1)!.month).toBe("2026-11");
    expect(r.bars).toHaveLength(6);
  });

  it("em atraso: todo o vencido, sem janela, com alunos, valor e o maior atraso", () => {
    const r = run();
    expect(r.late.tuitions).toBe(3); // a4 (nov), a2 (out) e a9 (fev)
    expect(r.late.students).toBe(3);
    expect(r.late.value).toBe(1000 + 1000 + 500);
    expect(r.late.longest?.studentId).toBe("a9");
    expect(r.late.longest?.className).toBe("Turma A");
  });

  it("turma filtrada: a linha e a taxa são idênticas às da linha sem filtro", () => {
    const full = run();
    for (const c of classes) {
      const one = run(c.id);
      expect(one.rows).toEqual([full.rows.find((x) => x.id === c.id)]);
      expect(one.filteredClassStatus).toBe(full.rows.find((x) => x.id === c.id)!.status);
      expect(one.rolling.rate).toEqual(full.rows.find((x) => x.id === c.id)!.rate);
    }
  });

  it("a faixa de download vai do início mais antigo (barras ou 3 meses) até ontem", () => {
    expect(delinquencyFetchRange("2026-11", TODAY)).toEqual({ start: "2026-06-01", end: "2026-12-07" });
    expect(delinquencyFetchRange("2026-12", TODAY)).toEqual({ start: "2026-06-01", end: "2026-12-07" });
  });
});
