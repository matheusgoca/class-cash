// Leitura completa de tabelas pelo PostgREST do Supabase, sem o corte silencioso de 1.000 linhas por resposta
// ("Max rows" da API). Sem isto, uma consulta sem limite devolve só as primeiras 1.000 linhas, sem erro, e os
// números da tela ficam errados (inventário da fase 1, 30/11/2026: uma escola de teste já passava de 1.000 mensalidades em 12 meses).
//
// Regras:
//  - pagina com .range, em ordem estável e única (as colunas pedidas + `id` como desempate), sem pular nem duplicar;
//  - não presume o limite do servidor: só para numa página vazia ou menor que a maior já recebida (funciona mesmo se o
//    "Max rows" for menor que o tamanho da página);
//  - erro de qualquer página é propagado como veio (nunca devolve resultado parcial);
//  - acima de `maxRows` falha de forma explícita (IncompleteDataError), em vez de seguir com dados cortados.

/** Limite padrão de linhas por resposta da API do Supabase ("Max rows"). */
export const SUPABASE_PAGE_SIZE = 1000;
/** Teto de segurança padrão por consulta paginada. */
export const DEFAULT_MAX_ROWS = 50_000;

export class IncompleteDataError extends Error {
  readonly label: string;
  readonly rowsFetched: number;
  constructor(label: string, rowsFetched: number) {
    super(`Dados incompletos: a consulta "${label}" passou do teto de ${rowsFetched.toLocaleString("pt-BR")} linhas.`);
    this.name = "IncompleteDataError";
    this.label = label;
    this.rowsFetched = rowsFetched;
  }
}

export const isIncompleteDataError = (e: unknown): e is IncompleteDataError => e instanceof IncompleteDataError;

export interface OrderSpec {
  column: string;
  ascending?: boolean;
}

interface PageResponse<T> {
  data: T[] | null;
  error: unknown;
}

interface PageableQuery<T> {
  order(column: string, options?: { ascending?: boolean }): PageableQuery<T>;
  range(from: number, to: number): PromiseLike<PageResponse<T>>;
}

export interface FetchAllRowsOptions {
  /** Nome legível da consulta, para o aviso e o erro. */
  label: string;
  /** Ordem desejada; `id` é acrescentado como desempate se não estiver na lista. */
  order?: OrderSpec[];
  pageSize?: number;
  maxRows?: number;
}

/**
 * Busca todas as linhas de uma consulta, página por página.
 * `build` devolve uma consulta NOVA a cada chamada (select + filtros, sem order/range): um builder do supabase-js não
 * pode ser reaproveitado entre requisições.
 */
export async function fetchAllRows<T>(build: () => unknown, options: FetchAllRowsOptions): Promise<T[]> {
  const pageSize = options.pageSize ?? SUPABASE_PAGE_SIZE;
  const maxRows = options.maxRows ?? DEFAULT_MAX_ROWS;
  const order: OrderSpec[] = [...(options.order ?? [])];
  if (!order.some((o) => o.column === "id")) order.push({ column: "id", ascending: true });

  const all: T[] = [];
  let from = 0;
  let largestPage = 0;
  for (;;) {
    let q = build() as PageableQuery<T>;
    for (const o of order) q = q.order(o.column, { ascending: o.ascending ?? true });
    const { data, error } = await q.range(from, from + pageSize - 1);
    if (error) throw error;
    const page = data ?? [];
    for (const r of page) all.push(r);
    if (all.length > maxRows) throw new IncompleteDataError(options.label, maxRows);
    if (page.length === 0 || page.length < largestPage) break;
    largestPage = Math.max(largestPage, page.length);
    from += page.length;
  }
  return all;
}

/**
 * Guarda para consultas de resposta única (sem paginação): uma resposta com exatamente o limite do servidor
 * provavelmente foi cortada. Registra aviso no console e devolve true para a tela mostrar "dados incompletos".
 */
export function checkRowCap(label: string, rows: unknown[] | null | undefined, cap = SUPABASE_PAGE_SIZE): boolean {
  if (!rows || rows.length !== cap) return false;
  console.warn(`[dados incompletos] ${label}: a resposta veio com exatamente ${cap} linhas, o limite do servidor.`);
  return true;
}

/**
 * Mesmo que fetchAllRows, no formato `{ data, error }` de uma resposta do supabase-js, para trocar uma consulta dentro
 * de um Promise.all sem mexer no código que lê o resultado. Erros continuam sendo lançados (nunca `error` preenchido).
 */
export async function fetchAllAsResult<T>(
  build: () => unknown,
  options: FetchAllRowsOptions,
): Promise<{ data: T[]; error: null }> {
  return { data: await fetchAllRows<T>(build, options), error: null };
}
