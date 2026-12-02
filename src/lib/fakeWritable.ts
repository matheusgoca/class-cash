// Só para testes: leitura pelo fakePostgrest + delete/update com `.select('id')`, como o supabase-js. Não é importado pelo app.
import { createFakePostgrest } from "./fakePostgrest";

type Row = Record<string, unknown>;

export function createWritableFake(
  tables: Record<string, Row[]>,
  opts: { failSelect?: string; writeError?: unknown; denyWrites?: boolean } = {},
) {
  const deletes: string[] = [];
  const reader = createFakePostgrest(tables);
  if (opts.failSelect) reader.failOn(opts.failSelect, 0, new Error("falha de leitura"));

  const write = (table: string, patch: Row | null) => {
    const filters: [string, unknown][] = [];
    const run = () => {
      if (patch === null) deletes.push(table);
      if (opts.writeError) return { data: null, error: opts.writeError };
      const rows = tables[table] ?? [];
      const hit = opts.denyWrites ? [] : rows.filter((r) => filters.every(([c, v]) => r[c] === v));
      if (patch === null) tables[table] = rows.filter((r) => !hit.includes(r));
      else hit.forEach((r) => Object.assign(r, patch));
      return { data: hit.map((r) => ({ id: r.id })), error: null };
    };
    const b = {
      eq(c: string, v: unknown) {
        filters.push([c, v]);
        return b;
      },
      select() {
        return b;
      },
      then(resolve: (v: unknown) => void) {
        resolve(run());
      },
    };
    return b;
  };

  return {
    tables,
    deletes,
    client: {
      from: (table: string) => ({
        select: (columns?: string, options?: { count?: string; head?: boolean }) => reader.client.from(table).select(columns, options),
        delete: () => write(table, null),
        update: (patch: Row) => write(table, patch),
      }),
    },
  };
}
