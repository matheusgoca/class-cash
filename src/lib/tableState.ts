// Ordenação e paginação das tabelas (puro). O estado vem da URL (use-url-list-state.ts).
export const PAGE_SIZE = 30;

export type SortDir = "asc" | "desc";
export interface SortState {
  column: string;
  dir: SortDir;
}

export interface SortableColumn<Row> {
  key: string;
  sortValue?: (row: Row) => string | number | null | undefined;
}

const collator = new Intl.Collator("pt-BR", { sensitivity: "base", numeric: true });

/** Cópia ordenada. Vazios ficam sempre no fim, nas duas direções. */
export function sortRows<Row>(rows: Row[], columns: SortableColumn<Row>[], sort: SortState | null): Row[] {
  const value = sort && columns.find((c) => c.key === sort.column)?.sortValue;
  if (!sort || !value) return [...rows];
  const sign = sort.dir === "asc" ? 1 : -1;
  const empty = (v: unknown) => v === null || v === undefined || v === "";
  return [...rows].sort((a, b) => {
    const x = value(a);
    const y = value(b);
    if (empty(x) || empty(y)) return Number(empty(x)) - Number(empty(y));
    const d = typeof x === "number" && typeof y === "number" ? x - y : collator.compare(String(x), String(y));
    return d * sign;
  });
}

export function pageInfo(total: number, page: number, size: number = PAGE_SIZE) {
  const totalPages = Math.max(1, Math.ceil(total / size));
  const current = Math.min(Math.max(1, Math.trunc(page) || 1), totalPages);
  return {
    page: current,
    totalPages,
    total,
    from: total === 0 ? 0 : (current - 1) * size + 1,
    to: Math.min(current * size, total),
  };
}

export function paginate<Row>(rows: Row[], page: number, size: number = PAGE_SIZE) {
  const info = pageInfo(rows.length, page, size);
  return { ...info, rows: rows.slice((info.page - 1) * size, info.page * size) };
}
