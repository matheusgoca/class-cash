// Tela Turmas no padrão (PR 9c): cartões, chips, linhas e filtros. Puro (sem rede).
//
// Definições (todas reaproveitam as que já existem, sem regra nova de saúde nem de inadimplência):
// - Saúde = a do Dashboard: computeClassHealthMetrics (classHealth.ts), status = pior entre ocupação (80/60/40) e inadimplência
//   (5/15/30, 3 últimos meses fechados, delinquency.ts), para o MÊS CORRENTE de São Paulo. Os chips são os status do Dashboard.
// - Alunos = alunos ATIVOS matriculados. Capacidade vazia ou 0 = "Sem capacidade" (classCapacity): fora da ocupação média.
// - Ocupação média = alunos ativos ÷ capacidade, somando só as turmas COM capacidade (não é a média das porcentagens).
// - "Sem capacidade definida" é um filtro à parte (?capacidade=sem), fora da soma dos chips: Todas = soma dos status.
import {
  computeClassHealthMetrics,
  type ClassHealthStatus,
  type HealthEnrollment,
  type HealthStudent,
} from "./classHealth";
import { HEALTH_ORDER, isHealthStatus } from "./classHealthView";
import { filterByStatus, sortWorstFirst, type StatusFilter } from "./classHealthOrder";

export const FILTER_KEYS = ["situacao", "capacidade", "search"] as const;
export const NO_CAPACITY_FILTER = "sem";

export interface RawClass {
  id: string;
  name: string | null;
  color?: string | null;
  max_capacity: number | null;
  monthly_fee?: number | string | null;
  class_teachers?: { teacher_id: string | null; teachers?: { id: string; full_name: string | null } | null }[] | null;
}

export interface ClassRow {
  id: string;
  name: string;
  color: string;
  teachers: { id: string; name: string }[];
  activeStudents: number;
  /** null = capacidade não definida (vazia ou 0). */
  capacity: number | null;
  occupancyPct: number | null;
  /** Mais alunos ativos do que vagas (só com capacidade). */
  overCapacity: boolean;
  /** null = sem histórico de cobrança na janela. */
  defaultRate: number | null;
  /** Alunos com atraso antigo hoje (selo e teto Atenção). */
  oldOverdueStudents: number;
  status: ClassHealthStatus;
}

const FALLBACK_COLOR = "#9AA5A0";

/** `month` é 0-indexado, como em computeClassHealthMetrics. */
export function buildClassRows({ classes, students, enrollments, defaultRateByClass, oldOverdueStudentsByClass, year, month }: {
  classes: RawClass[];
  students: HealthStudent[];
  enrollments: HealthEnrollment[];
  defaultRateByClass: Record<string, number | null>;
  oldOverdueStudentsByClass: Record<string, number>;
  year: number;
  month: number;
}): ClassRow[] {
  // Contratos e recebido não entram no status: só ocupação e inadimplência (a mesma função do Dashboard).
  const metrics = computeClassHealthMetrics({
    classes: classes.map((c) => ({ id: c.id, max_capacity: c.max_capacity, monthly_fee: c.monthly_fee ?? null })),
    students,
    enrollments,
    contracts: [],
    receivedByClass: {},
    defaultRateByClass,
    oldOverdueStudentsByClass,
    year,
    month,
  });
  return classes.map((c) => {
    const m = metrics[c.id];
    const seen = new Set<string>();
    const teachers: ClassRow["teachers"] = [];
    for (const ct of c.class_teachers ?? []) {
      const t = ct.teachers;
      if (!t || seen.has(t.id)) continue;
      seen.add(t.id);
      teachers.push({ id: t.id, name: t.full_name ?? "Professor sem nome" });
    }
    teachers.sort((a, b) => a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" }));
    return {
      id: c.id,
      name: c.name ?? "",
      color: c.color || FALLBACK_COLOR,
      teachers,
      activeStudents: m.activeStudents,
      capacity: m.capacity,
      occupancyPct: m.occupancyPct,
      overCapacity: m.occupancyPct !== null && m.occupancyPct > 100,
      defaultRate: m.defaultRate,
      oldOverdueStudents: m.oldOverdueStudents,
      status: m.status,
    };
  });
}

export interface ClassCards {
  total: number;
  /** null = nenhuma turma com capacidade. */
  averageOccupancy: number | null;
  withCapacity: number;
  critical: number;
  noCapacity: number;
}

export function classCards(rows: ClassRow[]): ClassCards {
  const withCap = rows.filter((r) => r.capacity !== null);
  const seats = withCap.reduce((s, r) => s + (r.capacity as number), 0);
  const students = withCap.reduce((s, r) => s + r.activeStudents, 0);
  return {
    total: rows.length,
    averageOccupancy: seats > 0 ? (students / seats) * 100 : null,
    withCapacity: withCap.length,
    critical: rows.filter((r) => r.status === "critical").length,
    noCapacity: rows.length - withCap.length,
  };
}

export interface ClassChipCount {
  value: StatusFilter;
  count: number;
}

/** Todas + os status do Dashboard (mesma ordem); Excelente e Sem dados só aparecem quando há turma. Todas = soma dos status. */
export function classChips(rows: ClassRow[]): ClassChipCount[] {
  const chips: ClassChipCount[] = [{ value: "all", count: rows.length }];
  for (const status of HEALTH_ORDER) {
    const count = rows.filter((r) => r.status === status).length;
    if (count > 0 || (status !== "nodata" && status !== "excellent")) chips.push({ value: status, count });
  }
  return chips;
}

export const parseStatusFilter = (v: string | undefined): StatusFilter => (isHealthStatus(v) ? v : "all");

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function listRows(rows: ClassRow[], { status, noCapacity, search }: { status: StatusFilter; noCapacity: boolean; search: string }): ClassRow[] {
  const q = fold(search.trim());
  return filterByStatus(rows, status).filter(
    (r) => (!noCapacity || r.capacity === null) && (!q || fold(r.name).includes(q) || r.teachers.some((t) => fold(t.name).includes(q))),
  );
}

/** Ordem padrão: a do Dashboard (da mais crítica para a melhor). */
export const defaultOrder = (rows: ClassRow[]) => sortWorstFirst(rows);

export const SORT_VALUES = {
  turma: (r: ClassRow) => r.name,
  professores: (r: ClassRow) => r.teachers.map((t) => t.name).join(", "),
  alunos: (r: ClassRow) => r.occupancyPct,
  inadimplencia: (r: ClassRow) => r.defaultRate,
  saude: (r: ClassRow) => HEALTH_ORDER.indexOf(r.status),
};
