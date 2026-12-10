import { useRef, useState } from "react";
import { MoreHorizontal, Plus, Search } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ServiceChargeDialogs, type ChargeDialog } from "@/components/services/ServiceChargeDialogs";
import { Button } from "@/components/ui/button";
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
import type { useUrlListState } from "@/hooks/use-url-list-state";
import { supabase } from "@/integrations/supabase/client";
import { shiftMonth } from "@/lib/dashboardMonth";
import { todaySaoPaulo } from "@/lib/dateUtils";
import { formatDate, formatInteger, formatMoney } from "@/lib/format";
import { getFriendlyErrorMessage } from "@/lib/friendlyError";
import { serviceExportTable } from "@/lib/serviceExport";
import { paginate, sortRows } from "@/lib/tableState";
import {
  actionsFor, ALL_MONTHS, CHIPS, chargeKind, chargeTotals, dueHint, KIND_LABEL, listScope, matchesChip, matchesFilters, parseChip, serviceStrip, sortDefault,
  type ChargeKind, type FILTER_KEYS, type ListCharge,
} from "@/lib/serviceList";

export type ServiceUrlList = ReturnType<typeof useUrlListState<(typeof FILTER_KEYS)[number]>>;

// "A vencer" é o selo de cobrança a receber, como nas Mensalidades (decisão do PM no #118).
const TONE: Record<ChargeKind, StatusTone> = { paid: "sucesso", late: "perigo", upcoming: "informativo", cancelled: "neutro" };
const HINT = { late: "font-bold text-tone-alerta", today: "text-tone-hoje", ahead: "text-kpi-label", paid: "text-kpi-label" } as const;
const cobrancas = (n: number) => `${formatInteger(n)} ${n === 1 ? "cobrança" : "cobranças"}`;
const alunos = (n: number) => `${formatInteger(n)} ${n === 1 ? "aluno" : "alunos"}`;

/** Aba Cobranças: cartões do mês, faixa por serviço, chips, filtros, tabela com "Receber". */
export function ServiceChargesList({ rows, month, list, loading, failed, services, onNew, onRefresh }: {
  rows: ListCharge[];
  month: string;
  list: ServiceUrlList;
  loading: boolean;
  failed: boolean;
  services: { id: string; name: string }[];
  onNew: () => void;
  onRefresh: () => void;
}) {
  const { toast } = useToast();
  const { schoolId } = useSchool();
  const [receiving, setReceiving] = useState<string | null>(null);
  const [dialog, setDialog] = useState<ChargeDialog>(null);
  // Menu "…" controlado: o diálogo só abre quando o menu terminou de fechar (onCloseAutoFocus), para as opções do menu
  // não ficarem visíveis por trás da sobreposição (mesmo padrão de Contratos, #112).
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const queued = useRef<ChargeDialog>(null);
  const choose = (next: NonNullable<ChargeDialog>) => {
    queued.current = next;
    setMenuFor(null);
  };
  const openQueued = (e: Event) => {
    if (!queued.current) return;
    e.preventDefault();
    setDialog(queued.current);
    queued.current = null;
  };
  const today = todaySaoPaulo();
  const all = month === ALL_MONTHS;
  const chip = parseChip(list.filters.status);
  const search = list.filters.search ?? "";
  const servico = list.filters.servico ?? "";
  const hasFilters = Boolean(chip || search || servico);
  const setFilters = (values: Partial<Record<(typeof FILTER_KEYS)[number], string>>) => list.setFilters({ ...values, mes: values.mes ?? month });

  const scope = listScope(rows, month).filter((c) => matchesFilters(c, { search, servico }));
  const visible = scope.filter((c) => matchesChip(c, chip, today));
  const chips = CHIPS.map((c) => ({ value: c.value, label: c.label, count: scope.filter((x) => matchesChip(x, c.value, today)).length }));

  const totals = chargeTotals(rows, month, today);
  const closed = !all && month < today.slice(0, 7);
  const inProgress = !all && month === today.slice(0, 7);
  const future = !all && month > today.slice(0, 7);
  const previous = closed ? chargeTotals(rows, shiftMonth(month, -1), today) : null;
  const strip = serviceStrip(rows, month, today);
  const kpi = { loading, error: failed };
  const pick = (value: string) => () => setFilters({ status: value });

  const handleReceive = async (c: ListCharge) => {
    try {
      setReceiving(c.id);
      // Mesmo fluxo de antes (recebida hoje, forma de pagamento mantida); "hoje" de São Paulo e zero linhas = falha.
      // Os tipos gerados do Supabase estão desatualizados em relação ao schema real (ver CLAUDE.md).
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .from("service_charges")
        .update({ status: "paid", paid_date: today, payment_method: c.payment_method || "Não informado" })
        .eq("id", c.id)
        .eq("school_id", schoolId)
        .select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("Nenhuma cobrança foi alterada");
      toast({ title: "Sucesso", description: "Cobrança marcada como paga!" });
      onRefresh();
    } catch (error) {
      toast({ title: "Erro", description: getFriendlyErrorMessage(error, "Erro ao marcar como paga"), variant: "destructive" });
    } finally {
      setReceiving(null);
    }
  };

  const columns: DataColumn<ListCharge>[] = [
    { key: "aluno", header: "Aluno", card: "title", sortValue: (c) => c.studentName, cell: (c) => c.studentName },
    { key: "servico", header: "Serviço", sortValue: (c) => c.serviceName, cell: (c) => c.serviceName },
    {
      key: "vencimento", header: "Vencimento", sortValue: (c) => c.due_date,
      cell: (c) => {
        const hint = dueHint(c, today);
        return (
          <>
            <span className="block whitespace-nowrap">{formatDate(c.due_date)}</span>
            {hint && <span className={`block text-xs ${HINT[hint.tone]}`}>{hint.text}</span>}
          </>
        );
      },
    },
    { key: "valor", header: "Valor", card: "value", align: "right", sortValue: (c) => Number(c.amount), cell: (c) => formatMoney(Number(c.amount)) },
    {
      key: "status", header: "Status", card: "status", sortValue: (c) => KIND_LABEL[chargeKind(c, today)],
      cell: (c) => {
        const kind = chargeKind(c, today);
        return <StatusBadge tone={TONE[kind]}>{KIND_LABEL[kind]}</StatusBadge>;
      },
    },
    {
      key: "acoes", header: "Ações",
      cell: (c) => {
        const kind = chargeKind(c, today);
        const acts = actionsFor(c, today);
        if (acts.length === 0) return null;
        const menuItems = acts.filter((a) => a !== "receive");
        return (
          <span className="inline-flex items-center gap-2">
            {acts.includes("receive") && (
              <Button type="button" className="h-11" variant={kind === "late" ? "default" : "outline"} disabled={receiving === c.id}
                aria-label={`Receber ${c.serviceName} de ${c.studentName}`} onClick={() => handleReceive(c)}>
                Receber
              </Button>
            )}
            {menuItems.length > 0 && (
              <DropdownMenu open={menuFor === c.id} onOpenChange={(open) => setMenuFor(open ? c.id : null)}>
                <DropdownMenuTrigger asChild>
                  <Button type="button" variant="ghost" className="h-11 w-11 p-0" aria-label={`Mais ações: ${c.serviceName} de ${c.studentName}`}>
                    <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" onCloseAutoFocus={openQueued}>
                  {menuItems.includes("edit") && <DropdownMenuItem className="min-h-11" onSelect={() => choose({ kind: "edit", charge: c })}>Editar</DropdownMenuItem>}
                  {menuItems.includes("cancel") && (
                    <DropdownMenuItem className="min-h-11 text-destructive" onSelect={() => choose({ kind: "cancel", charge: c })}>Cancelar cobrança</DropdownMenuItem>
                  )}
                  {menuItems.includes("cancel-subscription") && (
                    <DropdownMenuItem className="min-h-11 text-destructive" onSelect={() => choose({ kind: "cancel-subscription", charge: c })}>Cancelar assinatura</DropdownMenuItem>
                  )}
                  {menuItems.includes("reverse") && <DropdownMenuItem className="min-h-11" onSelect={() => choose({ kind: "reverse", charge: c })}>Estornar</DropdownMenuItem>}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </span>
        );
      },
    },
  ];

  const sorted = list.sort ? sortRows(visible, columns, list.sort) : sortDefault(visible, today);
  const page = paginate(sorted, list.page);
  const empty = !hasFilters && rows.length === 0;

  return (
    <div className="space-y-4">
      <KpiGrid columns={4} stacked>
        <KpiCard {...kpi} accent="previsto" label="Em aberto" value={formatMoney(totals.open.value)}
          hint={`${cobrancas(totals.open.count)} · ${formatMoney(totals.upcoming.value)} a vencer`} onClick={pick("em-aberto")} pressed={chip === "em-aberto"} />
        <KpiCard {...kpi} accent="pago" label="Recebido no mês" value={formatMoney(totals.received.value)}
          hint={`${formatInteger(totals.received.count)} ${totals.received.count === 1 ? "cobrança paga" : "cobranças pagas"} no mês`}
          comparison={previous ? { current: totals.received.value, previous: previous.received.value } : undefined} higherIsBetter={null}
          comparisonNote={inProgress ? "mês em andamento" : future ? "mês futuro" : undefined} onClick={pick("pagas")} pressed={chip === "pagas"} />
        <KpiCard {...kpi} accent={totals.late.count > 0 ? "atraso" : "a-vencer"} label="Vencidas" value={formatMoney(totals.late.value)}
          hint={cobrancas(totals.late.count)} hintTone={totals.late.count > 0 ? "alerta" : "neutro"} onClick={pick("atrasadas")} pressed={chip === "atrasadas"} />
        <KpiCard {...kpi} accent="atencao" label="Serviço com mais receita" value={totals.topService ? totals.topService.name : "—"}
          hint={totals.topService
            ? `${formatMoney(totals.topService.total)} cobrados · ${formatMoney(totals.topService.value)} em aberto · ${alunos(totals.topService.students)}`
            : "nenhuma cobrança no mês"}
          onClick={totals.topService ? () => setFilters({ servico: totals.topService!.key, status: "em-aberto" }) : undefined}
          pressed={!!totals.topService && servico === totals.topService.key} />
      </KpiGrid>

      {!failed && !loading && strip.length > 0 && (
        <ul className="flex gap-2 overflow-x-auto pb-1" aria-label="Serviços cobrados no mês" data-testid="service-strip">
          {strip.map((s) => (
            <li key={s.key} className="shrink-0">
              <button type="button" className="min-h-11 rounded-lg border bg-card px-3 py-2 text-left text-sm shadow-sm hover:bg-muted/50"
                aria-pressed={servico === s.key} onClick={() => setFilters({ servico: servico === s.key ? "" : s.key })}>
                <span className="block font-medium">{s.name}</span>
                <span className="block text-xs text-kpi-label">{`${formatMoney(s.value)} · ${formatInteger(s.count)} em aberto`}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {!failed && (
        <>
          <FilterChips label="Situação" chips={chips} selected={chip} hasActiveFilters={hasFilters}
            onChange={(value) => setFilters({ status: value })} onClear={() => setFilters({ status: "", search: "", servico: "" })} />

          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <div className="relative min-w-0 sm:w-72">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input className="h-11 pl-9" aria-label="Buscar aluno ou serviço" placeholder="Buscar aluno ou serviço..." value={search}
                onChange={(ev) => setFilters({ search: ev.target.value })} />
            </div>
            <Select value={servico || "all"} onValueChange={(v) => setFilters({ servico: v === "all" ? "" : v })}>
              <SelectTrigger className="h-11 sm:w-56" aria-label="Serviço">
                <SelectValue placeholder="Serviço" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos os serviços</SelectItem>
                {services.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
              </SelectContent>
            </Select>
            <div className="sm:ml-auto">
              <ExportMenu base="servicos" month={month} suffix={chip} disabled={loading || sorted.length === 0}
                table={serviceExportTable(sorted, today)} />
            </div>
          </div>

          {empty && !loading ? (
            <div className="flex flex-col items-center gap-3 rounded-md border py-8 text-center text-sm text-muted-foreground">
              <p>Nenhuma cobrança de serviço lançada ainda.</p>
              <Button type="button" className="h-11 gap-2" onClick={onNew}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Nova cobrança
              </Button>
            </div>
          ) : (
            <DataTable columns={columns} rows={page.rows} rowKey={(c) => c.id} rowName={(c) => `${c.studentName}, ${c.serviceName}`}
              sort={list.sort} onSortChange={list.setSort} loading={loading}
              emptyMessage={hasFilters ? "Nenhuma cobrança com esses filtros." : all ? "Nenhuma cobrança lançada." : "Nenhuma cobrança neste mês."} />
          )}
          {!loading && !empty && <Pager page={page.page} total={sorted.length} onPageChange={list.setPage} />}
        </>
      )}

      <ServiceChargeDialogs dialog={dialog} onClose={() => setDialog(null)}
        onDone={(message) => {
          setDialog(null);
          toast({ title: "Sucesso", description: message });
          onRefresh();
        }} />
    </div>
  );
}
