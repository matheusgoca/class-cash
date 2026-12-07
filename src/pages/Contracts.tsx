import { useState, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";
import { Plus, Search } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/fetchAllRows";
import { useSchool } from "@/contexts/SchoolContext";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PageHeader } from "@/components/base/PageHeader";
import { KpiCard } from "@/components/base/KpiCard";
import { KpiGrid } from "@/components/base/KpiGrid";
import { FilterChips } from "@/components/base/FilterChips";
import { Pager } from "@/components/base/Pager";
import { LoadError } from "@/components/base/LoadError";
import { ContractForm } from "@/components/contracts/ContractForm";
import { ContractTable } from "@/components/contracts/ContractTable";
import { useUrlListState } from "@/hooks/use-url-list-state";
import { todaySaoPaulo } from "@/lib/dateUtils";
import { formatDate, formatInteger, formatMoney } from "@/lib/format";
import { paginate, sortRows } from "@/lib/tableState";
import {
  CHIPS, contractCards, END_WINDOWS, FILTER_KEYS, matchesChip, matchesEndWindow, NO_CLASS, parseChip, renewalPanel,
  RENEWAL_WINDOW_DAYS, sortDefault, SORT_VALUES, toListContract, type ChipValue, type ContractData, type ListContract,
} from "@/lib/contractList";

const contratos = (n: number) => `${formatInteger(n)} ${n === 1 ? "contrato" : "contratos"}`;
const dias = (n: number) => `${formatInteger(n)} ${n === 1 ? "dia" : "dias"}`;

const EMPTY_BY_CHIP: Record<ChipValue, string> = {
  vigentes: "Nenhum contrato vigente hoje.",
  agendados: "Nenhum contrato agendado.",
  suspensos: "Nenhum contrato suspenso.",
  cancelados: "Nenhum contrato cancelado.",
  encerrados: "Nenhum contrato encerrado.",
  bolsa: "Nenhum contrato com Bolsa 100%.",
};

type LoadStatus = "loading" | "ready" | "error";

/** Faixa de Rematrícula: renovados sobre os que vencem nos próximos 90 dias (mesma definição do painel anterior). */
function RenewalStrip({ rows, today }: { rows: ListContract[]; today: string }) {
  const r = renewalPanel(rows, today);
  if (r.inWindow === 0) return null;
  const pct = Math.round((r.renewed / r.inWindow) * 100);
  return (
    <Card data-testid="renewal-strip">
      <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1 space-y-2">
          <p className="text-sm font-semibold">
            Rematrícula · próximos {RENEWAL_WINDOW_DAYS} dias
            <span className="ml-2 font-normal text-kpi-label">{`${formatInteger(r.renewed)} de ${contratos(r.inWindow)} já renovados`}</span>
          </p>
          <span
            role="progressbar"
            aria-label={`${pct}% dos contratos que vencem nos próximos ${RENEWAL_WINDOW_DAYS} dias já renovados`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct}
            className="block h-1.5 w-full overflow-hidden rounded-full bg-progresso-trilho"
          >
            <span className="block h-full rounded-full bg-progresso-barra" style={{ width: `${pct}%` }} />
          </span>
          <p className="text-xs text-kpi-label">
            {r.pending === 0
              ? "Todos os contratos que vencem nesse período já foram renovados."
              : `${contratos(r.pending)} sem renovação${r.daysLeft !== null ? ` · faltam ${dias(r.daysLeft)} para o primeiro terminar` : ""}.`}
          </p>
        </div>
        <Button asChild className="h-11 shrink-0">
          <Link to="/rematricula">Abrir rematrícula</Link>
        </Button>
      </CardContent>
    </Card>
  );
}

const Contracts = () => {
  const { schoolId } = useSchool();
  const list = useUrlListState({ filterKeys: FILTER_KEYS });
  const [contracts, setContracts] = useState<ContractData[]>([]);
  const [status, setStatus] = useState<LoadStatus>("loading");
  const [showForm, setShowForm] = useState(false);
  const [editingContract, setEditingContract] = useState<ContractData | null>(null);
  const today = todaySaoPaulo();

  const fetchContracts = useCallback(async () => {
    if (!schoolId) return;
    setStatus("loading");
    try {
      const build = () =>
        supabase
          .from("contracts")
          .select(`id, student_id, class_id, start_date, end_date, monthly_amount, discount, final_amount, status, created_at, updated_at,
            renewed_from_id, students ( name, full_name ), classes ( name )`)
          .eq("school_id", schoolId);
      // Paginado (fetchAllRows): sem o corte de 1.000 linhas da API. Busca, chips e filtros operam sobre o conjunto inteiro.
      const data = await fetchAllRows<NonNullable<Awaited<ReturnType<typeof build>>["data"]>[number]>(build, {
        label: "contratos",
        order: [{ column: "created_at", ascending: false }],
      });
      setContracts(
        (data || []).map((item) => ({
          ...item,
          status: item.status as ContractData["status"],
          students: Array.isArray(item.students) ? item.students[0] || null : item.students,
          classes: Array.isArray(item.classes) ? item.classes[0] || null : item.classes,
        })) as ContractData[],
      );
      setStatus("ready");
    } catch (error) {
      console.error("Error fetching contracts:", error);
      setStatus("error");
    }
  }, [schoolId]);

  useEffect(() => {
    fetchContracts();
  }, [fetchContracts]);

  const failed = status === "error";
  const loading = status === "loading";
  const chip = parseChip(list.filters.status);
  const search = list.filters.search ?? "";
  const classFilter = list.filters.turma ?? "";
  const endFilter = list.filters.fim ?? "";
  const hasFilters = Boolean(list.filters.status || search || classFilter || endFilter);

  const rows = contracts.map((raw) => ({ raw, c: toListContract(raw) }));
  const all = rows.map((r) => r.c);
  const filtered = rows.filter(
    ({ c }) =>
      (!search || c.student_name.toLowerCase().includes(search.toLowerCase())) &&
      (!classFilter || (classFilter === NO_CLASS ? !c.class_id : c.class_id === classFilter)) &&
      matchesEndWindow(c, endFilter, today),
  );
  const visible = filtered.filter(({ c }) => matchesChip(c, chip, today));
  const chips = CHIPS.map((ch) => ({ ...ch, count: filtered.filter(({ c }) => matchesChip(c, ch.value, today)).length }));

  const sortColumns = Object.entries(SORT_VALUES).map(([key, fn]) => ({ key, sortValue: (r: (typeof rows)[number]) => fn(r.c) }));
  const sorted = list.sort
    ? sortRows(visible, sortColumns, list.sort)
    : sortDefault(visible.map((r) => r.c), chip).map((c) => visible.find((r) => r.c.id === c.id)!);
  const page = paginate(sorted, list.page);

  const classes = Array.from(new Map(all.filter((c) => c.class_id).map((c) => [c.class_id!, c.class_name ?? "Turma"])))
    .sort((a, b) => a[1].localeCompare(b[1], "pt-BR"));

  const cards = contractCards(all, today);
  const kpi = { loading, error: failed };
  const pick = (value: ChipValue) => () => list.setFilters({ status: value === "vigentes" ? "" : value });

  const handleAddNew = () => {
    setEditingContract(null);
    setShowForm(true);
  };
  const handleFormSubmit = () => {
    setShowForm(false);
    setEditingContract(null);
    fetchContracts();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Gestão de Contratos"
        description="Controle os contratos dos alunos — gere as mensalidades pelo menu de ações de cada contrato"
        stateLabel={`Hoje: ${formatDate(today)}`}
        stateTone="hoje"
        actions={
          <Button onClick={handleAddNew} className="h-11">
            <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
            Novo contrato
          </Button>
        }
      />

      {failed && <LoadError onRetry={fetchContracts} message="Não carregou a lista de contratos. Verifique a conexão e tente de novo." />}

      <KpiGrid columns={4} stacked>
        <KpiCard {...kpi} accent="previsto" label="Vigentes hoje" value={formatInteger(cards.vigentes)}
          hint={`contratos em vigor em ${formatDate(today)}`} onClick={pick("vigentes")} pressed={chip === "vigentes"} />
        <KpiCard {...kpi} accent="previsto" label="Receita mensal vigente" value={formatMoney(cards.vigentRevenue)}
          hint="soma do valor final dos vigentes" onClick={pick("vigentes")} />
        <KpiCard {...kpi} accent="a-vencer" label="Agendados" value={formatInteger(cards.agendados)}
          hint={cards.agendados ? `${formatMoney(cards.agendadosRevenue)} de receita mensal futura` : "nenhum contrato com início futuro"}
          onClick={pick("agendados")} pressed={chip === "agendados"} />
        <KpiCard {...kpi} accent="atencao" label="Suspensos / cancelados"
          value={`${formatInteger(cards.suspensos)} / ${formatInteger(cards.cancelados)}`}
          hint="contratos pausados e cancelados" onClick={pick(cards.suspensos || !cards.cancelados ? "suspensos" : "cancelados")}
          pressed={chip === "suspensos" || chip === "cancelados"} />
      </KpiGrid>

      {!failed && !loading && <RenewalStrip rows={all} today={today} />}

      {!failed && (
        <>
          <FilterChips label="Situação do contrato" chips={chips} selected={chip} hasActiveFilters={hasFilters}
            onChange={(value) => list.setFilters({ status: value === "vigentes" ? "" : value })}
            onClear={() => list.clearFilters()} />

          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <div className="relative min-w-0 sm:w-72">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input className="h-11 pl-9" aria-label="Buscar aluno" placeholder="Buscar aluno..." value={search}
                onChange={(e) => list.setFilters({ search: e.target.value })} />
            </div>
            <Select value={classFilter || "all"} onValueChange={(v) => list.setFilters({ turma: v === "all" ? "" : v })}>
              <SelectTrigger className="h-11 sm:w-56" aria-label="Turma">
                <SelectValue placeholder="Turma" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas as turmas</SelectItem>
                {classes.map(([id, name]) => <SelectItem key={id} value={id}>{name}</SelectItem>)}
                {all.some((c) => !c.class_id) && <SelectItem value={NO_CLASS}>Sem turma</SelectItem>}
              </SelectContent>
            </Select>
            <Select value={endFilter || "any"} onValueChange={(v) => list.setFilters({ fim: v === "any" ? "" : v })}>
              <SelectTrigger className="h-11 sm:w-56" aria-label="Fim da vigência">
                <SelectValue placeholder="Fim" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="any">Fim: qualquer data</SelectItem>
                {END_WINDOWS.map((w) => <SelectItem key={w} value={w}>{`Fim: até ${w} dias`}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          <ContractTable
            data={page.rows.map((r) => r.raw)}
            loading={loading}
            today={today}
            onEdit={(contract) => {
              setEditingContract(contract);
              setShowForm(true);
            }}
            onRefresh={fetchContracts}
            sort={list.sort}
            onSortChange={list.setSort}
            emptyMessage={search || classFilter || endFilter ? "Nenhum contrato com esses filtros." : EMPTY_BY_CHIP[chip]}
          />
          {!loading && <Pager page={page.page} total={sorted.length} onPageChange={list.setPage} />}
        </>
      )}

      <Dialog open={showForm} onOpenChange={setShowForm}>
        {showForm && (
          <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{editingContract ? "Editar Contrato" : "Novo Contrato"}</DialogTitle>
            </DialogHeader>
            <ContractForm
              contract={editingContract as never}
              onSubmit={handleFormSubmit}
              onCancel={() => {
                setShowForm(false);
                setEditingContract(null);
              }}
            />
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
};

export default Contracts;
