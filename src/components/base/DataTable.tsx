import type { ReactNode } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { NARROW_QUERY, useMediaQuery } from "@/hooks/use-media-query";
import { ROW_ACTION_TONE } from "@/lib/actionStyles";
import type { SortableColumn, SortState } from "@/lib/tableState";
import { cn } from "@/lib/utils";
import { DataCards } from "./DataCards";
import { LoadError } from "./LoadError";

export interface DataColumn<Row> extends SortableColumn<Row> {
  header: string;
  /** Cabeçalho em JSX só na tabela (ex.: caixa "selecionar todos desta página"); o cartão usa `header`. */
  headerNode?: ReactNode;
  cell: (row: Row) => ReactNode;
  align?: "right";
  /** Papel no cartão (abaixo de 640 px); sem papel, a coluna vira um par rótulo/valor. */
  card?: "title" | "value" | "status";
  /** Classes extras do cabeçalho e das células na tabela (o cartão não as usa). Ex.: largura mínima, sem quebra. */
  className?: string;
}

export interface RowAction {
  label: string;
  onClick: () => void;
  destructive?: boolean;
  disabled?: boolean;
  /** Ação principal da linha. */
  primary?: boolean;
  /** Contornada também na tabela (nos cartões, toda ação não principal já é). */
  outlined?: boolean;
  /** Cor própria da ação; vale na tabela e no cartão. */
  tone?: keyof typeof ROW_ACTION_TONE;
}

/**
 * Abaixo de 640 px vira lista de cartões (DataCards). Tabela controlada: quem usa ordena e pagina (sortRows e paginate), com o estado na URL. Coluna com `sortValue` é
 * ordenável. Ações sempre com texto; o nome acessível inclui a linha (`rowName`).
 */
export function DataTable<Row>({ columns, rows, rowKey, rowName, actions, sort = null, onSortChange, loading = false, error = false, onRetry, emptyMessage = "Nada encontrado", dense = false }: {
  columns: DataColumn<Row>[];
  rows: Row[];
  rowKey: (row: Row) => string;
  rowName?: (row: Row) => string;
  actions?: (row: Row) => RowAction[];
  sort?: SortState | null;
  /** null = ordem padrão (só pelo seletor do modo cartão). */
  onSortChange?: (sort: SortState | null) => void;
  loading?: boolean;
  error?: boolean;
  onRetry?: () => void;
  emptyMessage?: string;
  /** Padding lateral de 8 px (em vez de 16) nas células e no botão de ordenar, que pode quebrar o título em 2 linhas (cabem nos 44 px): para tabelas com muitas colunas e ações (só na tabela; o cartão não muda). */
  dense?: boolean;
}) {
  const narrow = useMediaQuery(NARROW_QUERY);
  if (error) return <LoadError onRetry={onRetry} />;
  if (loading) {
    return (
      <div className="space-y-2" aria-busy="true">
        {[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-11 w-full" />)}
      </div>
    );
  }
  if (narrow) {
    return (
      <DataCards columns={columns} rows={rows} rowKey={rowKey} rowName={rowName} actions={actions} sort={sort}
        onSortChange={onSortChange} emptyMessage={emptyMessage} />
    );
  }
  const span = columns.length + (actions ? 1 : 0);

  return (
    <div className="rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            {columns.map((c) => {
              const sortable = Boolean(c.sortValue && onSortChange);
              const dir = sort?.column === c.key ? sort.dir : null;
              const Icon = dir === "asc" ? ArrowUp : dir === "desc" ? ArrowDown : ArrowUpDown;
              return (
                <TableHead key={c.key} className={cn(dense && "px-2", c.align === "right" && "text-right", c.className)}
                  aria-sort={sortable ? (dir === "asc" ? "ascending" : dir === "desc" ? "descending" : "none") : undefined}>
                  {sortable ? (
                    <Button type="button" variant="ghost" className={cn("font-medium", !dense && "h-11", dense ? "-ml-2 h-auto min-h-11 whitespace-normal px-2 py-0 text-left leading-tight" : "-ml-3 px-3")}
                      onClick={() => onSortChange!({ column: c.key, dir: dir === "asc" ? "desc" : "asc" })}>
                      {c.header}
                      <Icon className={cn("ml-1 h-4 w-4", !dir && "opacity-40")} aria-hidden="true" />
                    </Button>
                  ) : (c.headerNode ?? c.header)}
                </TableHead>
              );
            })}
            {actions && <TableHead className="text-right">Ações</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow>
              <TableCell colSpan={span} className="py-8 text-center text-muted-foreground">{emptyMessage}</TableCell>
            </TableRow>
          ) : (
            rows.map((row) => (
              <TableRow key={rowKey(row)}>
                {columns.map((c) => (
                  <TableCell key={c.key} className={cn(dense && "px-2", c.align === "right" && "text-right tabular-nums", c.className)}>{c.cell(row)}</TableCell>
                ))}
                {actions && (
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
                      {actions(row).length === 0 && <span className="text-muted-foreground" data-testid="sem-acao">—</span>}
                      {actions(row).map((a) => (
                        <Button key={a.label} type="button" variant={a.primary ? "default" : a.outlined ? "outline" : "ghost"} disabled={a.disabled} onClick={a.onClick}
                          aria-label={rowName ? `${a.label} ${rowName(row)}` : undefined}
                          className={cn("min-h-11 min-w-11", a.destructive && "text-destructive hover:text-destructive", a.tone && ROW_ACTION_TONE[a.tone])}>
                          {a.label}
                        </Button>
                      ))}
                    </div>
                  </TableCell>
                )}
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  );
}
