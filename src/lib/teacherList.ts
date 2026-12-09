// Tela Professores no padrão (PR 9b): cartões, chips, linhas e regra de exclusão. Puro (sem rede).
// "Hoje" = 'YYYY-MM-DD' de São Paulo (todaySaoPaulo()); datas comparadas como texto.
//
// Definições (todas reaproveitam as que já existem, sem regra nova):
// - Ativo = teachers.status 'active'. Folha mensal = soma do salário ATUAL dos ativos (inativo fica fora; não há histórico de
//   período). É o mesmo valor da "Folha dos ativos" do Dashboard (get_active_teachers_salary_sum).
// - Alunos ativos = students.status 'active' (a definição do Dashboard e da tela Alunos); o custo por aluno usa esse total.
// - Turmas do professor = vínculos de class_teachers. "Sem turma" = ativo sem nenhum vínculo.
import { todaySaoPaulo } from "./dateUtils";

export const FILTER_KEYS = ["situacao", "search"] as const;

export interface RawTeacher {
  id: string;
  full_name: string | null;
  email?: string | null;
  phone?: string | null;
  specialization?: string | null;
  salary: number | string | null;
  status: string | null;
  inactive_since?: string | null;
  created_at?: string | null;
}

export interface TeacherClassLink {
  teacher_id: string;
  classes: { id: string; name: string } | null;
}

export interface TeacherRow {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  specialization: string | null;
  salary: number;
  active: boolean;
  inactiveSince: string | null;
  status: string | null;
  classes: { id: string; name: string }[];
  /** Ativo sem nenhuma turma. */
  noClass: boolean;
  /** Motivo de a exclusão estar bloqueada (null = pode excluir, com confirmação). */
  deleteBlock: string | null;
}

// Ativo ainda tem o caminho "Inativar"; quem já está inativo não: o texto não manda inativar de novo.
export const DELETE_BLOCK_CLASSES = "Professor com turmas: desvincule das turmas ou use Inativar";
export const DELETE_BLOCK_PAYROLL = "Professor com histórico de folha: use Inativar";
export const DELETE_BLOCK_CLASSES_INACTIVE = "Professor com turmas: desvincule das turmas antes de excluir";
export const DELETE_BLOCK_PAYROLL_INACTIVE = "Professor com histórico de folha: não pode ser excluído";

/**
 * Exclusão bloqueada por turma ou por histórico de folha. A folha de cada mês sai da linha do professor, então apagar quem já
 * entrou em meses anteriores mudaria esses meses: entram nesse caso o professor com data de saída e o cadastrado antes do mês
 * atual. Cadastrado neste mês, sem turma e sem saída ainda pode ser excluído (erro de cadastro).
 */
export function deleteBlockReason(
  teacher: { created_at?: string | null; inactive_since?: string | null; status?: string | null },
  classCount: number,
  today: string = todaySaoPaulo(),
): string | null {
  const inactive = teacher.status !== undefined && teacher.status !== "active";
  if (classCount > 0) return inactive ? DELETE_BLOCK_CLASSES_INACTIVE : DELETE_BLOCK_CLASSES;
  const payrollText = inactive ? DELETE_BLOCK_PAYROLL_INACTIVE : DELETE_BLOCK_PAYROLL;
  if (teacher.inactive_since) return payrollText;
  const created = teacher.created_at ? todaySaoPaulo(new Date(teacher.created_at)) : null;
  if (created && created < `${today.slice(0, 7)}-01`) return payrollText;
  return null;
}

export function buildTeacherRows({ teachers, links, today = todaySaoPaulo() }: { teachers: RawTeacher[]; links: TeacherClassLink[]; today?: string }): TeacherRow[] {
  const byTeacher = new Map<string, { id: string; name: string }[]>();
  for (const l of links) {
    if (!l.classes) continue;
    const list = byTeacher.get(l.teacher_id) ?? [];
    if (!list.some((c) => c.id === l.classes!.id)) list.push(l.classes);
    byTeacher.set(l.teacher_id, list);
  }
  return teachers.map((t) => {
    const classes = (byTeacher.get(t.id) ?? []).slice().sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
    const active = t.status === "active";
    return {
      id: t.id,
      name: t.full_name ?? "",
      email: t.email || null,
      phone: t.phone || null,
      specialization: t.specialization || null,
      salary: Number(t.salary ?? 0),
      active,
      inactiveSince: t.inactive_since ?? null,
      status: t.status,
      classes,
      noClass: active && classes.length === 0,
      deleteBlock: deleteBlockReason({ created_at: t.created_at, inactive_since: t.inactive_since, status: t.status }, classes.length, today),
    };
  });
}

// ----- cartões -----
export type TopTeacher =
  | { kind: "none" }
  | { kind: "single"; name: string; classes: number }
  | { kind: "tie"; teachers: number; classes: number };

export interface TeacherCards {
  payroll: number;
  active: number;
  /** null = sem alunos ativos (nunca divide por zero). */
  costPerStudent: number | null;
  top: TopTeacher;
  noClass: number;
}

/** Professor com mais turmas entre os ATIVOS (empate não escolhe ninguém); sem nenhuma turma cadastrada, "none". */
export function topTeacher(rows: TeacherRow[]): TopTeacher {
  const withClasses = rows.filter((r) => r.active && r.classes.length > 0);
  if (withClasses.length === 0) return { kind: "none" };
  const max = Math.max(...withClasses.map((r) => r.classes.length));
  const top = withClasses.filter((r) => r.classes.length === max);
  return top.length === 1 ? { kind: "single", name: top[0].name, classes: max } : { kind: "tie", teachers: top.length, classes: max };
}

export function teacherCards(rows: TeacherRow[], activeStudents: number | null): TeacherCards {
  const active = rows.filter((r) => r.active);
  const payroll = active.reduce((s, r) => s + r.salary, 0);
  return {
    payroll,
    active: active.length,
    costPerStudent: activeStudents && activeStudents > 0 ? payroll / activeStudents : null,
    top: topTeacher(rows),
    noClass: active.filter((r) => r.noClass).length,
  };
}

// ----- chips -----
export type TeacherChip = "todos" | "ativos" | "inativos" | "sem-turma";
export const DEFAULT_CHIP: TeacherChip = "todos";
export const CHIPS: { value: TeacherChip; label: string }[] = [
  { value: "todos", label: "Todos" },
  { value: "ativos", label: "Ativos" },
  { value: "inativos", label: "Inativos" },
  { value: "sem-turma", label: "Sem turma" },
];

export function parseChip(value: string | undefined): TeacherChip {
  return CHIPS.some((c) => c.value === value) ? (value as TeacherChip) : DEFAULT_CHIP;
}

const IN_CHIP: Record<TeacherChip, (r: TeacherRow) => boolean> = {
  todos: () => true,
  ativos: (r) => r.active,
  inativos: (r) => !r.active,
  "sem-turma": (r) => r.noClass,
};

/** Contagem de cada chip. Todos = Ativos + Inativos; "Sem turma" é subconjunto dos ativos. */
export function chipCounts(rows: TeacherRow[]): Record<TeacherChip, number> {
  const counts = { todos: 0, ativos: 0, inativos: 0, "sem-turma": 0 } as Record<TeacherChip, number>;
  for (const r of rows) for (const chip of Object.keys(counts) as TeacherChip[]) if (IN_CHIP[chip](r)) counts[chip] += 1;
  return counts;
}

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function listRows(rows: TeacherRow[], chip: TeacherChip, search: string): TeacherRow[] {
  const q = fold(search.trim());
  return rows.filter((r) => IN_CHIP[chip](r) && (!q || [r.name, r.email ?? "", r.specialization ?? ""].some((v) => fold(v).includes(q))));
}

/** Ordem padrão: ativos primeiro, depois nome. */
export function defaultOrder(rows: TeacherRow[]): TeacherRow[] {
  return rows.slice().sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, "pt-BR"));
}

export const SORT_VALUES: Record<string, (r: TeacherRow) => string | number> = {
  professor: (r) => r.name.toLowerCase(),
  turmas: (r) => r.classes.length,
  salario: (r) => r.salary,
  status: (r) => (r.active ? 0 : 1),
};
