// Tela de Rematrícula no padrão (PR 8): conjunto da janela, resumo por estado (quantidade e R$/mês), chip de prazo,
// ordem padrão e texto do término. Puro (sem rede). "Hoje" = 'YYYY-MM-DD' de São Paulo (todaySaoPaulo()); datas
// comparadas como texto.
//
// Conjunto da janela = contratos `active` com término até hoje + janela (os já vencidos e ainda ativos entram;
// suspensos e cancelados não), filtrados pela turma. Os cartões, a barra, os chips e a lista partem dele: a busca e o
// chip só filtram a lista. Identidade: Renovado + Vai renovar + Contatado + Não vai renovar + Sem resposta = Todos,
// em quantidade e em R$.
import { daysBetween, finalAmount } from "./contractList";
import type { RenewalContract, RenewalState } from "./renewal";

export const RENEWAL_WINDOWS = [30, 60, 90, 180] as const;
export const DEFAULT_WINDOW = 90;
export const NO_CLASS = "sem-turma";
export const FILTER_KEYS = ["estado", "search", "janela", "turma"] as const;

/** Ordem dos estados na barra e nos chips. */
export const STATE_ORDER: RenewalState[] = ["renewed", "will_renew", "contacted", "will_not_renew", "none"];
/** Chips (fora "Todos"): primeiro os que pedem ação. */
export const CHIP_ORDER: RenewalState[] = ["none", "contacted", "will_renew", "renewed", "will_not_renew"];

/** Estados que ainda pedem ação da escola. */
export const needsAction = (s: RenewalState): boolean => s === "none" || s === "contacted" || s === "will_renew";
export const canSelect = (s: RenewalState): boolean => s !== "renewed" && s !== "will_not_renew";

export interface RenewalRow {
  contract: RenewalContract;
  state: RenewalState;
  /** Valor mensal atual: a mesma função de Contratos (final_amount; bolsa 100% vale 0). */
  value: number;
}

export const contractValue = (c: RenewalContract): number =>
  finalAmount({ final_amount: c.final_amount ?? null, monthly_amount: c.monthly_amount, discount: c.discount });

export function parseWindow(raw: string | undefined): number {
  const n = Number(raw);
  return (RENEWAL_WINDOWS as readonly number[]).includes(n) ? n : DEFAULT_WINDOW;
}

/** Conjunto da janela filtrado pela turma ("" = todas; NO_CLASS = sem turma). */
export function scopeRows(rows: RenewalRow[], classFilter: string): RenewalRow[] {
  if (!classFilter) return rows;
  return rows.filter((r) => (classFilter === NO_CLASS ? r.contract.class_id === null : r.contract.class_id === classFilter));
}

export interface StateTotals {
  count: number;
  value: number;
}

export interface WindowSummary {
  total: StateTotals;
  byState: Record<RenewalState, StateTotals>;
}

const cents = (n: number) => Math.round(n * 100) / 100;

export function summarize(rows: RenewalRow[]): WindowSummary {
  const byState = Object.fromEntries(STATE_ORDER.map((s) => [s, { count: 0, value: 0 }])) as Record<RenewalState, StateTotals>;
  let value = 0;
  for (const r of rows) {
    byState[r.state].count += 1;
    byState[r.state].value = cents(byState[r.state].value + r.value);
    value = cents(value + r.value);
  }
  return { total: { count: rows.length, value }, byState };
}

/** Percentual inteiro de `part` em `total` (0 quando não há total). */
export const pctOf = (part: number, total: number): number => (total > 0 ? Math.round((part / total) * 100) : 0);

export type DeadlineTone = "perigo" | "atencao" | "neutro";
export type Deadline =
  | { kind: "expired"; count: number; tone: "perigo" }
  | { kind: "days"; days: number; date: string; tone: DeadlineTone }
  | { kind: "none" };

/** Cor por prazo: até 30 dias perigo, de 31 a 60 atenção, mais de 60 neutro. */
export const deadlineTone = (days: number): DeadlineTone => (days <= 30 ? "perigo" : days <= 60 ? "atencao" : "neutro");

/**
 * Chip de prazo, só com os contratos que ainda pedem ação (Sem resposta, Contatado, Vai renovar).
 * Já vencido (término antes de hoje) e sem renovação: "N contratos já venceram", em vermelho.
 * Senão, "Faltam N dias para dd/mm", com o término mais próximo.
 */
export function deadline(rows: RenewalRow[], today: string): Deadline {
  const open = rows.filter((r) => needsAction(r.state));
  const expired = open.filter((r) => r.contract.end_date < today).length;
  if (expired > 0) return { kind: "expired", count: expired, tone: "perigo" };
  if (open.length === 0) return { kind: "none" };
  const date = open.reduce((min, r) => (r.contract.end_date < min ? r.contract.end_date : min), open[0].contract.end_date);
  const days = daysBetween(today, date);
  return { kind: "days", days, date, tone: deadlineTone(days) };
}

export function deadlineLabel(d: Deadline): string {
  if (d.kind === "expired") return d.count === 1 ? "1 contrato já venceu" : `${d.count.toLocaleString("pt-BR")} contratos já venceram`;
  if (d.kind === "none") return "Nenhum contrato pendente na janela";
  const [, m, day] = d.date.split("-");
  if (d.days === 0) return `Vence hoje, ${day}/${m}`;
  return `Faltam ${d.days.toLocaleString("pt-BR")} ${d.days === 1 ? "dia" : "dias"} para ${day}/${m}`;
}

/** "em N dias", "hoje" ou "há N dias". */
export function endRelative(end: string, today: string): string {
  const n = daysBetween(today, end);
  if (n === 0) return "hoje";
  const abs = Math.abs(n);
  const d = `${abs.toLocaleString("pt-BR")} ${abs === 1 ? "dia" : "dias"}`;
  return n > 0 ? `em ${d}` : `há ${d}`;
}

/** Ordem padrão: primeiro os que pedem ação, depois Renovado e Não vai renovar; término mais próximo; maior valor. */
export function defaultOrder(rows: RenewalRow[]): RenewalRow[] {
  const group = (r: RenewalRow) => (needsAction(r.state) ? 0 : 1);
  return [...rows].sort(
    (a, b) =>
      group(a) - group(b) ||
      (a.contract.end_date < b.contract.end_date ? -1 : a.contract.end_date > b.contract.end_date ? 1 : 0) ||
      b.value - a.value,
  );
}

/** Valor de ordenação das colunas (a página ordena com sortRows). */
export const SORT_VALUES = {
  aluno: (r: RenewalRow) => r.contract.student_name,
  turma: (r: RenewalRow) => r.contract.class_name,
  termino: (r: RenewalRow) => r.contract.end_date,
  valor: (r: RenewalRow) => r.value,
  estado: (r: RenewalRow) => CHIP_ORDER.indexOf(r.state),
} as const;

/** Filtro da lista: chip de estado e busca por aluno, sobre o conjunto da janela. */
export function listRows(scope: RenewalRow[], state: string, search: string): RenewalRow[] {
  const q = search.trim().toLowerCase();
  return scope.filter((r) => (!state || r.state === state) && (!q || r.contract.student_name.toLowerCase().includes(q)));
}

/** Estado na URL (?estado=), em português. */
export const STATE_SLUG: Record<RenewalState, string> = {
  none: "sem-resposta",
  contacted: "contatado",
  will_renew: "vai-renovar",
  renewed: "renovado",
  will_not_renew: "nao-vai-renovar",
};
export const stateFromSlug = (slug: string | undefined): RenewalState | "" =>
  (Object.keys(STATE_SLUG) as RenewalState[]).find((s) => STATE_SLUG[s] === slug) ?? "";

/** Percentual inteiro de cada estado, somando exatamente 100 (maior resto); tudo 0 quando a janela está vazia. */
export function statePercents(summary: WindowSummary): Record<RenewalState, number> {
  const total = summary.total.count;
  const out = Object.fromEntries(STATE_ORDER.map((s) => [s, 0])) as Record<RenewalState, number>;
  if (total === 0) return out;
  const raw = STATE_ORDER.map((s) => ({ s, exact: (summary.byState[s].count / total) * 100 }));
  raw.forEach(({ s, exact }) => (out[s] = Math.floor(exact)));
  let rest = 100 - STATE_ORDER.reduce((n, s) => n + out[s], 0);
  for (const { s } of [...raw].sort((a, b) => (b.exact % 1) - (a.exact % 1) || STATE_ORDER.indexOf(a.s) - STATE_ORDER.indexOf(b.s))) {
    if (rest <= 0) break;
    out[s] += 1;
    rest -= 1;
  }
  return out;
}
