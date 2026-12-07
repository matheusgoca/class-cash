// Lista de Contratos (PR 5): status derivado, legenda do período, filtros, ordem padrão, receita vigente e faixa de
// Rematrícula. Status derivado SÓ pelas funções de vigência do #93 (contractVigency.ts); "hoje" = 'YYYY-MM-DD' de São
// Paulo (todaySaoPaulo()). Datas comparadas como texto, sem fuso.
import { addDaysToDateStr } from "./dateUtils";
import { isContractInForceToday, isContractScheduled } from "./contractVigency";

export interface ListContract {
  id: string;
  student_id: string;
  class_id: string | null;
  status: string;
  start_date: string;
  end_date: string;
  monthly_amount: number;
  discount: number;
  final_amount: number | null;
  renewed_from_id: string | null;
  student_name: string;
  class_name: string | null;
}

/** Linha como vem do banco (com o aluno e a turma aninhados). */
export interface ContractData {
  id: string;
  student_id: string;
  class_id: string | null;
  start_date: string;
  end_date: string;
  monthly_amount: number;
  discount: number;
  final_amount?: number | null;
  status: "active" | "suspended" | "cancelled";
  created_at: string;
  updated_at: string;
  renewed_from_id?: string | null;
  students: { full_name: string; name?: string | null } | null;
  classes: { name: string } | null;
}

/** Linha da lista a partir da linha do banco. */
export const toListContract = (c: ContractData): ListContract => ({
  id: c.id,
  student_id: c.student_id,
  class_id: c.class_id,
  status: c.status,
  start_date: c.start_date,
  end_date: c.end_date,
  monthly_amount: Number(c.monthly_amount),
  discount: Number(c.discount),
  final_amount: c.final_amount ?? null,
  renewed_from_id: c.renewed_from_id ?? null,
  student_name: c.students?.full_name || c.students?.name || "Aluno sem nome",
  class_name: c.classes?.name ?? null,
});

export type ContractKind = "vigente" | "agendado" | "encerrado" | "suspenso" | "cancelado";

export const KIND_LABEL: Record<ContractKind, string> = {
  vigente: "Vigente",
  agendado: "Agendado",
  encerrado: "Encerrado",
  suspenso: "Suspenso",
  cancelado: "Cancelado",
};

/**
 * Vigente = em vigor hoje; Agendado = ativo com início depois de hoje; Encerrado = ativo que não está nem em vigor nem
 * agendado (o fim já passou). Suspenso e Cancelado são os status gravados.
 */
export function contractKind(c: Pick<ListContract, "status" | "start_date" | "end_date">, today: string): ContractKind {
  if (c.status === "suspended") return "suspenso";
  if (c.status === "cancelled") return "cancelado";
  if (isContractInForceToday(c, today)) return "vigente";
  if (isContractScheduled(c, today)) return "agendado";
  return "encerrado";
}

/** Bolsa 100% = desconto de 100% (valor final 0). */
export const isScholarshipContract = (c: Pick<ListContract, "discount" | "final_amount">): boolean =>
  Number(c.discount) >= 100 || (c.final_amount !== null && Number(c.final_amount) === 0);

/** Valor final gravado (coluna gerada); sem ele, o cálculo da coluna. */
export const finalAmount = (c: Pick<ListContract, "final_amount" | "monthly_amount" | "discount">): number =>
  c.final_amount !== null && c.final_amount !== undefined
    ? Number(c.final_amount)
    : Math.round(Number(c.monthly_amount) * (1 - Number(c.discount) / 100) * 100) / 100;

export const CHIPS = [
  { value: "vigentes", label: "Vigentes" },
  { value: "agendados", label: "Agendados" },
  { value: "suspensos", label: "Suspensos" },
  { value: "cancelados", label: "Cancelados" },
  { value: "encerrados", label: "Encerrados" },
  { value: "bolsa", label: "Bolsa 100%" },
] as const;
export type ChipValue = (typeof CHIPS)[number]["value"];
export const DEFAULT_CHIP: ChipValue = "vigentes";

const CHIP_KIND: Record<Exclude<ChipValue, "bolsa">, ContractKind> = {
  vigentes: "vigente",
  agendados: "agendado",
  suspensos: "suspenso",
  cancelados: "cancelado",
  encerrados: "encerrado",
};

/** Chip da URL; valor desconhecido (ou link antigo sem chip) cai no padrão. */
export function parseChip(raw: string | null | undefined): ChipValue {
  return CHIPS.some((c) => c.value === raw) ? (raw as ChipValue) : DEFAULT_CHIP;
}

export function matchesChip(c: ListContract, chip: ChipValue, today: string): boolean {
  if (chip === "bolsa") return isScholarshipContract(c);
  return contractKind(c, today) === CHIP_KIND[chip];
}

export const END_WINDOWS = ["30", "60", "90"] as const;
/** Fim de vigência de hoje até hoje + N dias. Valor desconhecido = qualquer data. */
export function matchesEndWindow(c: Pick<ListContract, "end_date">, window: string | undefined, today: string): boolean {
  if (!window || !(END_WINDOWS as readonly string[]).includes(window)) return true;
  return c.end_date >= today && c.end_date <= addDaysToDateStr(today, Number(window));
}

export const FILTER_KEYS = ["status", "search", "turma", "fim"] as const;
export const NO_CLASS = "sem-turma";

/** Dias de `from` até `to` (negativo se `to` já passou). */
export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
const dias = (n: number) => `${n.toLocaleString("pt-BR")} ${n === 1 ? "dia" : "dias"}`;
const ddmm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

/** Legenda sob o Período. Suspenso e Cancelado não têm. */
export function periodHint(c: ListContract, today: string): string | null {
  const kind = contractKind(c, today);
  if (kind === "vigente") {
    const n = daysBetween(today, c.end_date);
    return n === 0 ? "termina hoje" : `termina em ${dias(n)}`;
  }
  if (kind === "agendado") return `começa em ${dias(daysBetween(today, c.start_date))}${c.renewed_from_id ? " · renovação" : ""}`;
  if (kind === "encerrado") return `encerrado em ${ddmm(c.end_date)}`;
  return null;
}

/** Ordem padrão: fim de vigência crescente (o que termina primeiro no topo); decrescente em Cancelados e Encerrados. */
export function sortDefault(rows: ListContract[], chip: ChipValue): ListContract[] {
  const desc = chip === "cancelados" || chip === "encerrados";
  return [...rows].sort((a, b) => {
    const d = a.end_date.localeCompare(b.end_date) || a.student_name.localeCompare(b.student_name, "pt-BR");
    return desc ? -d : d;
  });
}

export interface ContractCards {
  vigentes: number;
  /** Soma do valor final dos vigentes, um contrato por aluno (o de início mais recente). */
  vigentRevenue: number;
  agendados: number;
  agendadosRevenue: number;
  suspensos: number;
  cancelados: number;
}

export function contractCards(rows: ListContract[], today: string): ContractCards {
  const vigentes = rows.filter((c) => contractKind(c, today) === "vigente");
  const byStudent = new Map<string, ListContract>();
  for (const c of vigentes) {
    const prev = byStudent.get(c.student_id);
    if (!prev || c.start_date > prev.start_date) byStudent.set(c.student_id, c);
  }
  const agendados = rows.filter((c) => contractKind(c, today) === "agendado");
  return {
    vigentes: vigentes.length,
    vigentRevenue: [...byStudent.values()].reduce((s, c) => s + finalAmount(c), 0),
    agendados: agendados.length,
    agendadosRevenue: agendados.reduce((s, c) => s + finalAmount(c), 0),
    suspensos: rows.filter((c) => c.status === "suspended").length,
    cancelados: rows.filter((c) => c.status === "cancelled").length,
  };
}

/** Janela da faixa de Rematrícula (a mesma do painel anterior). */
export const RENEWAL_WINDOW_DAYS = 90;

export interface RenewalPanel {
  /** Ativos com fim até hoje + 90 dias. */
  inWindow: number;
  /** Desses, já têm sucessor (algum contrato não cancelado aponta para ele em renewed_from_id). */
  renewed: number;
  pending: number;
  /** Dias até o fim mais próximo entre os não renovados que ainda não terminaram; null se não houver. */
  daysLeft: number | null;
}

/** Mesma definição do painel anterior da tela: renovação cancelada não conta como renovada. */
export function renewalPanel(rows: Pick<ListContract, "id" | "status" | "end_date" | "renewed_from_id">[], today: string): RenewalPanel {
  const cutoff = addDaysToDateStr(today, RENEWAL_WINDOW_DAYS);
  const renewedFrom = new Set(rows.filter((c) => c.status !== "cancelled" && c.renewed_from_id).map((c) => c.renewed_from_id));
  const inWindow = rows.filter((c) => c.status === "active" && c.end_date <= cutoff);
  const pending = inWindow.filter((c) => !renewedFrom.has(c.id));
  const upcoming = pending.filter((c) => c.end_date >= today).map((c) => daysBetween(today, c.end_date));
  return {
    inWindow: inWindow.length,
    renewed: inWindow.length - pending.length,
    pending: pending.length,
    daysLeft: upcoming.length ? Math.min(...upcoming) : null,
  };
}

export type ContractAction = "edit" | "generate" | "suspend" | "reactivate" | "cancel";

/** Ações válidas no menu "…" para o estado do contrato. */
export function actionsFor(c: ListContract, today: string): ContractAction[] {
  switch (contractKind(c, today)) {
    case "vigente":
      return ["edit", "generate", "suspend", "cancel"];
    case "agendado":
      // Contrato que ainda não começou: só editar ou cancelar (sem suspender, decisão do PM no #112).
      return ["edit", "cancel"];
    case "suspenso":
      return ["edit", "reactivate", "cancel"];
    case "encerrado":
    case "cancelado":
      return ["edit"];
  }
}

/** Valor de ordenação de cada coluna da tabela (a página ordena; a tabela só mostra o cabeçalho clicável). */
export const SORT_VALUES = {
  aluno: (c: ListContract) => c.student_name,
  turma: (c: ListContract) => c.class_name,
  base: (c: ListContract) => Number(c.monthly_amount),
  desconto: (c: ListContract) => Number(c.discount),
  final: (c: ListContract) => finalAmount(c),
  fim: (c: ListContract) => c.end_date,
} as const;
