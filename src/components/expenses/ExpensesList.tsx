import { useState } from "react";
import { Edit, Repeat, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { StatusBadge, type StatusTone } from "@/components/base/StatusBadge";
import { DataTable, type DataColumn } from "@/components/base/DataTable";
import { FilterChips } from "@/components/base/FilterChips";
import { KpiCard } from "@/components/base/KpiCard";
import { KpiGrid } from "@/components/base/KpiGrid";
import { Pager } from "@/components/base/Pager";
import { ExportMenu } from "@/components/reports/ExportMenu";
import { useSchool } from "@/contexts/SchoolContext";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { todaySaoPaulo } from "@/lib/dateUtils";
import { formatDate, formatInteger, formatMoney } from "@/lib/format";
import { expenseExportTable } from "@/lib/expenseExport";
import { getFriendlyErrorMessage } from "@/lib/friendlyError";
import { paginate, sortRows } from "@/lib/tableState";
import {
  ALL_MONTHS, CHIPS, categoryBars, dueHint, earlierLate, expenseKind, expenseTotals, KIND_LABEL, listScope, matchesChip, matchesFilters,
  NO_CATEGORY, parseChip, previousMonth, SCHOOL_WIDE, sortDefault, type ExpenseKind, type ListExpense,
} from "@/lib/expenseList";
import type { useUrlListState } from "@/hooks/use-url-list-state";
import type { FILTER_KEYS } from "@/lib/expenseList";

export type ExpenseUrlList = ReturnType<typeof useUrlListState<(typeof FILTER_KEYS)[number]>>;

export type ExpenseRow = ListExpense & { payment_method: string | null; notes: string | null };

const TONE: Record<ExpenseKind, StatusTone> = { paid: "sucesso", late: "perigo", upcoming: "atencao", cancelled: "neutro" };
const DUE_HINT = { late: "font-bold text-tone-alerta", today: "text-tone-hoje", ahead: "text-kpi-label" } as const;
const despesas = (n: number) => `${formatInteger(n)} ${n === 1 ? "despesa" : "despesas"}`;

/** Aba Lista de Despesas: cartões do mês pelo vencimento, aviso das atrasadas anteriores, chips, filtros, tabela e categorias. */
export function ExpensesList({ rows, month, list, loading, failed, categories, classes, onEdit, onRefresh }: {
  rows: ExpenseRow[];
  month: string;
  list: ExpenseUrlList;
  loading: boolean;
  failed: boolean;
  categories: { id: string; name: string }[];
  classes: { id: string; name: string }[];
  onEdit: (e: ExpenseRow) => void;
  onRefresh: () => void;
}) {
  const { toast } = useToast();
  const { schoolId } = useSchool();
  const [paying, setPaying] = useState<string | null>(null);
  const today = todaySaoPaulo();
  const all = month === ALL_MONTHS;
  const chip = parseChip(list.filters.status);
  const search = list.filters.search ?? "";
  const categoria = list.filters.categoria ?? "";
  const turma = list.filters.turma ?? "";
  const hasFilters = Boolean(chip || search || categoria || turma);
  // Toda mudança grava o mês junto (o seletor do cabeçalho também o mantém na URL).
  const setFilters = (values: Partial<Record<(typeof FILTER_KEYS)[number], string>>) => list.setFilters({ ...values, mes: values.mes ?? month });

  const scope = listScope(rows, month, today).filter((e) => matchesFilters(e, { search, categoria, turma }));
  const visible = scope.filter((e) => matchesChip(e, chip, today));
  const chips = CHIPS.map((c) => ({ value: c.value, label: c.label, count: scope.filter((e) => matchesChip(e, c.value, today)).length }));

  const totals = expenseTotals(rows, month, today);
  const prevKey = previousMonth(month);
  const previous = prevKey ? expenseTotals(rows, prevKey, today) : null;
  const earlier = earlierLate(rows, month, today);
  const future = !all && month > today.slice(0, 7);
  const inProgress = !all && month === today.slice(0, 7);
  const closed = !all && !future && !inProgress;
  const kpi = { loading, error: failed };
  const pick = (value: string) => () => setFilters({ status: value });

  const handlePay = async (e: ExpenseRow) => {
    try {
      setPaying(e.id);
      // Mesmo fluxo de antes (pagar hoje, forma de pagamento mantida); "hoje" de São Paulo e zero linhas = falha.
      // Os tipos gerados do Supabase estão desatualizados em relação ao schema real (ver CLAUDE.md).
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .from("expenses")
        .update({ status: "paid", paid_date: today, payment_method: e.payment_method || "Não informado" })
        .eq("id", e.id)
        .eq("school_id", schoolId)
        .select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("Nenhuma despesa foi alterada");
      toast({ title: "Sucesso", description: "Despesa marcada como paga!" });
      onRefresh();
    } catch (error) {
      console.error("Error marking as paid:", error);
      toast({ title: "Erro", description: getFriendlyErrorMessage(error, "Erro ao marcar como paga"), variant: "destructive" });
    } finally {
      setPaying(null);
    }
  };

  const columns: DataColumn<ExpenseRow>[] = [
    {
      key: "descricao", header: "Descrição", card: "title", sortValue: (e) => e.description,
      cell: (e) => (
        <span className="inline-flex items-center gap-1.5">
          <span className="[overflow-wrap:anywhere]">{e.description}</span>
          {e.recurring_expense_id && <Repeat className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label="Recorrente" />}
        </span>
      ),
    },
    {
      key: "categoria", header: "Categoria", sortValue: (e) => e.category?.name,
      cell: (e) =>
        e.category ? (
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: e.category.color }} aria-hidden="true" />
            {e.category.name}
          </span>
        ) : (
          "Sem categoria"
        ),
    },
    { key: "turma", header: "Turma", sortValue: (e) => e.className ?? "", cell: (e) => e.className ?? "Escola toda" },
    {
      key: "vencimento", header: "Vencimento", sortValue: (e) => e.due_date,
      cell: (e) => {
        const hint = dueHint(e, today);
        return (
          <>
            <span className="block whitespace-nowrap">{formatDate(e.due_date)}</span>
            {hint && <span className={`block text-xs ${DUE_HINT[hint.tone]}`}>{hint.text}</span>}
          </>
        );
      },
    },
    { key: "valor", header: "Valor", card: "value", align: "right", sortValue: (e) => Number(e.amount), cell: (e) => formatMoney(Number(e.amount)) },
    {
      key: "status", header: "Status", card: "status", sortValue: (e) => KIND_LABEL[expenseKind(e, today)],
      cell: (e) => {
        const kind = expenseKind(e, today);
        return <StatusBadge tone={TONE[kind]}>{KIND_LABEL[kind]}</StatusBadge>;
      },
    },
    {
      key: "acoes", header: "Ações",
      cell: (e) => {
        const kind = expenseKind(e, today);
        return (
          <span className="inline-flex items-center gap-2">
            {(kind === "late" || kind === "upcoming") && (
              <Button type="button" className="h-11" variant={kind === "late" ? "default" : "outline"} disabled={paying === e.id}
                aria-label={`Pagar ${e.description}`} onClick={() => handlePay(e)}>
                Pagar
              </Button>
            )}
            <Button type="button" variant="outline" className="h-11 w-11 p-0" aria-label={`Editar ${e.description}`} onClick={() => onEdit(e)}>
              <Edit className="h-4 w-4" aria-hidden="true" />
            </Button>
          </span>
        );
      },
    },
  ];

  const sorted = list.sort ? sortRows(visible, columns, list.sort) : (sortDefault(visible, month) as ExpenseRow[]);
  const page = paginate(sorted, list.page);
  const bars = categoryBars(rows, month, today);
  const barsTotal = bars.reduce((s, b) => s + b.value, 0);
  const monthNote = all ? undefined : future ? "mês futuro" : inProgress ? "mês em andamento" : undefined;

  return (
    <div className="space-y-4">
      <KpiGrid columns={4} stacked>
        <KpiCard {...kpi} accent="previsto" label="Lançado no mês" value={formatMoney(totals.launched.value)}
          hint={despesas(totals.launched.count) + (all ? " · todos os meses" : "")}
          comparison={previous && !future ? { current: totals.launched.value, previous: previous.launched.value } : undefined}
          comparisonNote={future ? "mês futuro" : undefined} higherIsBetter={null} onClick={pick("")} pressed={!chip} />
        <KpiCard {...kpi} accent="pago" label="Pagas" value={formatMoney(totals.paid.value)}
          hint="despesas que vencem no mês e já foram pagas"
          progress={closed && totals.launched.value > 0 ? Math.round((totals.paid.value / totals.launched.value) * 100) : undefined}
          progressLabel="do lançado"
          comparisonNote={monthNote} onClick={pick("pagas")} pressed={chip === "pagas"} />
        <KpiCard {...kpi} accent="atencao" label="A pagar" value={formatMoney(totals.toPay.value)}
          hint={despesas(totals.toPay.count) + (totals.toPay.nextDue ? ` · próximo vencimento ${formatDate(totals.toPay.nextDue)}` : "")}
          onClick={pick("a-pagar")} pressed={chip === "a-pagar"} />
        <KpiCard {...kpi} accent="atraso" label={all ? "Atrasadas (todos os meses)" : "Atrasadas (vencidas no mês)"} value={formatMoney(totals.late.value)}
          hint={despesas(totals.late.count)} hintTone="alerta" onClick={pick("atrasadas")} pressed={chip === "atrasadas"} />
      </KpiGrid>

      {!failed && !loading && earlier.count > 0 && (
        <p className="flex flex-wrap items-center gap-x-2 rounded-lg border border-tone-alerta/40 px-4 py-2 text-sm text-tone-alerta" role="status"
          data-testid="earlier-late">
          <span className="font-semibold">{`${despesas(earlier.count)} ${earlier.count === 1 ? "atrasada" : "atrasadas"} de meses anteriores · ${formatMoney(earlier.value)}`}</span>
          <Button type="button" variant="link" className="h-11 px-1 text-tone-alerta underline" onClick={pick("atrasadas")}>
            Ver
          </Button>
        </p>
      )}

      {!failed && (
        <>
          <FilterChips label="Situação" chips={chips} selected={chip} hasActiveFilters={hasFilters}
            onChange={(value) => setFilters({ status: value })}
            onClear={() => setFilters({ status: "", search: "", categoria: "", turma: "" })} />

          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <div className="relative min-w-0 sm:w-72">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input className="h-11 pl-9" aria-label="Buscar descrição" placeholder="Buscar descrição..." value={search}
                onChange={(ev) => setFilters({ search: ev.target.value })} />
            </div>
            <Select value={categoria || "all"} onValueChange={(v) => setFilters({ categoria: v === "all" ? "" : v })}>
              <SelectTrigger className="h-11 sm:w-56" aria-label="Categoria">
                <SelectValue placeholder="Categoria" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas as categorias</SelectItem>
                {categories.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                {rows.some((e) => !e.category_id) && <SelectItem value={NO_CATEGORY}>Sem categoria</SelectItem>}
              </SelectContent>
            </Select>
            <Select value={turma || "all"} onValueChange={(v) => setFilters({ turma: v === "all" ? "" : v })}>
              <SelectTrigger className="h-11 sm:w-56" aria-label="Turma">
                <SelectValue placeholder="Turma" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas as turmas</SelectItem>
                <SelectItem value={SCHOOL_WIDE}>Escola toda</SelectItem>
                {classes.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
              </SelectContent>
            </Select>
            <div className="sm:ml-auto">
              <ExportMenu base="despesas" month={month} suffix={chip} disabled={loading || sorted.length === 0}
                table={expenseExportTable(sorted as ExpenseRow[], today)} />
            </div>
          </div>

          <DataTable columns={columns} rows={page.rows} rowKey={(e) => e.id} rowName={(e) => e.description}
            sort={list.sort} onSortChange={list.setSort} loading={loading}
            emptyMessage={hasFilters ? "Nenhuma despesa com esses filtros." : all ? "Nenhuma despesa lançada." : "Nenhuma despesa neste mês."} />
          {!loading && <Pager page={page.page} total={sorted.length} onPageChange={list.setPage} />}

          {!loading && bars.length > 0 && (
            <Card data-testid="category-bars">
              <CardHeader className="pb-2">
                <CardTitle className="text-base">{all ? "Maiores categorias (todos os meses)" : "Maiores categorias do mês"}</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="space-y-3">
                  {bars.map((b) => {
                    const pct = barsTotal > 0 ? (b.value / barsTotal) * 100 : 0;
                    return (
                      <li key={b.key} className="space-y-1">
                        <div className="flex items-baseline justify-between gap-3 text-sm">
                          <span className="inline-flex min-w-0 items-center gap-1.5">
                            <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: b.color }} aria-hidden="true" />
                            <span className="truncate">{b.name}</span>
                          </span>
                          <span className="shrink-0 tabular-nums">{`${formatMoney(b.value)} · ${Math.round(pct)}%`}</span>
                        </div>
                        <span className="block h-1.5 w-full overflow-hidden rounded-full bg-progresso-trilho" aria-hidden="true">
                          <span className="block h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: b.color }} />
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
