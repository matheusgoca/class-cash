// Filtros, aba, página e ordenação na query string: recarregar ou colar o link reproduz a tela. Mudar filtro, aba ou
// ordenação volta à página 1. Parâmetros que não são destes ficam como estão. Usa `replace` (não enche o histórico).
// Para mudar vários filtros de uma vez use setFilters: duas chamadas seguidas de setFilter não se somam.
import { useSearchParams } from "react-router-dom";
import type { SortState } from "@/lib/tableState";

const TAB = "aba";
const PAGE = "pagina";
const SORT = "ordem";
const DIR = "dir";

export function useUrlListState<Key extends string>({ filterKeys, defaultTab = "" }: { filterKeys: readonly Key[]; defaultTab?: string }) {
  const [params, setParams] = useSearchParams();

  const filters: Partial<Record<Key, string>> = {};
  for (const key of filterKeys) {
    const v = params.get(key);
    if (v) filters[key] = v;
  }
  const rawPage = params.get(PAGE) ?? "";
  const page = /^[1-9]\d*$/.test(rawPage) ? Number(rawPage) : 1;
  const column = params.get(SORT);
  const sort: SortState | null = column ? { column, dir: params.get(DIR) === "desc" ? "desc" : "asc" } : null;

  const update = (change: (next: URLSearchParams) => void, keepPage = false) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        change(next);
        if (!keepPage) next.delete(PAGE);
        return next;
      },
      { replace: true },
    );

  const put = (next: URLSearchParams, key: string, value: string | undefined) => {
    if (value) next.set(key, value);
    else next.delete(key);
  };

  return {
    filters,
    activeFilterCount: Object.keys(filters).length,
    tab: params.get(TAB) || defaultTab,
    page,
    sort,
    setFilter: (key: Key, value: string) => update((n) => put(n, key, value)),
    setFilters: (values: Partial<Record<Key, string>>) =>
      update((n) => {
        for (const [k, v] of Object.entries(values)) put(n, k, v as string);
      }),
    clearFilters: () => update((n) => filterKeys.forEach((k) => n.delete(k))),
    setTab: (tab: string) => update((n) => put(n, TAB, tab === defaultTab ? "" : tab)),
    /** Vai para outra aba só com os filtros dados: nada da aba anterior (filtro, ordenação, página) vem junto. */
    open: (tab: string, values: Partial<Record<Key, string>> = {}) =>
      update((n) => {
        for (const k of [...filterKeys, SORT, DIR, TAB]) n.delete(k);
        for (const [k, v] of Object.entries(values)) put(n, k, v as string);
        put(n, TAB, tab === defaultTab ? "" : tab);
      }),
    setPage: (p: number) => update((n) => put(n, PAGE, p > 1 ? String(p) : ""), true),
    setSort: (s: SortState | null) =>
      update((n) => {
        put(n, SORT, s?.column);
        put(n, DIR, s?.dir);
      }),
  };
}
