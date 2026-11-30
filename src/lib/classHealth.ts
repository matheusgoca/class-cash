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

// Limiares do status (os mesmos desde o código antigo): ocupação >= 80/60/40 e inadimplência < 5/15/30.
// O status é o PIOR dos dois níveis; ranks: 0 = Excelente ... 3 = Crítico.
const STATUS_BY_RANK: ClassHealthStatus[] = ["excellent", "good", "warning", "critical"];

function occupancyRank(occupancyPct: number): number {
  if (occupancyPct >= 80) return 0;
  if (occupancyPct >= 60) return 1;
  if (occupancyPct >= 40) return 2;
  return 3;
}

function defaultRateRank(defaultRate: number): number {
  if (defaultRate < 5) return 0;
  if (defaultRate < 15) return 1;
  if (defaultRate < 30) return 2;
  return 3;
}

export function classHealthStatus(occupancyPct: number, defaultRate: number): ClassHealthStatus {
  return STATUS_BY_RANK[Math.max(occupancyRank(occupancyPct), defaultRateRank(defaultRate))];
}

/**
 * A ocupação é (um) fator do status? Sim quando o status não é Excelente e o nível da ocupação é o que define o status
 * (pior ou igual ao da inadimplência). Alimenta a etiqueta "Ocupação baixa · N%" do card.
 */
export function isOccupancyStatusFactor(occupancyPct: number, defaultRate: number): boolean {
  const occ = occupancyRank(occupancyPct);
  return occ > 0 && occ >= defaultRateRank(defaultRate);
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
