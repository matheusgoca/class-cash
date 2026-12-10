import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { DataTable, type DataColumn } from "@/components/base/DataTable";
import { FilterChips } from "@/components/base/FilterChips";
import { KpiCard } from "@/components/base/KpiCard";
import { KpiGrid } from "@/components/base/KpiGrid";
import { LoadError } from "@/components/base/LoadError";
import { Pager } from "@/components/base/Pager";
import { HealthBadges } from "@/components/classes/HealthBadges";
import { IncompleteDataNotice } from "@/components/common/IncompleteDataNotice";
import { Button } from "@/components/ui/button";
import { ExportMenu } from "@/components/reports/ExportMenu";
import { todaySaoPaulo } from "@/lib/dateUtils";
import { monthKind } from "@/lib/dashboardMonth";
import { isIncompleteDataError } from "@/lib/fetchAllRows";
import { formatInteger, formatMoney, formatDecimal } from "@/lib/format";
import { HEALTH_ORDER, HEALTH_VIEW, isHealthStatus } from "@/lib/classHealthView";
import { OLD_OVERDUE_DAYS, type ClassHealthStatus } from "@/lib/classHealth";
import { computeProfitability, filterProfitability, profitHealth, type ProfitRow } from "@/lib/profitability";
import { fetchProfitabilityData, type ProfitabilityData } from "@/lib/reportData";
import { isPartialView, negativeInRed, type ReportView } from "@/lib/reportMonth";
import type { ExportTable } from "@/lib/exportFile";
import { paginate, sortRows, type SortState } from "@/lib/tableState";
import { cn } from "@/lib/utils";

const RED = "text-red-700 dark:text-red-400";
const pct = (v: number | null) => (v === null ? "—" : `${formatDecimal(v)}%`);

interface Row extends ProfitRow {
  health: ClassHealthStatus;
  oldOverdueStudents: number;
}

export function ProfitabilityTab({ schoolId, month, classId, className, view, onViewChange, health, onHealthChange, onClear, sort, onSortChange, page, onPageChange }: {
  schoolId: string;
  month: string;
  classId: string;
  className?: string;
  view: ReportView;
  onViewChange: (view: ReportView) => void;
  health: string;
  onHealthChange: (health: string) => void;
  onClear: () => void;
  sort: SortState | null;
  onSortChange: (sort: SortState | null) => void;
  page: number;
  onPageChange: (page: number) => void;
}) {
  const [data, setData] = useState<ProfitabilityData | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [incomplete, setIncomplete] = useState(false);
  const today = todaySaoPaulo();
  const kind = monthKind(month, today);

  const load = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    setIncomplete(false);
    try {
      setData(await fetchProfitabilityData(supabase, schoolId, month, today));
    } catch (error) {
      console.error("Erro ao carregar a rentabilidade", error);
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

  const result = useMemo(() => {
    if (!data) return null;
    // O rateio é SEMPRE da escola inteira; o filtro de turma só recorta depois (a linha da turma é a mesma sem filtro).
    const full = computeProfitability({ regime: view, month, classes: data.classes, students: data.students, enrollments: data.enrollments, tuitions: data.tuitions, serviceCharges: data.serviceCharges, expenses: data.expenses, payroll: data.payroll });
    return classId ? filterProfitability(full, classId) : full;
  }, [data, view, month, classId]);

  const rows: Row[] = useMemo(() => {
    if (!result || !data) return [];
    return result.rows.map((r) => {
      const h = profitHealth(r.students, data.classes.find((c) => c.id === r.id)?.max_capacity, data.defaultRates[r.id], data.oldOverdue[r.id] ?? 0);
      return { ...r, health: h.status, oldOverdueStudents: h.oldOverdueStudents };
    });
  }, [result, data]);

  const chipCounts = useMemo(() => {
    const out: Record<string, number> = {};
    for (const r of rows) out[r.health] = (out[r.health] ?? 0) + 1;
    return out;
  }, [rows]);
  const selectedHealth = isHealthStatus(health) ? health : "";
  const shown = selectedHealth ? rows.filter((r) => r.health === selectedHealth) : rows;

  const partial = isPartialView(view, kind);
  const redOn = negativeInRed(view, kind);
  const previsto = view === "previsto";
  const money = (v: number) => formatMoney(v);

  const columns: DataColumn<Row>[] = [
    { key: "name", header: "Turma", card: "title", sortValue: (r) => r.name, cell: (r) => <span className="font-medium">{r.name}</span> },
    { key: "students", header: "Alunos", align: "right", sortValue: (r) => r.students, cell: (r) => formatInteger(r.students) },
    { key: "revenue", header: previsto ? "Receita prevista" : "Receita recebida", align: "right", sortValue: (r) => r.revenue, cell: (r) => money(r.revenue) },
    { key: "salary", header: "Professores", align: "right", sortValue: (r) => r.salaryCost, cell: (r) => money(r.salaryCost) },
    { key: "expense", header: "Despesas rateadas", align: "right", sortValue: (r) => r.expenseCost, cell: (r) => money(r.expenseCost) },
    { key: "result", header: previsto ? "Resultado previsto" : "Resultado realizado", align: "right", card: "value", sortValue: (r) => r.result, cell: (r) => <span className={cn("font-semibold", r.result < 0 && redOn && RED)}>{money(r.result)}</span> },
    { key: "margin", header: previsto ? "Margem prevista" : "Margem realizada", align: "right", sortValue: (r) => r.margin, cell: (r) => <span className={cn(r.margin !== null && r.margin < 0 && redOn && RED)}>{pct(r.margin)}</span> },
    { key: "health", header: "Saúde", card: "status", sortValue: (r) => HEALTH_ORDER.indexOf(r.health), cell: (r) => <HealthBadges status={r.health} oldOverdueStudents={r.oldOverdueStudents} /> },
  ];
  const sorted = sortRows(shown, columns, sort);
  const paged = paginate(sorted, page);

  const attention = rows.filter((r) => r.health === "critical" || r.health === "warning").length;
  const critical = rows.filter((r) => r.health === "critical").length;
  const worst = HEALTH_ORDER.map((h) => rows.find((r) => r.health === h)).find((r) => r && r.health !== "nodata" && r.health !== "excellent" && r.health !== "good");

  const exportTable: ExportTable | null = result && {
    name: previsto ? "Rentabilidade prevista" : "Rentabilidade realizada",
    columns: [
      { header: "Turma" }, { header: "Alunos", kind: "integer" }, { header: previsto ? "Receita prevista" : "Receita recebida", kind: "money" },
      { header: "Professores", kind: "money" }, { header: "Despesas rateadas", kind: "money" }, { header: previsto ? "Resultado previsto" : "Resultado realizado", kind: "money" },
      { header: previsto ? "Margem prevista (%)" : "Margem realizada (%)", kind: "percent" }, { header: "Saúde" },
      { header: "Alunos com atraso antigo", kind: "integer" },
    ],
    rows: [
      ...rows.map((r) => [r.name, r.students, r.revenue, r.salaryCost, r.expenseCost, r.result, r.margin, HEALTH_VIEW[r.health].label, r.oldOverdueStudents]),
      ...(result.filtered ? [] : [
        ["Receita sem turma", null, result.unassigned.revenue, null, null, null, null, "", null],
        ["Salários sem turma", null, null, result.unassigned.salaries, null, null, null, "", null],
        ["Custos gerais da escola", null, null, null, result.unassigned.generalCosts, null, null, "", null],
      ]),
      ["Total", null, result.totals.revenue, result.totals.salaries, result.totals.expenses, result.totals.result, result.totals.margin, "", null],
    ],
  };

  if (incomplete) return <IncompleteDataNotice area="Rentabilidade" />;
  if (failed) return <LoadError onRetry={load} message="Não carregou o relatório. Verifique a conexão e tente de novo." />;

  const t = result?.totals;
  const resultAccent = partial ? "a-vencer" : t && t.result < 0 && redOn ? "atraso" : "pago";
  const chips = [{ value: "all", label: "Todas", count: rows.length }, ...HEALTH_ORDER.filter((h) => chipCounts[h]).map((h) => ({ value: h, label: HEALTH_VIEW[h].chipLabel, count: chipCounts[h] }))];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-md border p-0.5" role="group" aria-label="Regime">
          {(["previsto", "realizado"] as const).map((v) => (
            <Button key={v} type="button" variant={view === v ? "secondary" : "ghost"} className="h-11" aria-pressed={view === v} onClick={() => onViewChange(v)}>
              {v === "previsto" ? "Previsto" : "Realizado"}
            </Button>
          ))}
        </div>
        <ExportMenu table={exportTable} base="relatorio-rentabilidade" month={month} suffix={view} disabled={loading} />
      </div>

      {partial && (
        <p className="rounded-md border border-dashed px-3 py-2 text-sm text-muted-foreground" data-testid="partial-notice">
          Parcial: o mês ainda está em andamento, então o realizado mostra só o que já foi pago até hoje.
        </p>
      )}

      <KpiGrid columns={4} stacked>
        <KpiCard loading={loading} label={previsto ? "Receita prevista" : "Receita recebida"} value={t ? money(t.revenue) : ""} accent="previsto" />
        <KpiCard loading={loading} label={previsto ? "Custos previstos" : "Custos pagos"} value={t ? money(t.costs) : ""} hint={t ? `Salários ${money(t.salaries)} · despesas ${money(t.expenses)}` : undefined} accent="atencao" />
        <KpiCard loading={loading} label={previsto ? "Resultado previsto" : "Resultado realizado"} value={t ? money(t.result) : ""} hint={t ? `Margem ${pct(t.margin)}` : undefined} accent={resultAccent} />
        {classId ? (
          <KpiCard loading={loading} label="Saúde da turma" value={rows[0] ? HEALTH_VIEW[rows[0].health].label : "—"} hint={className} accent="atencao" />
        ) : (
          <KpiCard loading={loading} label="Turmas em atenção ou críticas" value={`${formatInteger(attention)} de ${formatInteger(rows.length)}`}
            hint={worst ? `Mais crítica: ${worst.name}` : critical === 0 ? "Nenhuma crítica" : undefined} accent="atencao" />
        )}
      </KpiGrid>

      {!classId && rows.length > 0 && (
        <FilterChips label="Saúde" chips={chips} selected={selectedHealth || "all"} onChange={(v) => onHealthChange(v === "all" ? "" : v)} onClear={onClear} hasActiveFilters={false} />
      )}

      <DataTable dense columns={columns} rows={paged.rows} rowKey={(r) => r.id} rowName={(r) => r.name} sort={sort} onSortChange={onSortChange}
        loading={loading} emptyMessage="Nenhuma turma para mostrar" />
      {!loading && <Pager page={paged.page} total={paged.total} onPageChange={onPageChange} />}

      {!loading && result && (
        <section aria-label="Fora das turmas" className="space-y-1 rounded-md border p-3 text-sm">
          {!result.filtered && (
            <>
              <Line label="Receita sem turma" value={money(result.unassigned.revenue)} />
              <Line label="Salários sem turma" value={money(result.unassigned.salaries)} />
              <Line label="Custos gerais da escola" value={money(result.unassigned.generalCosts)} />
            </>
          )}
          <Line strong label={result.filtered ? "Total da turma" : "Total da escola"} value={money(result.totals.result)} negative={result.totals.result < 0 && redOn} />
        </section>
      )}

      <div className="space-y-1 text-xs text-muted-foreground">
        <p>Folha considerada integral no mês (não há histórico de pagamento de salário), nos dois regimes.</p>
        <p>
          Rateio: o salário de cada professor é dividido entre as turmas dele; despesa direta vai para a turma, "por turma" divide igualmente entre
          todas, "por aluno" divide pelo número de alunos ativos e "escola" fica em custos gerais. O rateio é sempre da escola inteira; o filtro só
          recorta o resultado.
        </p>
        <p>A ocupação (e a saúde) usa as matrículas de hoje, não as do mês escolhido.</p>
        <p>
          Turma com aluno vencido há mais de {OLD_OVERDUE_DAYS} dias fica no máximo em Atenção e ganha o selo "Atraso antigo" (situação de hoje, qualquer que
          seja o mês escolhido).
        </p>
      </div>
    </div>
  );
}

function Line({ label, value, strong, negative }: { label: string; value: string; strong?: boolean; negative?: boolean }) {
  return (
    <div className={cn("flex justify-between gap-3", strong && "border-t pt-1 font-semibold")}>
      <span>{label}</span>
      <span className={cn("tabular-nums", negative && RED)}>{value}</span>
    </div>
  );
}
