// Métricas do card "Saúde das Turmas" (Dashboard), para o mês M escolhido no seletor do topo.
// Definição de produto (30/11/2026):
//   1. Alunos = alunos ATIVOS matriculados na turma, sobre a capacidade (max_capacity || 30).
//   2. Receita contratada = soma do valor final mensal dos contratos EM VIGOR em M (ativos, início <= fim de M e
//      fim >= início de M) de alunos ativos, na turma do contrato.
//   3. Receita possível = capacidade × ticket médio real (contratada ÷ nº de contratos em vigor); sem contrato em vigor,
//      a mensalidade base da turma (classes.monthly_fee); sem nenhum dos dois, 0.
//   4. Receita potencial = max(0, capacidade − alunos ativos) × ticket médio, também como % da possível.
//   5. Recebida no mês vem de classRevenue.ts (mesmo critério do Saldo Realizado e do Relatórios).
//   6. Inadimplência = vencidas ÷ (pagas + vencidas) nos últimos 12 meses (regra antiga, sem mudança).
//   7. Alunos sem contrato = alunos ativos da turma sem contrato em vigor em M nesta turma.
//   8. Status com os limiares de sempre, sobre ocupação e inadimplência acima.
import { getTuitionValue, isTuitionOverdue } from "./calculations";
import { monthBounds } from "./classRevenue";

export const DEFAULT_CLASS_CAPACITY = 30;

export type ClassHealthStatus = "excellent" | "good" | "warning" | "critical";

export interface HealthClass {
  id: string;
  max_capacity: number | null;
  monthly_fee: number | string | null;
}
export interface HealthStudent {
  id: string;
  status: string | null;
}
export interface HealthEnrollment {
  student_id: string;
  class_id: string | null;
}
export interface HealthContract {
  student_id: string;
  class_id: string | null;
  status: string;
  start_date: string;
  end_date: string;
  final_amount: number | string | null;
}
export interface DelinquencyTuition {
  class_id: string | null;
  status: string;
  due_date: string;
  amount: number | string;
  final_amount?: number | string | null;
}

export interface ClassHealthMetrics {
  activeStudents: number;
  capacity: number;
  /** Sem teto: pode passar de 100 quando a turma está acima da capacidade (o status usa este valor). */
  occupancyPct: number;
  contractsInForce: number;
  contractedRevenue: number;
  averageTicket: number;
  possibleRevenue: number;
  idleSeats: number;
  potentialRevenue: number;
  potentialPct: number;
  receivedRevenue: number;
  studentsWithoutContract: number;
  defaultRate: number;
  status: ClassHealthStatus;
}

const num = (v: number | string | null | undefined): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

export function isContractInForce(
  c: Pick<HealthContract, "status" | "start_date" | "end_date">,
  year: number,
  month: number,
): boolean {
  const { start, end } = monthBounds(year, month);
  return c.status === "active" && c.start_date <= end && c.end_date >= start;
}

// Cortes do status: ÚNICA fonte para o selo e para as etiquetas do card. Ocupação: nível pelo primeiro corte que ela
// alcança (>=); inadimplência: pelo primeiro corte que ela fica abaixo (<). O status é o PIOR dos dois níveis.
export const OCCUPANCY_CUTS = { excellent: 80, good: 60, warning: 40 } as const;
export const DEFAULT_RATE_CUTS = { excellent: 5, good: 15, warning: 30 } as const;

const STATUS_RANK: Record<ClassHealthStatus, number> = { excellent: 0, good: 1, warning: 2, critical: 3 };

export function occupancyLevel(occupancyPct: number): ClassHealthStatus {
  if (occupancyPct >= OCCUPANCY_CUTS.excellent) return "excellent";
  if (occupancyPct >= OCCUPANCY_CUTS.good) return "good";
  if (occupancyPct >= OCCUPANCY_CUTS.warning) return "warning";
  return "critical";
}

export function defaultRateLevel(defaultRate: number): ClassHealthStatus {
  if (defaultRate < DEFAULT_RATE_CUTS.excellent) return "excellent";
  if (defaultRate < DEFAULT_RATE_CUTS.good) return "good";
  if (defaultRate < DEFAULT_RATE_CUTS.warning) return "warning";
  return "critical";
}

export function classHealthStatus(occupancyPct: number, defaultRate: number): ClassHealthStatus {
  const occ = occupancyLevel(occupancyPct);
  const dr = defaultRateLevel(defaultRate);
  return STATUS_RANK[occ] >= STATUS_RANK[dr] ? occ : dr;
}

export type AlertLevel = "warning" | "critical";
const asAlert = (level: ClassHealthStatus): AlertLevel | null =>
  level === "warning" || level === "critical" ? level : null;

export interface ClassHealthAlerts {
  /** Inadimplência no patamar Atenção ou Crítico (>= DEFAULT_RATE_CUTS.good); level = o patamar que ela causa. */
  delinquency: { level: AlertLevel; rate: number } | null;
  /** Ocupação no patamar Atenção ou Crítico (< OCCUPANCY_CUTS.good); level = o patamar que ela causa. */
  lowOccupancy: { level: AlertLevel; pct: number } | null;
  studentsWithoutContract: number;
  /** Nenhuma etiqueta se aplica (nem a neutra de alunos sem contrato): o card mostra "Sem alertas". */
  none: boolean;
}

export function classHealthAlerts(
  m: Pick<ClassHealthMetrics, "occupancyPct" | "defaultRate" | "studentsWithoutContract">,
): ClassHealthAlerts {
  const drLevel = asAlert(defaultRateLevel(m.defaultRate));
  const occLevel = asAlert(occupancyLevel(m.occupancyPct));
  const delinquency = drLevel ? { level: drLevel, rate: m.defaultRate } : null;
  const lowOccupancy = occLevel ? { level: occLevel, pct: m.occupancyPct } : null;
  const studentsWithoutContract = Math.max(0, m.studentsWithoutContract || 0);
  return { delinquency, lowOccupancy, studentsWithoutContract, none: !delinquency && !lowOccupancy && studentsWithoutContract === 0 };
}

export interface RevenueBar {
  /** 100% da barra: capacidade × ticket médio (ou mensalidade base sem contrato) = possibleRevenue. */
  potential: number;
  /** (a) recebido no mês, limitado ao contratado. */
  received: number;
  /** (b) a receber = contratado − recebido, nunca negativo. */
  toReceive: number;
  /** (c) vagas ociosas = potencial − contratado (fundo cinza da barra). */
  idle: number;
  /** (a) sobre o potencial: o segmento escuro e o "X% do potencial da turma" do card. */
  receivedPct: number;
  toReceivePct: number;
  /** (a)+(b) sobre o potencial. */
  contractedPct: number;
}

/**
 * Barra de composição do card: os três segmentos SEMPRE somam o potencial. O contratado é limitado ao potencial
 * (turma acima da capacidade) e o recebido ao contratado (recebido no mês pode incluir serviços e atrasados).
 */
export function composeRevenueBar({
  potential,
  contracted,
  received,
}: {
  potential: number;
  contracted: number;
  received: number;
}): RevenueBar {
  const pos = (v: number) => (Number.isFinite(v) && v > 0 ? v : 0);
  const p = pos(potential);
  const c = Math.min(pos(contracted), p);
  const a = Math.min(pos(received), c);
  const b = c - a;
  const idle = p - c;
  const pct = (v: number) => (p > 0 ? (v / p) * 100 : 0);
  return {
    potential: p,
    received: a,
    toReceive: b,
    idle,
    receivedPct: pct(a),
    toReceivePct: pct(b),
    contractedPct: pct(c),
  };
}

/**
 * Inadimplência por turma (regra mantida): vencidas ÷ (pagas + vencidas), sobre as mensalidades recebidas (o chamador
 * limita a janela a 12 meses pelo due_date). Pendente ainda no prazo não entra.
 */
export function computeClassDefaultRates(tuitions: DelinquencyTuition[]): Record<string, number> {
  const paid: Record<string, number> = {};
  const overdue: Record<string, number> = {};
  for (const t of tuitions) {
    const cid = t.class_id;
    if (!cid) continue;
    const value = getTuitionValue(t);
    if (t.status === "paid") paid[cid] = (paid[cid] || 0) + value;
    else if (isTuitionOverdue(t.due_date, t.status)) overdue[cid] = (overdue[cid] || 0) + value;
  }
  const out: Record<string, number> = {};
  for (const cid of new Set([...Object.keys(paid), ...Object.keys(overdue)])) {
    const base = (paid[cid] || 0) + (overdue[cid] || 0);
    out[cid] = base > 0 ? ((overdue[cid] || 0) / base) * 100 : 0;
  }
  return out;
}

export function computeClassHealthMetrics({
  classes,
  students,
  enrollments,
  contracts,
  receivedByClass,
  defaultRateByClass,
  year,
  month,
}: {
  classes: HealthClass[];
  students: HealthStudent[];
  enrollments: HealthEnrollment[];
  contracts: HealthContract[];
  receivedByClass: Record<string, number>;
  defaultRateByClass: Record<string, number>;
  year: number;
  month: number;
}): Record<string, ClassHealthMetrics> {
  // Só alunos da lista recebida (da escola) contam; enrollments não tem school_id.
  const activeIds = new Set(students.filter((s) => s.status === "active").map((s) => s.id));

  const activeByClass: Record<string, string[]> = {};
  for (const e of enrollments) {
    if (!e.class_id || !activeIds.has(e.student_id)) continue;
    (activeByClass[e.class_id] ||= []).push(e.student_id);
  }

  const contracted: Record<string, number> = {};
  const contractCount: Record<string, number> = {};
  const studentsWithContract: Record<string, Set<string>> = {};
  for (const c of contracts) {
    if (!c.class_id || !activeIds.has(c.student_id) || !isContractInForce(c, year, month)) continue;
    contracted[c.class_id] = (contracted[c.class_id] || 0) + num(c.final_amount);
    contractCount[c.class_id] = (contractCount[c.class_id] || 0) + 1;
    (studentsWithContract[c.class_id] ||= new Set()).add(c.student_id);
  }

  const out: Record<string, ClassHealthMetrics> = {};
  for (const cls of classes) {
    const capacity = cls.max_capacity || DEFAULT_CLASS_CAPACITY;
    const enrolled = activeByClass[cls.id] || [];
    const activeStudents = enrolled.length;
    const occupancyPct = (activeStudents / capacity) * 100;

    const contractsInForce = contractCount[cls.id] || 0;
    const contractedRevenue = contracted[cls.id] || 0;
    const averageTicket = contractsInForce > 0 ? contractedRevenue / contractsInForce : num(cls.monthly_fee);
    const possibleRevenue = capacity * averageTicket;
    const idleSeats = Math.max(0, capacity - activeStudents);
    const potentialRevenue = idleSeats * averageTicket;
    const potentialPct = possibleRevenue > 0 ? (potentialRevenue / possibleRevenue) * 100 : 0;

    const withContract = studentsWithContract[cls.id];
    const studentsWithoutContract = enrolled.filter((id) => !withContract?.has(id)).length;

    const defaultRate = defaultRateByClass[cls.id] || 0;

    out[cls.id] = {
      activeStudents,
      capacity,
      occupancyPct,
      contractsInForce,
      contractedRevenue,
      averageTicket,
      possibleRevenue,
      idleSeats,
      potentialRevenue,
      potentialPct,
      receivedRevenue: receivedByClass[cls.id] || 0,
      studentsWithoutContract,
      defaultRate,
      status: classHealthStatus(occupancyPct, defaultRate),
    };
  }
  return out;
}
