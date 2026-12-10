import { useId } from "react";
import { Button } from "@/components/ui/button";
import { ROW_ACTION_TONE } from "@/lib/actionStyles";
import type { SortState } from "@/lib/tableState";
import { cn } from "@/lib/utils";
import type { DataColumn, RowAction } from "./DataTable";

const WRAP = "min-w-0 [overflow-wrap:anywhere]";

/** "Ordenar por" da lista estreita: cada coluna ordenável, nas duas direções. */
function SortSelect<Row>({ columns, sort, onSortChange }: {
  columns: DataColumn<Row>[];
  sort: SortState | null;
  onSortChange: (sort: SortState | null) => void;
}) {
  const id = useId();
  const sortable = columns.filter((c) => c.sortValue);
  if (sortable.length === 0) return null;
  return (
    <div className="flex items-center gap-2">
      <label htmlFor={id} className="shrink-0 text-sm text-muted-foreground">Ordenar por</label>
      <select
        id={id}
        className="h-11 min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        value={sort ? `${sort.column}:${sort.dir}` : ""}
        onChange={(e) => {
          const [column, dir] = e.target.value.split(":");
          onSortChange(column ? { column, dir: dir === "desc" ? "desc" : "asc" } : null);
        }}
      >
        <option value="">Padrão</option>
        {sortable.flatMap((c) => [
          <option key={`${c.key}:asc`} value={`${c.key}:asc`}>{`${c.header} (crescente)`}</option>,
          <option key={`${c.key}:desc`} value={`${c.key}:desc`}>{`${c.header} (decrescente)`}</option>,
        ])}
      </select>
    </div>
  );
}

/** A tabela em tela estreita: um cartão por linha, sem rolagem horizontal. */
export function DataCards<Row>({ columns, rows, rowKey, rowName, actions, sort, onSortChange, emptyMessage }: {
  columns: DataColumn<Row>[];
  rows: Row[];
  rowKey: (row: Row) => string;
  rowName?: (row: Row) => string;
  actions?: (row: Row) => RowAction[];
  sort: SortState | null;
  onSortChange?: (sort: SortState | null) => void;
  emptyMessage: string;
}) {
  // Sem coluna marcada como título, a primeira faz esse papel.
  const title = columns.find((c) => c.card === "title") ?? columns[0];
  const value = columns.find((c) => c.card === "value");
  const status = columns.find((c) => c.card === "status");
  const rest = columns.filter((c) => c !== title && c !== value && c !== status);

  return (
    <div className="space-y-3">
      {onSortChange && <SortSelect columns={columns} sort={sort} onSortChange={onSortChange} />}
      {rows.length === 0 ? (
        <p className="rounded-md border py-8 text-center text-sm text-muted-foreground">{emptyMessage}</p>
      ) : (
        <ul className="space-y-3">
          {rows.map((row) => (
            <li key={rowKey(row)} className="rounded-lg border bg-card p-3 text-card-foreground shadow-sm">
              <h3 className={cn("text-sm font-medium", WRAP)}>{title.cell(row)}</h3>
              {(value || status) && (
                <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  {value && <span className={cn("text-lg font-bold tabular-nums", WRAP)}>{value.cell(row)}</span>}
                  {status && <span className={cn("text-sm", WRAP)}>{status.cell(row)}</span>}
                </div>
              )}
              {(() => {
                // Célula vazia (ex.: "Ações" de uma cobrança paga) não vira linha com rótulo e nada ao lado.
                const filled = rest.map((c) => ({ c, content: c.cell(row) })).filter(({ content }) => content !== null && content !== undefined && content !== false);
                return filled.length > 0 && (
                  <dl className="mt-2 space-y-1 text-sm">
                    {filled.map(({ c, content }) => (
                      <div key={c.key} className="flex justify-between gap-3">
                        <dt className="shrink-0 text-muted-foreground">{c.header}</dt>
                        <dd className={cn("text-right", WRAP)}>{content}</dd>
                      </div>
                    ))}
                  </dl>
                );
              })()}
              {actions && actions(row).length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {actions(row).map((a) => (
                    <Button key={a.label} type="button" variant={a.primary ? "default" : "outline"} disabled={a.disabled} onClick={a.onClick}
                      aria-label={rowName ? `${a.label} ${rowName(row)}` : undefined}
                      className={cn("min-h-11 min-w-11 flex-1", a.destructive && "text-destructive hover:text-destructive", a.tone && ROW_ACTION_TONE[a.tone])}>
                      {a.label}
                    </Button>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
