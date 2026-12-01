import { describe, it, expect, vi, afterEach } from "vitest";
import {
  shiftMonth,
  monthKind,
  monthProgress,
  inProgressNotice,
  dashboardMonthOptions,
  percentChange,
  computeMonthValues,
  projectedMonthResult,
  receivedShareOfForecast,
  computeSchoolBase,
  monthName,
} from "./dashboardMonth";
import { calculateMonthlyBalance } from "./financialBalance";
import { todaySaoPaulo } from "./dateUtils";

// Escola fictícia; datas fixas (nada depende do dia real).
const row = (o: Partial<{ amount: number; final_amount: number | null; status: string; due_date: string; paid_date: string | null; payment_method: string | null }>) => ({
  amount: 100,
  final_amount: null,
  status: "pending",
  due_date: "2026-05-10",
  paid_date: null,
  payment_method: null,
  ...o,
});

describe("mês do seletor", () => {
  afterEach(() => vi.useRealTimers());

  it("anda meses atravessando o ano", () => {
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-03", -14)).toBe("2025-01");
  });

  it("fechado, em andamento ou futuro pela data de São Paulo", () => {
    expect(monthKind("2026-11", "2026-12-01")).toBe("closed");
    expect(monthKind("2026-12", "2026-12-01")).toBe("current");
    expect(monthKind("2027-01", "2026-12-31")).toBe("future");
  });

  it("às 22h de 30/11 em São Paulo (já 01/12 em UTC) o mês corrente ainda é novembro", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T01:00:00Z"));
    const today = todaySaoPaulo();
    expect(today).toBe("2026-11-30");
    expect(monthKind("2026-11", today)).toBe("current");
    expect(monthKind("2026-12", today)).toBe("future");
  });

  it("progresso 'dia X de N', inclusive em fevereiro bissexto", () => {
    expect(monthProgress("2026-12", "2026-12-01")).toMatchObject({ day: 1, days: 31 });
    expect(monthProgress("2028-02", "2028-02-29")).toMatchObject({ day: 29, days: 29, pct: 100 });
  });

  it("faixa: 'acabou de começar' nos primeiros dias e 'está em andamento' depois", () => {
    expect(inProgressNotice("2026-12", "2026-12-01")).toBe("Dezembro acabou de começar: dia 1 de 31. Os valores abaixo são parciais.");
    expect(inProgressNotice("2026-12", "2026-12-07")).toMatch(/^Dezembro acabou de começar: dia 7 de 31/);
    expect(inProgressNotice("2026-12", "2026-12-08")).toBe("Dezembro está em andamento: dia 8 de 31. Os valores abaixo são parciais.");
  });

  it("opções do seletor: até o mês corrente, mais recente primeiro, atravessando o ano", () => {
    const o = dashboardMonthOptions("2026-02", 4);
    expect(o.map((x) => x.value)).toEqual(["2026-02", "2026-01", "2025-12", "2025-11"]);
    expect(o[2].label).toBe("Dezembro de 2025");
    expect(monthName("2026-03")).toBe("março");
  });
});

describe("variação", () => {
  it("percentual sobre o módulo da base; sem base, null", () => {
    expect(percentChange(110, 100)).toBeCloseTo(10);
    expect(percentChange(-50, -100)).toBeCloseTo(50);
    expect(percentChange(10, 0)).toBeNull();
  });
});

describe("valores do mês", () => {
  const tuitions = [
    row({ status: "paid", final_amount: 95, paid_date: "2026-05-08" }), // paga no mês (valor final)
    row({ status: "paid", paid_date: "2026-04-28" }), // vence em maio, paga em abril: previsto de maio, caixa de abril
    row({ status: "overdue" }),
    row({ status: "cancelled" }), // fora de tudo
    row({ status: "paid", amount: 0, final_amount: 0, paid_date: "2026-05-10", payment_method: "bolsa" }), // bolsa: 0
    row({ status: "paid", due_date: "2026-04-10", paid_date: "2026-05-02" }), // de abril, paga em maio: caixa de maio
  ];
  const serviceCharges = [
    { amount: 40, status: "paid", due_date: "2026-05-05", paid_date: "2026-05-05" },
    { amount: 60, status: "pending", due_date: "2026-05-20", paid_date: null },
    { amount: 70, status: "cancelled", due_date: "2026-05-20", paid_date: null },
  ];
  const expenses = [
    { amount: 30, status: "paid", due_date: "2026-05-03", paid_date: "2026-05-03" },
    { amount: 20, status: "pending", due_date: "2026-05-25", paid_date: null },
    { amount: 500, status: "cancelled", due_date: "2026-05-25", paid_date: null },
  ];
  const input = { tuitions, serviceCharges, expenses, monthlySalaries: 50, year: 2026, month: 4 };

  it("abre recebido e previsto por mensalidades e serviços", () => {
    const v = computeMonthValues(input);
    expect(v.tuitionsReceived).toBe(195); // 95 + 0 (bolsa) + 100 (de abril)
    expect(v.servicesReceived).toBe(40);
    expect(v.totalReceived).toBe(235);
    expect(v.tuitionsForecast).toBe(295); // 95 + 100 + 100 (vencida) + 0 (bolsa); sem cancelada
    expect(v.servicesForecast).toBe(100); // pagas + pendentes, sem cancelada
    expect(v.totalForecast).toBe(395);
    expect(v.otherExpensesPaid).toBe(30);
    expect(v.expensesLaunched).toBe(50);
    expect(v.result).toBe(235 - 50 - 30);
  });

  it("fecha com o Saldo Realizado e o Previsto de financialBalance (sem fórmula paralela)", () => {
    const v = computeMonthValues(input);
    const b = calculateMonthlyBalance(input);
    expect(v.result).toBe(b.realized);
    expect(v.totalReceived).toBe(b.realizedRevenue);
    expect(v.totalForecast).toBe(b.forecastRevenue);
    expect(v.tuitionsReceived + v.servicesReceived).toBe(v.totalReceived);
  });

  it("resultado previsto usa a maior despesa entre a lançada no mês e a do mês anterior fechado", () => {
    const cur = computeMonthValues(input); // previsto 395, salário 50, lançadas 50
    const prevLow = { ...cur, otherExpensesPaid: 10 };
    const prevHigh = { ...cur, otherExpensesPaid: 200 };
    expect(projectedMonthResult(cur, prevLow)).toBe(395 - 50 - 50);
    expect(projectedMonthResult(cur, prevHigh)).toBe(395 - 50 - 200);
  });

  it("parcela do previsto; sem previsto, null", () => {
    expect(receivedShareOfForecast(computeMonthValues(input))).toBeCloseTo((235 / 395) * 100);
    expect(receivedShareOfForecast(computeMonthValues({ ...input, tuitions: [], serviceCharges: [] }))).toBeNull();
  });

  it("mês sem nenhuma linha: tudo zero, resultado = − salários", () => {
    const v = computeMonthValues({ ...input, tuitions: [], serviceCharges: [], expenses: [] });
    expect(v).toMatchObject({ totalReceived: 0, totalForecast: 0, expensesLaunched: 0, result: -50 });
  });
});

describe("base da escola", () => {
  const today = "2026-05-15";
  it("conta ativos, inativos, contratos em vigor hoje, sem contrato, bolsistas e capacidade", () => {
    const b = computeSchoolBase({
      students: [
        { id: "a", status: "active" },
        { id: "b", status: "active" },
        { id: "c", status: "active" },
        { id: "d", status: "inactive" },
      ],
      contracts: [
        { student_id: "a", status: "active", start_date: "2026-02-01", end_date: "2026-12-31", final_amount: 500 },
        { student_id: "b", status: "active", start_date: "2026-02-01", end_date: "2026-12-31", final_amount: 0 },
        { student_id: "c", status: "active", start_date: "2026-06-01", end_date: "2026-12-31", final_amount: 500 }, // ainda não começou
        { student_id: "d", status: "cancelled", start_date: "2026-02-01", end_date: "2026-12-31", final_amount: 500 },
      ],
      classes: [{ max_capacity: 20 }, { max_capacity: 25 }, { max_capacity: null }, { max_capacity: 0 }],
      teachers: 3,
      payroll: 9000,
      today,
    });
    expect(b).toEqual({
      activeStudents: 3,
      inactiveStudents: 1,
      scholarshipStudents: 1,
      activeContracts: 2,
      activeStudentsWithoutContract: 1,
      teachers: 3,
      payroll: 9000,
      classes: 4,
      totalCapacity: 45,
      classesWithoutCapacity: 2,
    });
  });
});
