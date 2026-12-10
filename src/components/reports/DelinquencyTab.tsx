import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { DataTable, type DataColumn } from "@/components/base/DataTable";
import { KpiCard } from "@/components/base/KpiCard";
import { KpiGrid } from "@/components/base/KpiGrid";
import { LoadError } from "@/components/base/LoadError";
import { Pager } from "@/components/base/Pager";
import { HealthBadges } from "@/components/classes/HealthBadges";
import { IncompleteDataNotice } from "@/components/common/IncompleteDataNotice";
import { ExportMenu } from "@/components/reports/ExportMenu";
import { todaySaoPaulo } from "@/lib/dateUtils";
import { formatDelinquencyRate, NO_BILLING_HISTORY, ROLLING_DELINQUENCY_MONTHS } from "@/lib/delinquency";
import { computeDelinquencyReport, statusOfRate, type DelinquencyBar, type DelinquencyClassRow } from "@/lib/delinquencyReport";
import { isIncompleteDataError } from "@/lib/fetchAllRows";
import { formatInteger, formatMoney, formatMonthLong } from "@/lib/format";
import { HEALTH_ACCENT, HEALTH_ORDER, HEALTH_VIEW } from "@/lib/classHealthView";
import { OLD_OVERDUE_DAYS, type ClassHealthStatus } from "@/lib/classHealth";
import { fetchDelinquencyData, type DelinquencyData } from "@/lib/reportData";
import type { ExportTable } from "@/lib/exportFile";
import { paginate, sortRows, type SortState } from "@/lib/tableState";

// Barra por situação (mesmos cortes 5/15/30 de classHealth); a cor segue o significado, nunca só ela: o valor está escrito.
const BAR_COLOR: Record<ClassHealthStatus, string> = {
  excellent: "bg-status-previsto",
  good: "bg-status-pago",
  warning: "bg-status-atencao",
  critical: "bg-status-atraso",
  nodata: "bg-muted",
};

export function DelinquencyTab({ schoolId, month, classId, className, sort, onSortChange, page, onPageChange }: {
  schoolId: string;
  month: string;
  classId: string;
  className?: string;
  sort: SortState | null;
  onSortChange: (sort: SortState | null) => void;
  page: number;
  onPageChange: (page: number) => void;
}) {
  const navigate = useNavigate();
  const [data, setData] = useState<DelinquencyData | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [incomplete, setIncomplete] = useState(false);
  const today = todaySaoPaulo();

  const load = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    setIncomplete(false);
    try {
      setData(await fetchDelinquencyData(supabase, schoolId, month, today));
    } catch (error) {
      console.error("Erro ao carregar a inadimplência", error);
      setData(null);
      if (isIncompleteDataError(error)) setIncomplete(true);
      else setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [schoolId, month, today]);
  useEffect(() => {
    void load();
  }, [load]);

  const report = useMemo(
    () => (data ? computeDelinquencyReport({ month, today, classes: data.classes, windowRows: data.windowRows, lateRows: data.lateRows, classId: classId || null }) : null),
    [data, month, today, classId],
  );

  const columns: DataColumn<DelinquencyClassRow>[] = [
    { key: "name", header: "Turma", card: "title", sortValue: (r) => r.name, cell: (r) => <span className="font-medium">{r.name}</span> },
    { key: "dued", header: `Vencido em ${ROLLING_DELINQUENCY_MONTHS} meses`, align: "right", sortValue: (r) => r.dued, cell: (r) => formatMoney(r.dued) },
    { key: "overdue", header: "Não pago", align: "right", sortValue: (r) => r.overdue, cell: (r) => formatMoney(r.overdue) },
    { key: "rate", header: "Inadimplência", align: "right", card: "value", sortValue: (r) => r.rate, cell: (r) => (r.rate === null ? <span className="text-muted-foreground">Sem histórico</span> : formatDelinquencyRate(r.rate)) },
    { key: "late", header: "Alunos em atraso", align: "right", sortValue: (r) => r.lateStudents, cell: (r) => formatInteger(r.lateStudents) },
    { key: "status", header: "Situação", card: "status", sortValue: (r) => HEALTH_ORDER.indexOf(r.status), cell: (r) => <HealthBadges status={r.status} oldOverdueStudents={r.oldOverdueStudents} label={r.status === "nodata" ? "Sem histórico" : undefined} /> },
  ];
  const rows = report?.rows ?? [];
  const paged = paginate(sortRows(rows, columns, sort), page);

  const exportTable: ExportTable | null = report && {
    name: "Inadimplência",
    columns: [
      { header: "Turma" }, { header: `Vencido em ${ROLLING_DELINQUENCY_MONTHS} meses`, kind: "money" }, { header: "Não pago", kind: "money" },
      { header: "Inadimplência (%)", kind: "percent" }, { header: "Alunos em atraso", kind: "integer" }, { header: "Situação" },
      { header: "Alunos com atraso antigo", kind: "integer" },
    ],
    rows: report.rows.map((r) => [r.name, r.dued, r.overdue, r.rate, r.lateStudents, r.status === "nodata" ? NO_BILLING_HISTORY : HEALTH_VIEW[r.status].label, r.oldOverdueStudents]),
  };

  if (incomplete) return <IncompleteDataNotice area="Inadimplência" />;
  if (failed) return <LoadError onRetry={load} message="Não carregou o relatório. Verifique a conexão e tente de novo." />;

  const longest = report?.late.longest;
  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <ExportMenu table={exportTable} base="relatorio-inadimplencia" month={month} disabled={loading} />
      </div>

      <KpiGrid columns={4} stacked>
        <KpiCard loading={loading} label={`Inadimplência ${ROLLING_DELINQUENCY_MONTHS} meses`} value={report ? formatDelinquencyRate(report.rolling.rate) : ""}
          hint={report ? (report.rolling.rate !== null ? `${formatMoney(report.rolling.overdue)} de ${formatMoney(report.rolling.dued)} · ${report.period.label}` : report.period.label) : undefined} accent={HEALTH_ACCENT[statusOfRate(report?.rolling.rate ?? null)]} higherIsBetter={false} />
        <KpiCard loading={loading} label="Em atraso hoje" value={report ? formatMoney(report.late.value) : ""}
          hint={report ? `${formatInteger(report.late.tuitions)} ${report.late.tuitions === 1 ? "mensalidade" : "mensalidades"} · ${formatInteger(report.late.students)} ${report.late.students === 1 ? "aluno" : "alunos"}` : undefined} accent="atraso" />
        <KpiCard loading={loading} label="Maior atraso" value={longest ? `${formatInteger(longest.oldestDays)} ${longest.oldestDays === 1 ? "dia" : "dias"}` : "Nenhum"}
          hint={longest ? `${longest.studentName} · ${longest.className ?? "sem turma"}` : undefined} accent="atencao" />
        {classId ? (
          <KpiCard loading={loading} label="Situação da turma" value={report?.filteredClassStatus ? (report.filteredClassStatus === "nodata" ? "Sem histórico" : HEALTH_VIEW[report.filteredClassStatus].label) : "—"} hint={className} accent="atencao" />
        ) : (
          <KpiCard loading={loading} label="Turmas críticas" value={report ? `${formatInteger(report.criticalClasses)} de ${formatInteger(data?.classes.length ?? 0)}` : ""} accent="atencao" />
        )}
      </KpiGrid>

      {!loading && report && <Bars bars={report.bars} />}

      <DataTable dense columns={columns} rows={paged.rows} rowKey={(r) => r.id} rowName={(r) => r.name} sort={sort} onSortChange={onSortChange}
        loading={loading} emptyMessage="Nenhuma turma para mostrar"
        actions={(r) => (r.lateStudents === 0 ? [] : [{ label: "Ver alunos em atraso", onClick: () => navigate(`/mensalidades?aba=atraso&turma=${r.id}`), outlined: true }])} />
      {!loading && <Pager page={paged.page} total={paged.total} onPageChange={onPageChange} />}

      <p className="text-xs text-muted-foreground">
        Inadimplência: valor vencido e não pago ÷ valor vencido, nos {ROLLING_DELINQUENCY_MONTHS} últimos meses fechados até o mês escolhido{report ? ` (${report.period.label})` : ""}, sem
        canceladas e sem bolsa 100%. Mês em andamento ou futuro fica fora. Sem nada vencido na janela aparece "Sem histórico", nunca 0%. "Em atraso hoje" e "Maior atraso" contam todo o vencido, de qualquer mês, e não mudam com o mês escolhido.
        Turma com aluno vencido há mais de {OLD_OVERDUE_DAYS} dias fica no máximo em Atenção e ganha o selo "Atraso antigo" (situação de hoje); o
        indicador geral e as barras seguem só pela taxa.
      </p>
    </div>
  );
}

function Bars({ bars }: { bars: DelinquencyBar[] }) {
  const max = Math.max(30, ...bars.map((b) => b.rate ?? 0));
  return (
    <section aria-label="Inadimplência dos últimos 6 meses fechados" className="rounded-md border p-4">
      <h2 className="mb-3 text-sm font-medium text-muted-foreground">Últimos 6 meses fechados</h2>
      <ul className="grid grid-cols-6 items-end gap-2">
        {bars.map((b) => (
          <li key={b.month} className="flex flex-col items-center gap-1 text-center" data-testid="delinquency-bar">
            <span className="text-xs tabular-nums">{b.rate === null ? "Sem histórico" : formatDelinquencyRate(b.rate)}</span>
            <div className="flex h-24 w-full items-end rounded bg-muted/40">
              <div className={`w-full rounded ${BAR_COLOR[b.status]}`} style={{ height: `${b.rate === null ? 4 : Math.max(4, (b.rate / max) * 100)}%` }} aria-hidden="true" />
            </div>
            <span className="text-xs text-muted-foreground">{formatMonthLong(b.month).split(" ")[0].slice(0, 3)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
