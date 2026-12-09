// Estado do mês e regime (Previsto | Realizado) dos Relatórios. Puro; "hoje" = 'YYYY-MM-DD' de São Paulo.
//  - Mês em andamento abre em Previsto (como o Dashboard); mês fechado abre em Realizado.
//  - Negativo fica vermelho só no Previsto e no Realizado de mês FECHADO; no Realizado de mês em andamento fica neutro
//    ("parcial"): o mês incompleto não pinta a tela de vermelho.
//  - Barras de 6 meses: a janela termina no mês do filtro se ele está fechado; senão, no último mês fechado. O mês em andamento
//    nunca entra.
import { monthKind, monthName, shiftMonth, monthProgress, parseMonthKey, type MonthKind } from "./dashboardMonth";

export type ReportView = "previsto" | "realizado";
export const REPORT_TABS = ["rentabilidade", "inadimplencia", "mensalidades"] as const;
export type ReportTab = (typeof REPORT_TABS)[number];
export const DEFAULT_REPORT_TAB: ReportTab = "rentabilidade";
export const CLOSED_MONTHS_IN_BARS = 6;

export const parseReportTab = (v: string | null | undefined): ReportTab => ((REPORT_TABS as readonly string[]).includes(v ?? "") ? (v as ReportTab) : DEFAULT_REPORT_TAB);

/** 'yyyy-MM' válido (mês de 01 a 12); qualquer outra coisa cai no mês corrente. */
export function parseReportMonth(v: string | null | undefined, current: string): string {
  return v && /^\d{4}-(0[1-9]|1[0-2])$/.test(v) ? v : current;
}

export function defaultView(kind: MonthKind): ReportView {
  return kind === "closed" ? "realizado" : "previsto";
}

export function parseReportView(v: string | null | undefined, kind: MonthKind): ReportView {
  return v === "previsto" || v === "realizado" ? v : defaultView(kind);
}

/** Realizado de mês que ainda não fechou (ou futuro): é parcial. */
export const isPartialView = (view: ReportView, kind: MonthKind): boolean => view === "realizado" && kind !== "closed";

/** Valor negativo em vermelho? Não no Realizado parcial. */
export const negativeInRed = (view: ReportView, kind: MonthKind): boolean => !isPartialView(view, kind);

/** "Em andamento · dia X de N", "Mês anterior fechado: novembro de 2026", "Mês fechado: ..." ou "Mês futuro: ...". */
export function monthStateChip(month: string, today: string): string {
  const kind = monthKind(month, today);
  const label = monthName(month, { year: true });
  if (kind === "current") {
    const { day, days } = monthProgress(month, today);
    return `Em andamento · dia ${day} de ${days}`;
  }
  if (kind === "future") return `Mês futuro: ${label}`;
  return month === shiftMonth(today.slice(0, 7), -1) ? `Mês anterior fechado: ${label}` : `Mês fechado: ${label}`;
}

/** Os 6 meses fechados da janela das barras, do mais antigo ao mais recente. */
export function closedMonthsWindow(month: string, today: string, count = CLOSED_MONTHS_IN_BARS): string[] {
  const end = monthKind(month, today) === "closed" ? month : shiftMonth(today.slice(0, 7), -1);
  return Array.from({ length: count }, (_, i) => shiftMonth(end, i - (count - 1)));
}

export { parseMonthKey };
