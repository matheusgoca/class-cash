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
//   6. Inadimplência = delinquency.ts (definição única), 3 últimos meses fechados até M (delinquencyPeriod); sem base = null.
//   7. Alunos sem contrato = alunos ativos da turma sem contrato em vigor em M nesta turma.
//   8. Status com os limiares de sempre; o que for null (ocupação ou inadimplência) não pesa; os dois null = "nodata".
//   9. Atraso antigo: aluno com mensalidade vencida há mais de OLD_OVERDUE_DAYS dias (situação de HOJE, em qualquer mês do
//      seletor) limita a turma a Atenção; Crítico continua Crítico e "Sem dados" vira Atenção (applyOldOverdue).
import { monthBounds } from "./classRevenue";
import { isScholarshipTuition } from "./scholarship";
import { overdueByStudent, type ListTuition } from "./tuitionList";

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
  /** Alunos com atraso antigo hoje: a razão do teto; 0 = sem teto. */
  oldOverdueStudents: number;
  status: ClassHealthStatus;
}

const num = (v: number | string | null | undefined): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/** Capacidade definida da turma; null = "capacidade não definida" (sem padrão inventado). */
export const classCapacity = (max: number | null | undefined): number | null => (max && max > 0 ? max : null);

/** Alunos ATIVOS por turma. Só contam alunos da lista recebida (da escola); enrollments não tem school_id. */
export function countActiveStudentsByClass(students: HealthStudent[], enrollments: HealthEnrollment[]): Record<string, string[]> {
  const activeIds = new Set(students.filter((s) => s.status === "active").map((s) => s.id));
  const byClass: Record<string, string[]> = {};
  for (const e of enrollments) {
    if (!e.class_id || !activeIds.has(e.student_id)) continue;
    (byClass[e.class_id] ||= []).push(e.student_id);
  }
  return byClass;
}

export function isContractInForce(
  c: Pick<HealthContract, "status" | "start_date" | "end_date">,
  year: number,
  month: number,
): boolean {
  const { start, end } = monthBounds(year, month);
  return c.status === "active" && c.start_date <= end && c.end_date >= start;
}

// Cortes do status: ÚNICA fonte para o selo e para as etiquetas do card (PR #75). Ocupação: nível pelo primeiro corte
// que ela alcança (>=); inadimplência: pelo primeiro corte que ela fica abaixo (<). O status é o PIOR dos dois níveis;
// o que for null (sem capacidade definida, sem histórico de cobrança) não pesa; os dois null = "nodata".
export const OCCUPANCY_CUTS = { excellent: 80, good: 60, warning: 40 } as const;
export const DEFAULT_RATE_CUTS = { excellent: 5, good: 15, warning: 30 } as const;

type Level = Exclude<ClassHealthStatus, "nodata">;
const STATUS_RANK: Record<Level, number> = { excellent: 0, good: 1, warning: 2, critical: 3 };

export function occupancyLevel(occupancyPct: number): Level {
  if (occupancyPct >= OCCUPANCY_CUTS.excellent) return "excellent";
  if (occupancyPct >= OCCUPANCY_CUTS.good) return "good";
  if (occupancyPct >= OCCUPANCY_CUTS.warning) return "warning";
  return "critical";
}

export function defaultRateLevel(defaultRate: number): Level {
  if (defaultRate < DEFAULT_RATE_CUTS.excellent) return "excellent";
  if (defaultRate < DEFAULT_RATE_CUTS.good) return "good";
  if (defaultRate < DEFAULT_RATE_CUTS.warning) return "warning";
  return "critical";
}

export function classHealthStatus(occupancyPct: number | null, defaultRate: number | null): ClassHealthStatus {
  if (occupancyPct === null && defaultRate === null) return "nodata";
  const occ: Level = occupancyPct === null ? "excellent" : occupancyLevel(occupancyPct);
  const dr: Level = defaultRate === null ? "excellent" : defaultRateLevel(defaultRate);
  return STATUS_RANK[occ] >= STATUS_RANK[dr] ? occ : dr;
}

/** Atraso "antigo": a partir de OLD_OVERDUE_DAYS + 1 dias. */
export const OLD_OVERDUE_DAYS = 90;

/**
 * Alunos com atraso antigo por turma. Base = overdueByStudent (a aba "Em atraso" e o "Maior atraso"): o aluno conta uma vez,
 * na turma da parcela atrasada mais recente, com a idade da mais antiga. Paga, cancelada e bolsa 100% ficam fora.
 */
export function oldOverdueByClass(openRows: ListTuition[], today: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of overdueByStudent(openRows.filter((t) => !isScholarshipTuition(t)), today)) {
    if (s.classId && s.oldestDays > OLD_OVERDUE_DAYS) out[s.classId] = (out[s.classId] ?? 0) + 1;
  }
  return out;
}

export interface CappedHealth {
  status: ClassHealthStatus;
  oldOverdueStudents: number;
}

/** Teto do atraso antigo: um aluno basta. Devolve o estado e a razão; é a saída que todas as telas usam. */
export function applyOldOverdue(status: ClassHealthStatus, oldOverdueStudents: number): CappedHealth {
  const capped = oldOverdueStudents > 0 && status !== "critical" ? "warning" : status;
  return { status: capped, oldOverdueStudents };
}

export type AlertLevel = "warning" | "critical";
const asAlert = (level: Level): AlertLevel | null => (level === "warning" || level === "critical" ? level : null);

export interface ClassHealthAlerts {
  /** Inadimplência no patamar Atenção ou Crítico (>= DEFAULT_RATE_CUTS.good); level = o patamar que ela causa. */
  delinquency: { level: AlertLevel; rate: number } | null;
  /** Ocupação no patamar Atenção ou Crítico (< OCCUPANCY_CUTS.good); level = o patamar que ela causa. */
  lowOccupancy: { level: AlertLevel; pct: number } | null;
  /** Sem nada vencido na janela de inadimplência: etiqueta neutra "Sem histórico de cobrança" (fase 2b). */
  noBillingHistory: boolean;
  studentsWithoutContract: number;
  /** Nenhuma etiqueta se aplica (nem as neutras): o card mostra "Sem alertas". */
  none: boolean;
}

export function classHealthAlerts(
  m: Pick<ClassHealthMetrics, "occupancyPct" | "defaultRate" | "studentsWithoutContract">,
): ClassHealthAlerts {
  const drLevel = m.defaultRate === null ? null : asAlert(defaultRateLevel(m.defaultRate));
  const occLevel = m.occupancyPct === null ? null : asAlert(occupancyLevel(m.occupancyPct));
  const delinquency = drLevel && m.defaultRate !== null ? { level: drLevel, rate: m.defaultRate } : null;
  const lowOccupancy = occLevel && m.occupancyPct !== null ? { level: occLevel, pct: m.occupancyPct } : null;
  const noBillingHistory = m.defaultRate === null;
  const studentsWithoutContract = Math.max(0, m.studentsWithoutContract || 0);
  return {
    delinquency,
    lowOccupancy,
    noBillingHistory,
    studentsWithoutContract,
    none: !delinquency && !lowOccupancy && !noBillingHistory && studentsWithoutContract === 0,
  };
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
  oldOverdueStudentsByClass,
  year,
  month,
}: {
  classes: HealthClass[];
  students: HealthStudent[];
  enrollments: HealthEnrollment[];
  contracts: HealthContract[];
  receivedByClass: Record<string, number>;
  defaultRateByClass: Record<string, number | null>;
  /** Obrigatório: nenhuma tela calcula saúde sem o teto (oldOverdueByClass). */
  oldOverdueStudentsByClass: Record<string, number>;
  year: number;
  month: number;
}): Record<string, ClassHealthMetrics> {
  const activeIds = new Set(students.filter((s) => s.status === "active").map((s) => s.id));
  const activeByClass = countActiveStudentsByClass(students, enrollments);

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
    const capacity = classCapacity(cls.max_capacity);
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
      ...applyOldOverdue(classHealthStatus(occupancyPct, defaultRate), oldOverdueStudentsByClass[cls.id] ?? 0),
    };
  }
  return out;
}
