// Servidor PostgREST falso, só para testes: aplica select/filtros/ordem/range sobre linhas em memória e, como o Supabase,
// devolve no máximo `maxRows` linhas por resposta (padrão 1.000), com ou sem range. Não é importado pelo app.

type Row = Record<string, unknown>;
type Cond = (r: Row) => boolean;

export interface FakeCall {
  table: string;
  filters: [string, string, unknown][];
  orders: { column: string; ascending: boolean }[];
  range: [number, number] | null;
  head: boolean;
}

const cmp = (a: unknown, b: unknown): number => {
  if (a === b) return 0;
  if (a === null || a === undefined) return 1;
  if (b === null || b === undefined) return -1;
  const na = Number(a);
  const nb = Number(b);
  if (typeof a !== "string" || typeof b !== "string") {
    if (Number.isFinite(na) && Number.isFinite(nb)) return na < nb ? -1 : 1;
  }
  return String(a) < String(b) ? -1 : 1;
};

const literal = (raw: string): unknown => (raw === "null" ? null : raw);

function opCond(column: string, op: string, raw: unknown): Cond {
  const v = typeof raw === "string" ? literal(raw) : raw;
  switch (op) {
    case "eq":
      return (r) => String(r[column]) === String(v);
    case "neq":
      return (r) => String(r[column]) !== String(v);
    case "gt":
      return (r) => r[column] !== null && r[column] !== undefined && cmp(r[column], v) > 0;
    case "gte":
      return (r) => r[column] !== null && r[column] !== undefined && cmp(r[column], v) >= 0;
    case "lt":
      return (r) => r[column] !== null && r[column] !== undefined && cmp(r[column], v) < 0;
    case "lte":
      return (r) => r[column] !== null && r[column] !== undefined && cmp(r[column], v) <= 0;
    case "is":
      return (r) => (v === null ? r[column] === null || r[column] === undefined : r[column] === v);
    default:
      throw new Error(`fakePostgrest: operador não suportado ${op}`);
  }
}

/** Divide por vírgulas no nível zero de parênteses. */
function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of s) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

/** Parser do `or=(...)` do PostgREST: termos `col.op.valor` e grupos `and(...)`/`or(...)`. */
function parseLogic(expr: string): Cond {
  const terms = splitTop(expr).map((t) => t.trim());
  const conds = terms.map((t): Cond => {
    const group = /^(and|or)\((.*)\)$/.exec(t);
    if (group) {
      const inner = splitTop(group[2]).map((x) => parseLogic(x));
      return group[1] === "and" ? (r) => inner.every((c) => c(r)) : (r) => inner.some((c) => c(r));
    }
    const [col, op, ...rest] = t.split(".");
    return opCond(col, op, rest.join("."));
  });
  return (r) => conds.some((c) => c(r));
}

export interface FakeResponse {
  data: Row[] | null;
  error: unknown;
  count: number | null;
}

/** Subconjunto do builder do supabase-js usado pelo app. */
export interface FakeQuery extends PromiseLike<FakeResponse> {
  select(columns?: string, options?: { count?: string; head?: boolean }): FakeQuery;
  eq(column: string, value: unknown): FakeQuery;
  neq(column: string, value: unknown): FakeQuery;
  gt(column: string, value: unknown): FakeQuery;
  gte(column: string, value: unknown): FakeQuery;
  lt(column: string, value: unknown): FakeQuery;
  lte(column: string, value: unknown): FakeQuery;
  is(column: string, value: unknown): FakeQuery;
  not(column: string, operator: string, value: unknown): FakeQuery;
  in(column: string, values: unknown[]): FakeQuery;
  or(expression: string): FakeQuery;
  order(column: string, options?: { ascending?: boolean }): FakeQuery;
  range(from: number, to: number): FakeQuery;
}

export function createFakePostgrest(tables: Record<string, Row[]>, opts: { maxRows?: number } = {}) {
  const maxRows = opts.maxRows ?? 1000;
  const calls: FakeCall[] = [];
  const failures: { table: string; rangeFrom: number; error: unknown }[] = [];

  const from = (table: string): FakeQuery => {
    const call: FakeCall = { table, filters: [], orders: [], range: null, head: false };
    calls.push(call);
    const conds: Cond[] = [];
    let wantCount = false;
    const b: Record<string, unknown> = {};
    const filter = (op: string) => (col: string, val: unknown) => {
      call.filters.push([op, col, val]);
      conds.push(opCond(col, op, val));
      return b;
    };
    for (const op of ["eq", "neq", "gt", "gte", "lt", "lte"]) b[op] = filter(op);
    b.is = (col: string, val: unknown) => (call.filters.push(["is", col, val]), conds.push(opCond(col, "is", val)), b);
    b.not = (col: string, op: string, val: unknown) => {
      call.filters.push(["not." + op, col, val]);
      const c = opCond(col, op, val);
      conds.push((r) => !c(r));
      return b;
    };
    b.in = (col: string, vals: unknown[]) => {
      call.filters.push(["in", col, vals]);
      conds.push((r) => vals.map(String).includes(String(r[col])));
      return b;
    };
    b.or = (expr: string) => {
      call.filters.push(["or", "", expr]);
      conds.push(parseLogic(expr));
      return b;
    };
    b.select = (_cols?: string, o?: { count?: string; head?: boolean }) => {
      if (o?.count) wantCount = true;
      if (o?.head) call.head = true;
      return b;
    };
    b.order = (column: string, o?: { ascending?: boolean }) => {
      call.orders.push({ column, ascending: o?.ascending ?? true });
      return b;
    };
    b.range = (fromIdx: number, to: number) => {
      call.range = [fromIdx, to];
      return b;
    };
    b.then = (resolve: (v: unknown) => void, reject?: (e: unknown) => void) => {
      try {
        const fail = failures.find((f) => f.table === table && (call.range?.[0] ?? 0) === f.rangeFrom);
        if (fail) return resolve({ data: null, error: fail.error, count: null });
        let rows = (tables[table] ?? []).filter((r) => conds.every((c) => c(r)));
        const count = rows.length;
        if (call.orders.length) {
          rows = [...rows].sort((x, y) => {
            for (const o of call.orders) {
              const d = cmp(x[o.column], y[o.column]);
              if (d !== 0) return o.ascending ? d : -d;
            }
            return 0;
          });
        }
        if (call.head) return resolve({ data: null, error: null, count });
        if (call.range) rows = rows.slice(call.range[0], call.range[1] + 1);
        rows = rows.slice(0, maxRows);
        resolve({ data: rows, error: null, count: wantCount ? count : null });
      } catch (e) {
        if (reject) reject(e);
        else throw e;
      }
    };
    return b as unknown as FakeQuery;
  };

  return {
    client: { from },
    calls,
    /** A próxima resposta de `table` cuja página começa em `rangeFrom` devolve `error`. */
    failOn(table: string, rangeFrom: number, error: unknown) {
      failures.push({ table, rangeFrom, error });
    },
  };
}
