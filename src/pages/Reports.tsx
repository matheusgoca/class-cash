import { useEffect, useState } from "react";
import { PageHeader } from "@/components/base/PageHeader";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DelinquencyTab } from "@/components/reports/DelinquencyTab";
import { ProfitabilityTab } from "@/components/reports/ProfitabilityTab";
import { TuitionsTab } from "@/components/reports/TuitionsTab";
import { LoadError } from "@/components/base/LoadError";
import { supabase } from "@/integrations/supabase/client";
import { useSchool } from "@/contexts/SchoolContext";
import { useUrlListState } from "@/hooks/use-url-list-state";
import { currentMonthSaoPaulo, todaySaoPaulo } from "@/lib/dateUtils";
import { monthKind } from "@/lib/dashboardMonth";
import { monthStateChip, parseReportMonth, parseReportTab, parseReportView, type ReportTab } from "@/lib/reportMonth";

const FILTER_KEYS = ["mes", "turma", "exibir", "saude", "de", "ate", "status"] as const;

/**
 * Relatórios em abas (Rentabilidade, Inadimplência, Mensalidades). O mês e a turma são GLOBAIS e vivem na URL
 * (?aba, ?mes, ?turma, ?exibir): valem para as três abas. O intervalo livre (de/até) é só da aba Mensalidades.
 */
const Reports = () => {
  const { schoolId } = useSchool();
  const list = useUrlListState({ filterKeys: FILTER_KEYS, defaultTab: "rentabilidade" });
  const [classes, setClasses] = useState<{ id: string; name: string }[]>([]);
  const [classesFailed, setClassesFailed] = useState(false);

  const today = todaySaoPaulo();
  const current = currentMonthSaoPaulo();
  const tab: ReportTab = parseReportTab(list.tab);
  const month = parseReportMonth(list.filters.mes, current);
  const kind = monthKind(month, today);
  const classId = list.filters.turma ?? "";
  const className = classes.find((c) => c.id === classId)?.name;
  const view = parseReportView(list.filters.exibir, kind);
  const hasFilters = !!(list.filters.mes || list.filters.turma || list.filters.exibir || list.filters.saude || list.filters.de || list.filters.ate || list.filters.status);

  const loadClasses = async () => {
    if (!schoolId) return;
    setClassesFailed(false);
    const { data, error } = await supabase.from("classes").select("id, name").eq("school_id", schoolId).order("name");
    if (error) setClassesFailed(true);
    else setClasses(data ?? []);
  };
  useEffect(() => {
    void loadClasses();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schoolId]);

  const setMonth = (next: string) => list.setFilters({ mes: next === current ? "" : next });

  if (!schoolId) return null;
  return (
    <div className="space-y-6">
      <PageHeader
        title="Relatórios"
        description="Rentabilidade, inadimplência e mensalidades por mês e por turma"
        selectedMonth={month}
        onMonthChange={setMonth}
        stateLabel={kind === "current" ? undefined : monthStateChip(month, today)}
      />

      <div className="flex flex-wrap items-center gap-2">
        <Select value={classId || "all"} onValueChange={(v) => list.setFilters({ turma: v === "all" ? "" : v })}>
          <SelectTrigger className="h-11 w-[220px]" aria-label="Turma">
            <SelectValue placeholder="Todas as turmas" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todas as turmas</SelectItem>
            {classes.map((c) => (
              <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        {classId && (
          <span className="inline-flex items-center rounded-full bg-chip-neutro px-2.5 py-1 text-xs font-medium text-kpi-label" data-testid="class-chip">
            Turma: {className ?? "…"}
          </span>
        )}
        {hasFilters && (
          <Button type="button" variant="ghost" className="h-11" onClick={list.clearFilters}>Limpar filtros</Button>
        )}
      </div>
      {classesFailed && <LoadError message="Não foi possível carregar a lista de turmas." onRetry={loadClasses} />}

      <Tabs value={tab} onValueChange={(next) => list.setTab(next)}>
        <TabsList className="h-auto">
          <TabsTrigger value="rentabilidade" className="h-11">Rentabilidade</TabsTrigger>
          <TabsTrigger value="inadimplencia" className="h-11">Inadimplência</TabsTrigger>
          <TabsTrigger value="mensalidades" className="h-11">Mensalidades</TabsTrigger>
        </TabsList>
        <TabsContent value="rentabilidade" className="mt-4">
          {tab === "rentabilidade" && (
            <ProfitabilityTab schoolId={schoolId} month={month} classId={classId} className={className} view={view}
              onViewChange={(v) => list.setFilters({ exibir: v })} health={list.filters.saude ?? ""} onHealthChange={(h) => list.setFilters({ saude: h === list.filters.saude ? "" : h })}
              onClear={list.clearFilters} sort={list.sort} onSortChange={list.setSort} page={list.page} onPageChange={list.setPage} />
          )}
        </TabsContent>
        <TabsContent value="inadimplencia" className="mt-4">
          {tab === "inadimplencia" && (
            <DelinquencyTab schoolId={schoolId} month={month} classId={classId} className={className} sort={list.sort} onSortChange={list.setSort} page={list.page} onPageChange={list.setPage} />
          )}
        </TabsContent>
        <TabsContent value="mensalidades" className="mt-4">
          {tab === "mensalidades" && (
            <TuitionsTab schoolId={schoolId} month={month} classId={classId} de={list.filters.de ?? ""} ate={list.filters.ate ?? ""}
              status={list.filters.status ?? ""} onStatusChange={(s) => list.setFilters({ status: s })}
              onRangeChange={(de, ate) => list.setFilters({ de, ate })} sort={list.sort} onSortChange={list.setSort} page={list.page} onPageChange={list.setPage} />
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
};

export default Reports;
