import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DataTable, type DataColumn } from "@/components/base/DataTable";
import { FilterChips } from "@/components/base/FilterChips";
import { LoadError } from "@/components/base/LoadError";
import { Pager } from "@/components/base/Pager";
import { StatusBadge } from "@/components/base/StatusBadge";
import { IncompleteDataNotice } from "@/components/common/IncompleteDataNotice";
import { ExportMenu } from "@/components/reports/ExportMenu";
import { isIncompleteDataError } from "@/lib/fetchAllRows";
import { todaySaoPaulo } from "@/lib/dateUtils";
import { formatDate, formatInteger, formatMoney, tuitionStatusLabel } from "@/lib/format";
import { fetchTuitionList, type ReportTuitionRow } from "@/lib/reportData";
import { monthBounds } from "@/lib/classRevenue";
import { parseMonthKey } from "@/lib/dashboardMonth";
import { paginate, sortRows, type SortState } from "@/lib/tableState";
import { filterTuitionList, parseTuitionStatus, toTuitionListRows, tuitionListExportTable, TUITION_STATUS_FILTERS, type TuitionListRow, type TuitionStatusFilter } from "@/lib/tuitionReportList";

const STATUS_TONE: Record<TuitionStatusFilter, "atencao" | "sucesso" | "perigo" | "neutro"> = {
  pending: "atencao",
  paid: "sucesso",
  overdue: "perigo",
  cancelled: "neutro",
};

/** Ordem padrão da lista: vencimento do mais novo para o mais antigo. */
const DEFAULT_SORT: SortState = { column: "vencimento", dir: "desc" };

/**
 * Aba Mensalidades dos Relatórios: só a lista exportável. O período é o mês do filtro global ou, se houver, o intervalo
 * livre (de/até) desta aba; a turma é a do filtro global. A exportação leva TODAS as linhas do filtro (não só a página).
 */
export function TuitionsTab({ schoolId, month, classId, de, ate, status, onStatusChange, onRangeChange, sort, onSortChange, page, onPageChange }: {
  schoolId: string;
  month: string;
  classId: string;
  de: string;
  ate: string;
  status: string;
  onStatusChange: (status: string) => void;
  onRangeChange: (de: string, ate: string) => void;
  sort: SortState | null;
  onSortChange: (sort: SortState | null) => void;
  page: number;
  onPageChange: (page: number) => void;
}) {
  const [rows, setRows] = useState<ReportTuitionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [incomplete, setIncomplete] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const today = todaySaoPaulo();
  const statusFilter = parseTuitionStatus(status);

  const custom = !!(de || ate);
  const range = useMemo(() => {
    if (custom) return { start: de || "1900-01-01", end: ate || "9999-12-31" };
    const p = parseMonthKey(month);
    return monthBounds(p.year, p.month);
  }, [custom, de, ate, month]);

  const load = useCallback(async () => {
    setLoading(true);
    setIncomplete(false);
    setLoadFailed(false);
    try {
      setRows(await fetchTuitionList(supabase, schoolId, range));
    } catch (error) {
      console.error("Erro ao carregar as mensalidades", error);
      setRows([]);
      if (isIncompleteDataError(error)) setIncomplete(true);
      else setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }, [schoolId, range]);
  useEffect(() => {
    void load();
  }, [load]);

  const all = useMemo(() => toTuitionListRows(rows, today), [rows, today]);
  const inClass = useMemo(() => filterTuitionList(all, { classId }), [all, classId]);
  const filtered = useMemo(() => filterTuitionList(inClass, { status: statusFilter }), [inClass, statusFilter]);

  const columns: DataColumn<TuitionListRow>[] = [
    { key: "aluno", header: "Aluno", card: "title", sortValue: (r) => r.student_name, cell: (r) => <span className="font-medium">{r.student_name}</span> },
    { key: "turma", header: "Turma", sortValue: (r) => r.class_name, cell: (r) => r.class_name ?? "—" },
    { key: "vencimento", header: "Vencimento", sortValue: (r) => r.due_date, cell: (r) => formatDate(r.due_date) },
    { key: "base", header: "Valor base", align: "right", sortValue: (r) => r.base, cell: (r) => formatMoney(r.base) },
    { key: "final", header: "Valor final", align: "right", card: "value", sortValue: (r) => r.final, cell: (r) => formatMoney(r.final) },
    { key: "status", header: "Status", card: "status", sortValue: (r) => tuitionStatusLabel(r.status), cell: (r) => <StatusBadge tone={STATUS_TONE[r.status]}>{tuitionStatusLabel(r.status)}</StatusBadge> },
    { key: "pagamento", header: "Data de pagamento", sortValue: (r) => r.paid_date, cell: (r) => (r.paid_date ? formatDate(r.paid_date) : "—") },
  ];

  const ordered = sortRows(filtered, columns, sort ?? DEFAULT_SORT);
  const paged = paginate(ordered, page);
  // O arquivo leva as linhas do filtro inteiro, na ordem em que a lista está.
  const exportTable = useMemo(() => tuitionListExportTable(sortRows(filtered, columns, sort ?? DEFAULT_SORT)), [filtered, sort]); // eslint-disable-line react-hooks/exhaustive-deps

  if (incomplete) return <IncompleteDataNotice area="Mensalidades" />;
  if (loadFailed) return <LoadError onRetry={load} />;

  const chips = TUITION_STATUS_FILTERS.map((s) => ({ value: s, label: tuitionStatusLabel(s), count: inClass.filter((r) => r.status === s).length }));

  return (
    <div className="space-y-4">
      {custom && (
        <div className="flex flex-wrap items-center gap-2" data-testid="custom-range-chip">
          <span className="inline-flex items-center rounded-full bg-chip-neutro px-2.5 py-0.5 text-xs font-medium text-kpi-label">Intervalo personalizado</span>
          <Button type="button" variant="ghost" className="h-11" onClick={() => onRangeChange("", "")}>Voltar ao mês</Button>
        </div>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <Label htmlFor="startDate">De</Label>
          <Input id="startDate" type="date" className="h-11 w-44" value={de} onChange={(e) => onRangeChange(e.target.value, ate)} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="endDate">Até</Label>
          <Input id="endDate" type="date" className="h-11 w-44" value={ate} onChange={(e) => onRangeChange(de, e.target.value)} />
        </div>
        <div className="ml-auto">
          <ExportMenu table={exportTable} base="relatorio-mensalidades" month={custom ? de || "inicio" : month} suffix={custom ? ate || "fim" : undefined}
            disabled={loading || filtered.length === 0} />
        </div>
      </div>

      <FilterChips label="Status" chips={chips} selected={statusFilter} onChange={onStatusChange} onClear={() => onStatusChange("")} hasActiveFilters={false} />

      <p className="text-sm text-muted-foreground" data-testid="tuitions-count">
        {loading ? "Carregando…" : `${formatInteger(filtered.length)} ${filtered.length === 1 ? "mensalidade" : "mensalidades"}`}
      </p>

      <DataTable dense columns={columns} rows={paged.rows} rowKey={(r) => r.id} rowName={(r) => r.student_name} sort={sort ?? DEFAULT_SORT} onSortChange={onSortChange}
        loading={loading} emptyMessage="Nenhuma mensalidade neste filtro" />
      {!loading && <Pager page={paged.page} total={paged.total} onPageChange={onPageChange} />}
    </div>
  );
}
