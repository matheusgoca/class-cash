// Tela Alunos no padrão (PR 9a): situação financeira, cartões, chips e ordem. Puro (sem rede). "Hoje" = 'YYYY-MM-DD'
// de São Paulo (todaySaoPaulo()); datas comparadas como texto.
//
// Definições (todas reaproveitam as funções únicas):
// - Ativo = students.status 'active' (o mesmo "Alunos ativos" do Dashboard, computeSchoolBase).
// - Contrato vigente = isContractInForceToday; sem vigente, o motivo vem de contractKind (agendado, encerrado, suspenso).
// - Mensalidade = finalAmount() do contrato vigente (a função de Contratos); bolsa 100% = valor final 0, fica fora da média.
// - Em atraso = mensalidades em overdueByStudent (a mesma conta da aba Em atraso de Mensalidades), só de alunos ativos.
//   Serviços em atraso não entram.
import { daysBetween, finalAmount } from "./contractList";
import { isContractInForceToday, isContractScheduled } from "./contractVigency";
import { overdueByStudent, type ListTuition } from "./tuitionList";

export const FILTER_KEYS = ["situacao", "search", "turma"] as const;
export const NO_CLASS = "sem-turma";

export interface RawStudent {
  id: string;
  full_name: string | null;
  email?: string | null;
  phone?: string | null;
  status: string | null;
}

export interface RawContract {
  id: string;
  student_id: string;
  status: string;
  start_date: string;
  end_date: string;
  final_amount: number | string | null;
  monthly_amount: number | string;
  discount: number | string | null;
}

/** Sem contrato vigente: por quê (o mais útil primeiro: agendado, depois suspenso, encerrado, nenhum). */
export type NoContractReason = "agendado" | "suspenso" | "encerrado" | "sem";
export const NO_CONTRACT_LABEL: Record<NoContractReason, string> = {
  agendado: "Contrato agendado",
  suspenso: "Contrato suspenso",
  encerrado: "Contrato encerrado",
  sem: "Sem contrato",
};
/** Chip de Contratos que mostra o contrato do motivo (Ver contrato). */
export const CONTRACT_CHIP: Record<NoContractReason | "vigente", string> = {
  vigente: "",
  agendado: "agendados",
  suspenso: "suspensos",
  encerrado: "encerrados",
  sem: "",
};

export type FinanceKind = "atrasada" | "sem-contrato" | "bolsa" | "em-dia" | "inativo";

export interface StudentRow {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  active: boolean;
  classId: string | null;
  className: string | null;
  /** Contrato vigente hoje (o de início mais recente, se houver mais de um). */
  contract: RawContract | null;
  reason: NoContractReason | null;
  hasAnyContract: boolean;
  /** Valor final do contrato vigente; null sem contrato vigente. */
  monthly: number | null;
  scholarship: boolean;
  overdue: { count: number; value: number; oldestDue: string; days: number } | null;
  finance: FinanceKind;
  /** false libera Excluir; true (ou desconhecido) = tem vínculo: só Inativar. */
  hasHistory: boolean;
}

export function noContractReason(contracts: RawContract[], today: string): NoContractReason {
  if (contracts.some((c) => isContractScheduled(c, today))) return "agendado";
  if (contracts.some((c) => c.status === "suspended")) return "suspenso";
  if (contracts.some((c) => c.status === "active")) return "encerrado"; // ativo que não está em vigor nem agendado
  return "sem";
}

export function buildStudentRows({ students, contracts, tuitions, classOf, linkedIds, today }: {
  students: RawStudent[];
  contracts: RawContract[];
  /** Mensalidades pendentes ou vencidas da escola (as outras não mudam o Em atraso). */
  tuitions: Omit<ListTuition, "student_name" | "class_id" | "class_name">[];
  classOf: Map<string, { id: string; name: string }>;
  /** null = não foi possível conferir os vínculos: ninguém fica liberado para excluir. */
  linkedIds: Set<string> | null;
  today: string;
}): StudentRow[] {
  const byStudent = new Map<string, RawContract[]>();
  for (const c of contracts) byStudent.set(c.student_id, [...(byStudent.get(c.student_id) ?? []), c]);
  const overdue = new Map(
    overdueByStudent(tuitions.map((t) => ({ ...t, student_name: "", class_id: null, class_name: null })), today).map((o) => [o.studentId, o]),
  );

  return students.map((s) => {
    const mine = byStudent.get(s.id) ?? [];
    const contract =
      mine.filter((c) => isContractInForceToday(c, today)).sort((a, b) => (a.start_date < b.start_date ? 1 : a.start_date > b.start_date ? -1 : a.id < b.id ? 1 : -1))[0] ?? null;
    const monthly = contract
      ? finalAmount({ final_amount: contract.final_amount == null ? null : Number(contract.final_amount), monthly_amount: Number(contract.monthly_amount), discount: Number(contract.discount ?? 0) })
      : null;
    const scholarship = monthly === 0;
    const active = s.status === "active";
    const o = overdue.get(s.id);
    const late = active && o ? { count: o.count, value: o.value, oldestDue: o.oldestDue, days: o.oldestDays } : null;
    const finance: FinanceKind = !active ? "inativo" : late ? "atrasada" : !contract ? "sem-contrato" : scholarship ? "bolsa" : "em-dia";
    const cls = classOf.get(s.id) ?? null;
    return {
      id: s.id,
      name: s.full_name ?? "Aluno sem nome",
      email: s.email || null,
      phone: s.phone || null,
      active,
      classId: cls?.id ?? null,
      className: cls?.name ?? null,
      contract,
      reason: contract ? null : noContractReason(mine, today),
      hasAnyContract: mine.length > 0,
      monthly,
      scholarship,
      overdue: late,
      finance,
      hasHistory: linkedIds === null || linkedIds.has(s.id),
    };
  });
}

/** Chips: "ativos" é o padrão; Em atraso, Bolsa 100% e Sem contrato vigente são subconjuntos dos ativos. */
export const CHIPS = [
  { value: "ativos", label: "Ativos" },
  { value: "em-atraso", label: "Em atraso" },
  { value: "bolsa", label: "Bolsa 100%" },
  { value: "sem-contrato", label: "Sem contrato vigente" },
  { value: "inativos", label: "Inativos" },
] as const;
export type Chip = (typeof CHIPS)[number]["value"];
export const DEFAULT_CHIP: Chip = "ativos";

/** Chips e colunas de ordem que dependem de contrato ou mensalidade: o professor não os vê. */
export const FINANCE_CHIPS: readonly string[] = ["em-atraso", "bolsa", "sem-contrato"];
export const FINANCE_SORT_KEYS: readonly string[] = ["mensalidade", "situacao"];

export function parseChip(raw: string | undefined): Chip {
  return (CHIPS.find((c) => c.value === raw)?.value ?? DEFAULT_CHIP) as Chip;
}

export function matchesChip(r: StudentRow, chip: Chip): boolean {
  switch (chip) {
    case "ativos": return r.active;
    case "em-atraso": return r.active && r.overdue !== null;
    case "bolsa": return r.active && r.contract !== null && r.scholarship;
    case "sem-contrato": return r.active && r.contract === null;
    case "inativos": return !r.active;
  }
}

export function chipCounts(rows: StudentRow[]): Record<Chip, number> {
  return Object.fromEntries(CHIPS.map((c) => [c.value, rows.filter((r) => matchesChip(r, c.value)).length])) as Record<Chip, number>;
}

const cents = (n: number) => Math.round(n * 100) / 100;

export interface StudentCards {
  active: number;
  inactive: number;
  /** Turmas com pelo menos um aluno ativo. */
  classes: number;
  withContract: number;
  withoutContract: number;
  /** Média do valor final dos contratos vigentes de alunos ativos, sem bolsa 100%; null sem nenhum. */
  averageMonthly: number | null;
  averageBase: number;
  overdueStudents: number;
  overdueValue: number;
  /** % dos ativos com mensalidade em atraso (inteiro); null sem ativos. */
  overduePct: number | null;
}

/** Cartões globais da escola: não mudam com chip, busca nem turma. */
export function studentCards(rows: StudentRow[]): StudentCards {
  const active = rows.filter((r) => r.active);
  const paying = active.filter((r) => r.contract !== null && !r.scholarship);
  const late = active.filter((r) => r.overdue);
  const sum = paying.reduce((s, r) => cents(s + (r.monthly ?? 0)), 0);
  return {
    active: active.length,
    inactive: rows.length - active.length,
    classes: new Set(active.map((r) => r.classId).filter(Boolean)).size,
    withContract: active.filter((r) => r.contract !== null).length,
    withoutContract: active.filter((r) => r.contract === null).length,
    averageMonthly: paying.length ? cents(sum / paying.length) : null,
    averageBase: paying.length,
    overdueStudents: late.length,
    overdueValue: late.reduce((s, r) => cents(s + (r.overdue?.value ?? 0)), 0),
    overduePct: active.length ? Math.round((late.length / active.length) * 100) : null,
  };
}

/** Lista: chip, busca por nome e turma ("" = todas; NO_CLASS = sem turma). */
export function listRows(rows: StudentRow[], chip: Chip, search: string, classFilter: string): StudentRow[] {
  const q = search.trim().toLowerCase();
  return rows.filter(
    (r) =>
      matchesChip(r, chip) &&
      (!q || r.name.toLowerCase().includes(q)) &&
      (!classFilter || (classFilter === NO_CLASS ? r.classId === null : r.classId === classFilter)),
  );
}

const collator = new Intl.Collator("pt-BR", { sensitivity: "base" });

/** Ordem padrão: em atraso primeiro (mais dias no topo), depois por nome. Sem dado financeiro (professor), só por nome. */
export function defaultOrder(rows: StudentRow[], withFinance = true): StudentRow[] {
  return [...rows].sort((a, b) => (withFinance ? (b.overdue?.days ?? -1) - (a.overdue?.days ?? -1) : 0) || collator.compare(a.name, b.name));
}

const FINANCE_ORDER: Record<FinanceKind, number> = { atrasada: 0, "sem-contrato": 1, bolsa: 2, "em-dia": 3, inativo: 4 };

export const SORT_VALUES = {
  aluno: (r: StudentRow) => r.name,
  turma: (r: StudentRow) => r.className,
  mensalidade: (r: StudentRow) => r.monthly,
  situacao: (r: StudentRow) => FINANCE_ORDER[r.finance] * 100_000 - (r.overdue?.days ?? 0),
  status: (r: StudentRow) => (r.active ? 0 : 1),
} as const;

/** "há N dias" desde o vencimento mais antigo em atraso. */
export function lateLabel(oldestDue: string, today: string): string {
  const n = daysBetween(oldestDue, today);
  return `há ${n.toLocaleString("pt-BR")} ${n === 1 ? "dia" : "dias"}`;
}
