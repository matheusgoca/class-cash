// Métricas do card "Saúde das Turmas" (Dashboard), para o mês M escolhido no seletor do topo.
// Definição de produto (30/11/2026; fase 2b unificou inadimplência, capacidade e "sem histórico"):
//   1. Alunos = alunos ATIVOS matriculados na turma, sobre a capacidade (max_capacity). Sem capacidade definida:
//      null ("capacidade não definida"), sem ocupação, sem vagas ociosas e sem alerta de ocupação.
//   2. Receita contratada = soma do valor final mensal dos contratos EM VIGOR em M (ativos, início <= fim de M e
//      fim >= início de M) de alunos ativos, na turma do contrato.
//   3. Receita possível = capacidade × ticket médio real (contratada ÷ nº de contratos em vigor); sem contrato em vigor,
//      a mensalidade base da turma (classes.monthly_fee); sem nenhum dos dois, 0. Sem capacidade: null.
//   4. Receita potencial = max(0, capacidade − alunos ativos) × ticket médio, também como % da possível.
//   5. Recebida no mês vem de classRevenue.ts (mesmo critério do Saldo Realizado e do Relatórios).
//   6. Inadimplência = delinquency.ts (definição única), 3 meses móveis terminando em M; sem base = null.
//   7. Alunos sem contrato = alunos ativos da turma sem contrato em vigor em M nesta turma.
//   8. Status com os limiares de sempre; o que for null (ocupação ou inadimplência) não pesa; os dois null = "nodata".
import { monthBounds } from "./classRevenue";

export type ClassHealthStatus = "excellent" | "good" | "warning" | "critical" | "nodata";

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
export interface ClassHealthMetrics {
  activeStudents: number;
  /** null = capacidade não definida na turma. */
  capacity: number | null;
  /** Sem teto: pode passar de 100 quando a turma está acima da capacidade (o status usa este valor). null sem capacidade. */
  occupancyPct: number | null;
  contractsInForce: number;
  contractedRevenue: number;
  averageTicket: number;
  possibleRevenue: number | null;
  idleSeats: number | null;
  potentialRevenue: number | null;
  potentialPct: number | null;
  receivedRevenue: number;
  studentsWithoutContract: number;
  /** % de inadimplência (delinquency.ts); null = sem histórico de cobrança na janela. */
  defaultRate: number | null;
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

export function classHealthStatus(occupancyPct: number | null, defaultRate: number | null): ClassHealthStatus {
  if (occupancyPct === null && defaultRate === null) return "nodata";
  const occ = occupancyPct === null ? 0 : occupancyRank(occupancyPct);
  const dr = defaultRate === null ? 0 : defaultRateRank(defaultRate);
  return STATUS_BY_RANK[Math.max(occ, dr)];
}

/**
 * A ocupação é (um) fator do status? Sim quando o status não é Excelente e o nível da ocupação é o que define o status
 * (pior ou igual ao da inadimplência). Sem capacidade definida, nunca. Alimenta a etiqueta "Ocupação baixa · N%".
 */
export function isOccupancyStatusFactor(occupancyPct: number | null, defaultRate: number | null): boolean {
  if (occupancyPct === null) return false;
  const occ = occupancyRank(occupancyPct);
  return occ > 0 && occ >= (defaultRate === null ? 0 : defaultRateRank(defaultRate));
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
  defaultRateByClass: Record<string, number | null>;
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
    const capacity = cls.max_capacity && cls.max_capacity > 0 ? cls.max_capacity : null;
    const enrolled = activeByClass[cls.id] || [];
    const activeStudents = enrolled.length;
    const occupancyPct = capacity === null ? null : (activeStudents / capacity) * 100;

    const contractsInForce = contractCount[cls.id] || 0;
    const contractedRevenue = contracted[cls.id] || 0;
    const averageTicket = contractsInForce > 0 ? contractedRevenue / contractsInForce : num(cls.monthly_fee);
    const possibleRevenue = capacity === null ? null : capacity * averageTicket;
    const idleSeats = capacity === null ? null : Math.max(0, capacity - activeStudents);
    const potentialRevenue = idleSeats === null ? null : idleSeats * averageTicket;
    const potentialPct =
      possibleRevenue === null || potentialRevenue === null ? null : possibleRevenue > 0 ? (potentialRevenue / possibleRevenue) * 100 : 0;

    const withContract = studentsWithContract[cls.id];
    const studentsWithoutContract = enrolled.filter((id) => !withContract?.has(id)).length;

    const defaultRate = defaultRateByClass[cls.id] ?? null;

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
