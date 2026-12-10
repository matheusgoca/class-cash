import { describe, it, expect } from "vitest";
import {
  computeClassHealthMetrics,
  classHealthStatus,
  composeRevenueBar,
  classHealthAlerts,
  OCCUPANCY_CUTS,
  DEFAULT_RATE_CUTS,
  isContractInForce,
  type HealthClass,
  type HealthContract,
  type HealthEnrollment,
  type HealthStudent,
} from "./classHealth";

// Mês de referência: novembro/2026 (month 0-indexed)
const YEAR = 2026;
const NOV = 10;
const DEC = 11;

const contract = (over: Partial<HealthContract> & { student_id: string }): HealthContract => ({
  class_id: "A",
  status: "active",
  start_date: "2026-02-01",
  end_date: "2026-12-31",
  final_amount: 500,
  ...over,
});

function run(opts: {
  cls?: Partial<HealthClass>;
  students?: HealthStudent[];
  enrollments?: HealthEnrollment[];
  contracts?: HealthContract[];
  received?: Record<string, number>;
  defaultRate?: number | null;
  year?: number;
  month?: number;
}) {
  const cls: HealthClass = { id: "A", max_capacity: 10, monthly_fee: 600, ...opts.cls };
  const students = opts.students ?? [];
  const enrollments = opts.enrollments ?? students.map((s) => ({ student_id: s.id, class_id: "A" }));
  const res = computeClassHealthMetrics({
    classes: [cls],
    students,
    enrollments,
    contracts: opts.contracts ?? [],
    receivedByClass: opts.received ?? {},
    oldOverdueStudentsByClass: {},
    defaultRateByClass: { A: opts.defaultRate === undefined ? 0 : opts.defaultRate },
    year: opts.year ?? YEAR,
    month: opts.month ?? NOV,
  });
  return res.A;
}

const active = (id: string): HealthStudent => ({ id, status: "active" });
const inactive = (id: string): HealthStudent => ({ id, status: "inactive" });

function expectFinite(m: ReturnType<typeof run>) {
  for (const [k, v] of Object.entries(m)) {
    if (typeof v === "number") expect(Number.isFinite(v), `${k} = ${v}`).toBe(true);
  }
}

describe("isContractInForce (regra 2)", () => {
  it("vale quando ativo e o período cruza o mês", () => {
    expect(isContractInForce(contract({ student_id: "s" }), YEAR, NOV)).toBe(true);
  });
  it("início no último dia do mês entra; no dia seguinte, não", () => {
    expect(isContractInForce(contract({ student_id: "s", start_date: "2026-11-30" }), YEAR, NOV)).toBe(true);
    expect(isContractInForce(contract({ student_id: "s", start_date: "2026-12-01" }), YEAR, NOV)).toBe(false);
  });
  it("fim no primeiro dia do mês entra; no dia anterior, não", () => {
    expect(isContractInForce(contract({ student_id: "s", end_date: "2026-11-01" }), YEAR, NOV)).toBe(true);
    expect(isContractInForce(contract({ student_id: "s", end_date: "2026-10-31" }), YEAR, NOV)).toBe(false);
  });
  it("contrato não ativo não vale, mesmo com datas no mês", () => {
    expect(isContractInForce(contract({ student_id: "s", status: "cancelled" }), YEAR, NOV)).toBe(false);
  });
});

describe("computeClassHealthMetrics", () => {
  it("turma cheia: ocupação 100%, sem vagas ociosas, potencial 0", () => {
    const m = run({
      cls: { max_capacity: 2 },
      students: [active("s1"), active("s2")],
      contracts: [contract({ student_id: "s1", final_amount: 500 }), contract({ student_id: "s2", final_amount: 300 })],
    });
    expect(m.activeStudents).toBe(2);
    expect(m.capacity).toBe(2);
    expect(m.occupancyPct).toBe(100);
    expect(m.contractedRevenue).toBe(800);
    expect(m.averageTicket).toBe(400);
    expect(m.possibleRevenue).toBe(800);
    expect(m.idleSeats).toBe(0);
    expect(m.potentialRevenue).toBe(0);
    expect(m.potentialPct).toBe(0);
    expect(m.studentsWithoutContract).toBe(0);
  });

  it("turma vazia: ticket cai para a mensalidade base e todo o possível é potencial", () => {
    const m = run({ cls: { max_capacity: 10, monthly_fee: 600 } });
    expect(m.activeStudents).toBe(0);
    expect(m.occupancyPct).toBe(0);
    expect(m.contractedRevenue).toBe(0);
    expect(m.averageTicket).toBe(600);
    expect(m.possibleRevenue).toBe(6000);
    expect(m.potentialRevenue).toBe(6000);
    expect(m.potentialPct).toBe(100);
  });

  it("alunos sem contrato: contam na ocupação, não na receita, e aparecem no indicador", () => {
    const m = run({
      cls: { max_capacity: 10, monthly_fee: 500 },
      students: [active("s1"), active("s2")],
    });
    expect(m.activeStudents).toBe(2);
    expect(m.contractedRevenue).toBe(0);
    expect(m.studentsWithoutContract).toBe(2);
    expect(m.averageTicket).toBe(500);
    expect(m.possibleRevenue).toBe(5000);
    expect(m.idleSeats).toBe(8);
    expect(m.potentialRevenue).toBe(4000);
    expect(m.potentialPct).toBe(80);
  });

  it("sem capacidade definida (null ou 0): capacidade, ocupação, vagas e potencial ficam null; nada de 30 inventado", () => {
    for (const max_capacity of [null, 0]) {
      const m = run({ cls: { max_capacity, monthly_fee: 400 }, students: [active("s1")], contracts: [contract({ student_id: "s1", final_amount: 500 })] });
      expect(m.capacity).toBeNull();
      expect(m.occupancyPct).toBeNull();
      expect(m.idleSeats).toBeNull();
      expect(m.possibleRevenue).toBeNull();
      expect(m.potentialRevenue).toBeNull();
      expect(m.potentialPct).toBeNull();
      expect(m.activeStudents).toBe(1);
      expect(m.contractedRevenue).toBe(500);
    }
  });

  it("sem capacidade, o status vem só da inadimplência; sem os dois, 'nodata'", () => {
    expect(run({ cls: { max_capacity: null }, defaultRate: 40 }).status).toBe("critical");
    expect(run({ cls: { max_capacity: null }, defaultRate: 2 }).status).toBe("excellent");
    expect(run({ cls: { max_capacity: null }, defaultRate: null }).status).toBe("nodata");
  });

  it("sem histórico de cobrança (taxa null): o status vem só da ocupação", () => {
    const students = ["a", "b", "c", "d", "e"].map(active); // 5 de 10 = 50%
    const m = run({ students, defaultRate: null });
    expect(m.defaultRate).toBeNull();
    expect(m.status).toBe("warning");
    const full = run({ cls: { max_capacity: 5 }, students, defaultRate: null });
    expect(full.status).toBe("excellent");
  });

  it("sem contrato e sem mensalidade base: potencial 0, nunca NaN", () => {
    const m = run({ cls: { max_capacity: 10, monthly_fee: null }, students: [active("s1")] });
    expect(m.possibleRevenue).toBe(0);
    expect(m.potentialRevenue).toBe(0);
    expect(m.potentialPct).toBe(0);
    expectFinite(m);
  });

  it("bolsista (valor final 0) entra no ticket médio real e não é 'sem contrato'", () => {
    const m = run({
      cls: { max_capacity: 4, monthly_fee: 900 },
      students: [active("s1"), active("s2")],
      contracts: [contract({ student_id: "s1", final_amount: 600 }), contract({ student_id: "s2", final_amount: 0 })],
    });
    expect(m.contractedRevenue).toBe(600);
    expect(m.contractsInForce).toBe(2);
    expect(m.averageTicket).toBe(300);
    expect(m.possibleRevenue).toBe(1200);
    expect(m.idleSeats).toBe(2);
    expect(m.potentialRevenue).toBe(600);
    expect(m.potentialPct).toBe(50);
    expect(m.studentsWithoutContract).toBe(0);
  });

  it("turma só de bolsistas: ticket real 0, possível 0, percentual 0 sem dividir por zero", () => {
    const m = run({
      cls: { max_capacity: 4, monthly_fee: 900 },
      students: [active("s1")],
      contracts: [contract({ student_id: "s1", final_amount: 0 })],
    });
    expect(m.averageTicket).toBe(0);
    expect(m.possibleRevenue).toBe(0);
    expect(m.potentialPct).toBe(0);
    expectFinite(m);
  });

  it("contrato futuro não entra na receita contratada e o aluno fica sem contrato ativo", () => {
    const m = run({
      students: [active("s1"), active("s2")],
      contracts: [
        contract({ student_id: "s1", final_amount: 500 }),
        contract({ student_id: "s2", start_date: "2027-02-01", end_date: "2027-12-31", final_amount: 700 }),
      ],
    });
    expect(m.contractedRevenue).toBe(500);
    expect(m.contractsInForce).toBe(1);
    expect(m.studentsWithoutContract).toBe(1);
  });

  it("contrato encerrado ou cancelado não entra", () => {
    const m = run({
      students: [active("s1"), active("s2"), active("s3")],
      contracts: [
        contract({ student_id: "s1", final_amount: 500 }),
        contract({ student_id: "s2", start_date: "2025-02-01", end_date: "2026-10-31", final_amount: 700 }),
        contract({ student_id: "s3", status: "cancelled", final_amount: 800 }),
      ],
    });
    expect(m.contractedRevenue).toBe(500);
    expect(m.averageTicket).toBe(500);
    expect(m.studentsWithoutContract).toBe(2);
  });

  it("aluno inativo não conta na ocupação nem na receita, mesmo com contrato ativo", () => {
    const m = run({
      cls: { max_capacity: 4 },
      students: [active("s1"), inactive("s2")],
      contracts: [contract({ student_id: "s1", final_amount: 500 }), contract({ student_id: "s2", final_amount: 900 })],
    });
    expect(m.activeStudents).toBe(1);
    expect(m.occupancyPct).toBe(25);
    expect(m.contractedRevenue).toBe(500);
    expect(m.studentsWithoutContract).toBe(0);
  });

  it("contrato de outra turma não entra na receita desta", () => {
    const m = run({
      students: [active("s1")],
      contracts: [contract({ student_id: "s1", class_id: "B", final_amount: 500 })],
    });
    expect(m.contractedRevenue).toBe(0);
    expect(m.studentsWithoutContract).toBe(1);
  });

  it("matrícula de aluno de fora da lista de alunos da escola é ignorada", () => {
    const m = run({ students: [], enrollments: [{ student_id: "estranho", class_id: "A" }] });
    expect(m.activeStudents).toBe(0);
  });

  it("mudança de mês: o mesmo contrato vale em novembro e não em dezembro", () => {
    const data = {
      students: [active("s1")],
      contracts: [contract({ student_id: "s1", end_date: "2026-11-30", final_amount: 500 })],
      received: {},
    };
    const nov = run({ ...data, month: NOV });
    const dec = run({ ...data, month: DEC });
    expect(nov.contractedRevenue).toBe(500);
    expect(nov.studentsWithoutContract).toBe(0);
    expect(dec.contractedRevenue).toBe(0);
    expect(dec.studentsWithoutContract).toBe(1);
    expect(dec.averageTicket).toBe(600);
  });

  it("acima da capacidade: vagas ociosas nunca negativas", () => {
    const m = run({
      cls: { max_capacity: 2 },
      students: [active("s1"), active("s2"), active("s3")],
      contracts: ["s1", "s2", "s3"].map((id) => contract({ student_id: id, final_amount: 300 })),
    });
    expect(m.idleSeats).toBe(0);
    expect(m.potentialRevenue).toBe(0);
    expect(m.potentialPct).toBe(0);
    expect(m.occupancyPct).toBe(150);
  });

  it("repassa a recebida no mês e a inadimplência calculadas fora", () => {
    const m = run({ received: { A: 1234.5 }, defaultRate: 12.5 });
    expect(m.receivedRevenue).toBe(1234.5);
    expect(m.defaultRate).toBe(12.5);
  });

  it("status usa a ocupação corrigida (só alunos ativos)", () => {
    // 8 matriculados, 3 inativos: antes 80% (Excelente); agora 50% (Atenção)
    const students = [...["a", "b", "c", "d", "e"].map(active), ...["x", "y", "z"].map(inactive)];
    const m = run({ students });
    expect(m.occupancyPct).toBe(50);
    expect(m.status).toBe("warning");
  });
});

describe("classHealthStatus (limiares mantidos)", () => {
  it("aplica os limiares de ocupação e inadimplência", () => {
    expect(classHealthStatus(80, 4.9)).toBe("excellent");
    expect(classHealthStatus(80, 5)).toBe("good");
    expect(classHealthStatus(60, 14.9)).toBe("good");
    expect(classHealthStatus(59.9, 0)).toBe("warning");
    expect(classHealthStatus(40, 29.9)).toBe("warning");
    expect(classHealthStatus(40, 30)).toBe("critical");
    expect(classHealthStatus(39.9, 0)).toBe("critical");
  });
});

describe("composeRevenueBar (barra de composição sobre o potencial da turma)", () => {
  const sum = (b: ReturnType<typeof composeRevenueBar>) => b.received + b.toReceive + b.idle;

  it("caso comum: recebido + a receber + vagas = potencial", () => {
    const b = composeRevenueBar({ potential: 10000, contracted: 6000, received: 2500 });
    expect(b).toMatchObject({ potential: 10000, received: 2500, toReceive: 3500, idle: 4000 });
    expect(sum(b)).toBe(10000);
    expect(b.contractedPct).toBe(60);
    expect(b.receivedPct).toBe(25);
    expect(b.toReceivePct).toBe(35);
  });

  it("recebido maior que o contratado: limita ao contratado, a receber 0, ainda soma o potencial", () => {
    const b = composeRevenueBar({ potential: 10000, contracted: 6000, received: 7200 });
    expect(b).toMatchObject({ received: 6000, toReceive: 0, idle: 4000 });
    expect(sum(b)).toBe(10000);
    expect(b.receivedPct).toBe(60);
  });

  it("sem contrato: tudo é vaga (potencial pela mensalidade base), mesmo com recebido no mês", () => {
    const b = composeRevenueBar({ potential: 30000, contracted: 0, received: 450 });
    expect(b).toMatchObject({ received: 0, toReceive: 0, idle: 30000 });
    expect(sum(b)).toBe(30000);
    expect(b.receivedPct).toBe(0);
    expect(b.contractedPct).toBe(0);
  });

  it("acima da capacidade (contratado > potencial): contratado limitado ao potencial, vagas 0", () => {
    const b = composeRevenueBar({ potential: 1000, contracted: 1500, received: 200 });
    expect(b).toMatchObject({ received: 200, toReceive: 800, idle: 0 });
    expect(sum(b)).toBe(1000);
    expect(b.contractedPct).toBe(100);
  });

  it("potencial 0: tudo 0, percentuais 0, sem NaN", () => {
    const b = composeRevenueBar({ potential: 0, contracted: 0, received: 100 });
    expect(b).toMatchObject({ potential: 0, received: 0, toReceive: 0, idle: 0, contractedPct: 0, receivedPct: 0, toReceivePct: 0 });
  });

  it("entradas inválidas (NaN, negativo) viram 0", () => {
    const b = composeRevenueBar({ potential: 1000, contracted: Number.NaN, received: -50 });
    expect(b).toMatchObject({ received: 0, toReceive: 0, idle: 1000 });
  });

  it("com as métricas reais da turma: soma = possibleRevenue", () => {
    const m = run({
      cls: { max_capacity: 4, monthly_fee: 900 },
      students: [active("s1"), active("s2"), active("s3")],
      contracts: [contract({ student_id: "s1", final_amount: 600 }), contract({ student_id: "s2", final_amount: 300 })],
      received: { A: 2000 },
    });
    const b = composeRevenueBar({ potential: m.possibleRevenue, contracted: m.contractedRevenue, received: m.receivedRevenue });
    expect(sum(b)).toBeCloseTo(m.possibleRevenue);
    expect(b.received).toBe(900);
  });
});

describe("classHealthAlerts (etiquetas do card; cortes = os do status)", () => {
  const alerts = (occupancyPct: number, defaultRate: number, studentsWithoutContract = 0) =>
    classHealthAlerts({ occupancyPct, defaultRate, studentsWithoutContract });

  it("os cortes são os mesmos objetos que decidem o status", () => {
    expect(OCCUPANCY_CUTS).toEqual({ excellent: 80, good: 60, warning: 40 });
    expect(DEFAULT_RATE_CUTS).toEqual({ excellent: 5, good: 15, warning: 30 });
  });

  it("ocupação: ausente com 72%, presente (Atenção) com 54%", () => {
    expect(alerts(72, 0).lowOccupancy).toBeNull();
    expect(alerts(54, 0).lowOccupancy).toEqual({ level: "warning", pct: 54 });
  });

  it("ocupação: limites 60 / 59,9 / 40 / 39,9", () => {
    expect(alerts(60, 0).lowOccupancy).toBeNull();
    expect(alerts(59.9, 0).lowOccupancy?.level).toBe("warning");
    expect(alerts(40, 0).lowOccupancy?.level).toBe("warning");
    expect(alerts(39.9, 0).lowOccupancy?.level).toBe("critical");
    expect(alerts(0, 0).lowOccupancy?.level).toBe("critical");
  });

  it("inadimplência: ausente com 5% e 12%, presente (Atenção) com 24,7%", () => {
    expect(alerts(90, 5).delinquency).toBeNull();
    expect(alerts(90, 12).delinquency).toBeNull();
    expect(alerts(90, 24.7).delinquency).toEqual({ level: "warning", rate: 24.7 });
  });

  it("inadimplência: limites 14,9 / 15 / 29,9 / 30", () => {
    expect(alerts(90, 14.9).delinquency).toBeNull();
    expect(alerts(90, 15).delinquency?.level).toBe("warning");
    expect(alerts(90, 29.9).delinquency?.level).toBe("warning");
    expect(alerts(90, 30).delinquency?.level).toBe("critical");
    expect(alerts(90, 88.4).delinquency?.level).toBe("critical");
  });

  it("cada etiqueta tem o patamar que ela causa, independente da outra", () => {
    const a = alerts(30, 20);
    expect(a.lowOccupancy?.level).toBe("critical");
    expect(a.delinquency?.level).toBe("warning");
  });

  it("sem histórico de cobrança (taxa null): etiqueta neutra, sem etiqueta de inadimplência e sem 'Sem alertas'", () => {
    const a = classHealthAlerts({ occupancyPct: 85, defaultRate: null, studentsWithoutContract: 0 });
    expect(a.noBillingHistory).toBe(true);
    expect(a.delinquency).toBeNull();
    expect(a.none).toBe(false);
  });

  it("sem capacidade definida (ocupação null): nunca etiqueta de ocupação", () => {
    expect(classHealthAlerts({ occupancyPct: null, defaultRate: 0, studentsWithoutContract: 0 }).lowOccupancy).toBeNull();
  });

  it("Sem alertas: só quando nenhuma etiqueta se aplica (inclusive a de alunos sem contrato)", () => {
    expect(alerts(85, 2).none).toBe(true);
    expect(alerts(72, 12).none).toBe(true); // Bom: nenhum corte de etiqueta atingido
    expect(alerts(85, 2, 1).none).toBe(false);
    expect(alerts(85, 2, 1).studentsWithoutContract).toBe(1);
    expect(alerts(54, 0).none).toBe(false);
    expect(alerts(90, 24.7).none).toBe(false);
  });
});
