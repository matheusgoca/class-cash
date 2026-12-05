import { useState } from "react";
import { Search, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { DataTable, type DataColumn, type RowAction } from "@/components/base/DataTable";
import { FilterChips } from "@/components/base/FilterChips";
import { KpiCard } from "@/components/base/KpiCard";
import { KpiGrid } from "@/components/base/KpiGrid";
import { Pager } from "@/components/base/Pager";
import { PaymentConfirmModal, type PaymentConfirmData } from "@/components/tuitions/PaymentConfirmModal";
import { ReversePaymentDialog } from "@/components/tuitions/ReversePaymentDialog";
import { useSchool } from "@/contexts/SchoolContext";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { calculateTuitionWithPenalty, getTuitionValue } from "@/lib/calculations";
import { shiftMonth } from "@/lib/dashboardMonth";
import { formatDate, formatInteger, formatMoney } from "@/lib/format";
import { getFriendlyErrorMessage } from "@/lib/friendlyError";
import { isScholarshipTuition, SCHOLARSHIP_LABEL } from "@/lib/scholarship";
import { paginate, sortRows } from "@/lib/tableState";
import {
  actionsFor, ALL_MONTHS, dueHint, inMonth, installmentLabel, KIND_LABEL, matchesChip, monthTotals, NO_CLASS, paidShare, sortDefault, tuitionKind,
  type DueHint, type ListTuition, type TuitionKind, type UrlList,
} from "@/lib/tuitionList";
import { parseStatusParam } from "@/lib/tuitionStatusParam";

export interface TuitionData extends ListTuition {
  amount: number;
  final_amount: number;
  paid_date: string | null;
  payment_method: string | null;
  description: string;
  contract_id: string | null;
  discount_applied: number;
  penalty_amount: number;
  renegotiation_id: string | null;
  renegotiations?: {
    created_at: string;
    new_installment_amount: number;
    installments: number;
    total_renegotiated: number;
    notes: string | null;
  } | null;
}

const CHIPS = [
  { value: "", label: "Todas" },
  { value: "overdue", label: "Atrasadas" },
  { value: "pending", label: "A vencer" },
  { value: "paid", label: "Pagas" },
  { value: "renegotiated", label: "Renegociadas" },
  { value: "scholarship", label: SCHOLARSHIP_LABEL },
];

// Selos claros (todos acima de 4,5:1 nos dois temas). Sem a variante default do Badge, que pintaria o hover de verde.
const BADGE: Record<TuitionKind, string> = {
  overdue: "border-transparent bg-selo-atrasada text-selo-atrasada-texto",
  upcoming: "border-transparent bg-selo-a-vencer text-selo-a-vencer-texto",
  paid: "border-transparent bg-selo-paga text-selo-paga-texto",
  scholarship: "border-transparent bg-selo-bolsa text-selo-bolsa-texto",
  renegotiated: "border-transparent bg-selo-renegociada text-selo-renegociada-texto",
  cancelled: "",
};

const DUE_HINT: Record<DueHint["tone"], string> = {
  late: "font-bold text-tone-alerta",
  today: "text-tone-hoje",
  ahead: "text-kpi-label",
};

const mensalidades = (n: number) => `${formatInteger(n)} ${n === 1 ? "mensalidade" : "mensalidades"}`;

function DueDate({ tuition, today }: { tuition: TuitionData; today: string }) {
  const hint = dueHint(tuition, today);
  return (
    <>
      <span className="block">{formatDate(tuition.due_date)}</span>
      {hint && <span className={`block text-xs ${DUE_HINT[hint.tone]}`}>{hint.text}</span>}
    </>
  );
}

function StatusBadge({ tuition, today }: { tuition: TuitionData; today: string }) {
  const kind = tuitionKind(tuition, today);
  const badge = (
    <Badge variant={kind === "cancelled" ? "secondary" : "outline"} className={BADGE[kind]}>
      {KIND_LABEL[kind]}
    </Badge>
  );
  const r = tuition.renegotiations;
  if (kind !== "renegotiated" || !r) return badge;
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <span tabIndex={0}>{badge}</span>
        </TooltipTrigger>
        <TooltipContent className="max-w-xs space-y-1 text-xs">
          <p className="font-semibold">Renegociação em {formatDate(r.created_at)}</p>
          <p>{r.installments}x de {formatMoney(r.new_installment_amount)} = {formatMoney(r.total_renegotiated)}</p>
          {r.notes && <p className="text-muted-foreground">{r.notes}</p>}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

/** Aba Mensalidades: cartões do mês, chips, filtros, tabela e as ações de baixa, estorno e edição. */
export function TuitionsList({ rows, month, today, list, loading, failed, onEdit, onRefresh }: {
  rows: TuitionData[];
  month: string;
  today: string;
  list: UrlList;
  loading: boolean;
  /** O aviso e o "Tentar de novo" são da tela; aqui só os cartões dizem "Não carregou". */
  failed: boolean;
  onEdit: (tuition: TuitionData) => void;
  onRefresh: () => void;
}) {
  const { toast } = useToast();
  const { schoolId } = useSchool();
  const [receiving, setReceiving] = useState<TuitionData | null>(null);
  const [reversing, setReversing] = useState<TuitionData | null>(null);
  const [reverseLoading, setReverseLoading] = useState(false);

  const all = month === ALL_MONTHS;
  const status = parseStatusParam(list.filters.status ?? null);
  const chip = status === "all" ? "" : status;
  const search = list.filters.search ?? "";
  const classFilter = list.filters.turma ?? "";
  const studentFilter = list.filters.aluno ?? "";
  const hasFilters = Boolean(chip || search || classFilter || studentFilter);
  // Toda mudança grava o mês junto: sem ele, a URL com status ou busca é lida como link antigo (todos os meses).
  const setFilters = (values: Parameters<UrlList["setFilters"]>[0]) => list.setFilters({ ...values, mes: values.mes ?? month });

  const scoped = rows.filter((t) => inMonth(t, month));
  const filtered = scoped.filter(
    (t) =>
      (!search || t.student_name.toLowerCase().includes(search.toLowerCase())) &&
      (!classFilter || (classFilter === NO_CLASS ? !t.class_id : t.class_id === classFilter)) &&
      (!studentFilter || t.student_id === studentFilter),
  );
  const visible = filtered.filter((t) => matchesChip(t, chip, today));
  const chips = CHIPS.map((c) => ({ ...c, count: filtered.filter((t) => matchesChip(t, c.value, today)).length }));

  const classes = Array.from(new Map(rows.filter((t) => t.class_id).map((t) => [t.class_id!, t.class_name ?? "Turma"])))
    .sort((a, b) => a[1].localeCompare(b[1], "pt-BR"));
  const studentName = studentFilter ? rows.find((t) => t.student_id === studentFilter)?.student_name ?? "selecionado" : "";

  const columns: DataColumn<TuitionData>[] = [
    { key: "aluno", header: "Aluno", card: "title", cell: (t) => t.student_name, sortValue: (t) => t.student_name },
    { key: "turma", header: "Turma", cell: (t) => t.class_name ?? "—", sortValue: (t) => t.class_name },
    { key: "vencimento", header: "Vencimento", cell: (t) => <DueDate tuition={t} today={today} />, sortValue: (t) => t.due_date },
    {
      key: "valor", header: "Valor", card: "value", align: "right", sortValue: (t) => getTuitionValue(t),
      cell: (t) => (
        <>
          <span className="block font-medium">{formatMoney(getTuitionValue(t))}</span>
          {t.discount_applied > 0 && (
            <span className="block text-xs font-normal text-muted-foreground">
              Base: {formatMoney(t.amount)} · Desc: {formatMoney(t.discount_applied)}
            </span>
          )}
          {t.penalty_amount > 0 && (
            <span className="block text-xs font-normal text-red-700 dark:text-red-400">Multa: {formatMoney(t.penalty_amount)}</span>
          )}
        </>
      ),
    },
    {
      key: "situacao", header: "Situação", card: "status", sortValue: (t) => KIND_LABEL[tuitionKind(t, today)],
      cell: (t) => {
        const installment = installmentLabel(t);
        if (!installment) return <StatusBadge tuition={t} today={today} />;
        return (
          <span className="inline-flex flex-wrap items-center gap-1">
            <StatusBadge tuition={t} today={today} />
            <Badge variant="outline">{installment}</Badge>
          </span>
        );
      },
    },
    {
      key: "pagamento", header: "Pagamento", sortValue: (t) => t.paid_date,
      cell: (t) =>
        t.paid_date
          ? `${formatDate(t.paid_date)} · ${isScholarshipTuition(t) ? SCHOLARSHIP_LABEL : t.payment_method || "—"}`
          : "—",
    },
  ];

  const actions = (t: TuitionData): RowAction[] =>
    actionsFor(t, today).map((a) =>
      a === "receive"
        ? // Sólido só no que está atrasado.
          { label: "Receber", primary: tuitionKind(t, today) === "overdue", outlined: true, onClick: () => setReceiving(t) }
        : a === "reverse"
          ? { label: "Estornar", onClick: () => setReversing(t) }
          : { label: "Editar", onClick: () => onEdit(t) },
    );

  const sorted = list.sort ? sortRows(visible, columns, list.sort) : sortDefault(visible, today);
  const page = paginate(sorted, list.page);

  const handleReceive = async (tuition: TuitionData, data: PaymentConfirmData) => {
    try {
      const { data: updated, error } = await supabase
        .from("tuitions")
        .update({
          status: "paid",
          paid_date: data.paid_date,
          payment_method: data.payment_method || "Não informado",
          final_amount: calculateTuitionWithPenalty(tuition.amount, tuition.discount_applied, tuition.penalty_amount),
        })
        .eq("id", tuition.id)
        .eq("school_id", schoolId!)
        .select("id");
      if (error) throw error;
      // Sem permissão o RLS não devolve erro, só zero linhas.
      if (!updated?.length) throw new Error("Nenhuma mensalidade foi alterada");
      toast({ title: "Sucesso", description: "Mensalidade marcada como paga!" });
      setReceiving(null);
      onRefresh();
    } catch (error) {
      console.error("Error marking as paid:", error);
      toast({ title: "Erro", description: getFriendlyErrorMessage(error, "Erro ao marcar como paga"), variant: "destructive" });
    }
  };

  // Estorno de baixa (S6b, bloco D): o RPC valida papel, escola e estado; a auditoria guarda o old_data.
  const handleReverse = async (tuition: TuitionData) => {
    try {
      setReverseLoading(true);
      const { error } = await supabase.rpc("reverse_tuition_payment" as never, { p_school_id: schoolId, p_tuition_id: tuition.id } as never);
      if (error) throw error;
      toast({ title: "Baixa estornada", description: "A mensalidade voltou a ficar pendente." });
      setReversing(null);
      onRefresh();
    } catch (error) {
      console.error("Error reversing payment:", error);
      toast({ title: "Erro", description: getFriendlyErrorMessage(error, "Erro ao estornar a baixa"), variant: "destructive" });
    } finally {
      setReverseLoading(false);
    }
  };

  const totals = monthTotals(scoped);
  const previous = all ? null : monthTotals(rows.filter((t) => inMonth(t, shiftMonth(month, -1))));
  const compare = (current: number, before: number | undefined) => (before === undefined ? undefined : { current, previous: before });
  const kpi = { loading, error: failed };
  // Percentual que enganaria: mês futuro não compara nada; mês pela metade não compara Pagas nem Em atraso.
  const future = !all && month > today.slice(0, 7) ? "mês futuro" : undefined;
  const partial = future ?? (month === today.slice(0, 7) ? "mês em andamento" : undefined);
  const pick = (value: string) => () => setFilters({ status: value });

  return (
    <div className="space-y-4">
      <KpiGrid columns={4} stacked>
        <KpiCard {...kpi} accent="previsto" label="Previsto" value={formatMoney(totals.forecast)}
          hint={mensalidades(totals.counts.forecast) + (all ? " · todos os meses" : "")}
          comparison={compare(totals.forecast, previous?.forecast)} comparisonNote={future} higherIsBetter={null} onClick={pick("")} />
        <KpiCard {...kpi} accent="pago" label="Pagas" value={formatMoney(totals.paid)}
          hint={mensalidades(totals.counts.paid) + (all ? " · todos os meses" : totals.counts.paid === 1 ? " que vence no mês" : " que vencem no mês")}
          progress={paidShare(totals, month, today) ?? undefined}
          comparison={compare(totals.paid, previous?.paid)} comparisonNote={partial} onClick={pick("paid")} pressed={chip === "paid"} />
        <KpiCard {...kpi} accent="a-vencer" label="A vencer" value={formatMoney(totals.upcoming)} hint={mensalidades(totals.counts.upcoming)}
          comparison={compare(totals.upcoming, previous?.upcoming)} comparisonNote={future} higherIsBetter={null} onClick={pick("pending")} pressed={chip === "pending"} />
        <KpiCard {...kpi} accent="atraso" label={all ? "Em atraso (todos os meses)" : "Em atraso (vencidas no mês)"} value={formatMoney(totals.overdue.value)}
          hint={mensalidades(totals.overdue.count)} hintTone="alerta"
          comparison={compare(totals.overdue.value, previous?.overdue.value)} comparisonNote={partial} higherIsBetter={false}
          onClick={pick("overdue")} pressed={chip === "overdue"} />
      </KpiGrid>

      {!failed && (
        <>
          <FilterChips label="Situação" chips={chips} selected={chip} hasActiveFilters={hasFilters}
            onChange={(value) => setFilters({ status: value })}
            onClear={() => setFilters({ status: "", search: "", turma: "", aluno: "" })} />

          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <div className="relative min-w-0 sm:w-72">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input className="h-11 pl-9" aria-label="Buscar aluno" placeholder="Buscar aluno..." value={search}
                onChange={(e) => setFilters({ search: e.target.value })} />
            </div>
            <Select value={classFilter || "all"} onValueChange={(v) => setFilters({ turma: v === "all" ? "" : v })}>
              <SelectTrigger className="h-11 sm:w-56" aria-label="Turma">
                <SelectValue placeholder="Turma" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas as turmas</SelectItem>
                {classes.map(([id, name]) => <SelectItem key={id} value={id}>{name}</SelectItem>)}
                {rows.some((t) => !t.class_id) && <SelectItem value={NO_CLASS}>Sem turma</SelectItem>}
              </SelectContent>
            </Select>
            {studentFilter && (
              <Button type="button" variant="secondary" className="h-11 max-w-full" aria-label={`Remover filtro do aluno ${studentName}`}
                onClick={() => setFilters({ aluno: "" })}>
                <span className="truncate">Aluno: {studentName}</span>
                <X className="ml-2 h-4 w-4 shrink-0" aria-hidden="true" />
              </Button>
            )}
          </div>

          <DataTable columns={columns} rows={page.rows} rowKey={(t) => t.id}
            rowName={(t) => `${t.student_name}, vencimento ${formatDate(t.due_date)}`}
            actions={actions} sort={list.sort} onSortChange={list.setSort} loading={loading}
            emptyMessage={
              hasFilters ? "Nenhuma mensalidade com esses filtros." : all ? "Nenhuma mensalidade lançada." : "Nenhuma mensalidade neste mês."
            } />
          {!loading && <Pager page={page.page} total={sorted.length} onPageChange={list.setPage} />}
        </>
      )}

      {reversing && reversing.paid_date && (
        <ReversePaymentDialog
          studentName={reversing.student_name}
          description={reversing.description}
          paidDate={reversing.paid_date}
          finalAmount={reversing.final_amount}
          amount={reversing.amount}
          loading={reverseLoading}
          onConfirm={() => handleReverse(reversing)}
          onCancel={() => setReversing(null)}
        />
      )}

      {receiving && (
        <PaymentConfirmModal
          studentName={receiving.student_name}
          description={receiving.description}
          amount={calculateTuitionWithPenalty(receiving.amount, receiving.discount_applied, receiving.penalty_amount)}
          onConfirm={(data) => handleReceive(receiving, data)}
          onCancel={() => setReceiving(null)}
        />
      )}
    </div>
  );
}
