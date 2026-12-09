// Ordem e filtros da saúde das turmas (Dashboard e tela Turmas): da mais crítica para a melhor.
// O status em si vem de classHealth.ts (cortes únicos); aqui só se ordena e se filtra.
import type { ClassHealthStatus } from "./classHealth";
import { HEALTH_ORDER, HEALTH_VIEW } from "./classHealthView";

/** Crítico, Atenção, Bom, Excelente; "Sem dados" por último (a ordem e os rótulos vêm de classHealthView.ts). */
export const STATUS_ORDER: ClassHealthStatus[] = HEALTH_ORDER;

/** Cartões visíveis antes de "Ver as N turmas". */
export const VISIBLE_CLASS_CARDS = 6;

export interface OrderableClass {
  name: string;
  status: ClassHealthStatus;
  /** % de inadimplência em 3 meses; null = sem histórico (conta como a menor). */
  defaultRate: number | null;
}

/** Pior status primeiro; empate pela maior inadimplência (sem histórico por último) e depois pelo nome (pt-BR). */
export function sortWorstFirst<T extends OrderableClass>(classes: T[]): T[] {
  const rank = (s: ClassHealthStatus) => STATUS_ORDER.indexOf(s);
  return [...classes].sort(
    (a, b) =>
      rank(a.status) - rank(b.status) ||
      (b.defaultRate ?? -1) - (a.defaultRate ?? -1) ||
      a.name.localeCompare(b.name, "pt-BR", { numeric: true, sensitivity: "base" }),
  );
}

export type StatusFilter = "all" | ClassHealthStatus;

/** Chips com contagem: "Todas" e os quatro status (mesmo com 0), na ordem de gravidade; "Sem dados" só se houver. */
export function statusFilterChips(classes: OrderableClass[]): { value: StatusFilter; label: string; count: number }[] {
  const chips: { value: StatusFilter; label: string; count: number }[] = [{ value: "all", label: "Todas", count: classes.length }];
  for (const s of STATUS_ORDER) {
    const count = classes.filter((c) => c.status === s).length;
    if (s !== "nodata" || count > 0) chips.push({ value: s, label: HEALTH_VIEW[s].chipLabel, count });
  }
  return chips;
}

export function filterByStatus<T extends OrderableClass>(classes: T[], filter: StatusFilter): T[] {
  return filter === "all" ? classes : classes.filter((c) => c.status === filter);
}

/** "Nenhuma turma crítica neste mês." etc. */
export function emptyFilterMessage(filter: ClassHealthStatus): string {
  const adj: Record<ClassHealthStatus, string> = {
    critical: "crítica",
    warning: "em atenção",
    good: "boa",
    excellent: "excelente",
    nodata: "sem dados",
  };
  return `Nenhuma turma ${adj[filter]} neste mês.`;
}
