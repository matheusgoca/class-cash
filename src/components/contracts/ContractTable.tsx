import { useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { StatusBadge, type StatusTone } from "@/components/base/StatusBadge";
import { DataTable, type DataColumn } from "@/components/base/DataTable";
import { SCHOLARSHIP_LABEL } from "@/lib/scholarship";
import { fetchOverlappingContract, overlapMessage } from "@/lib/contractOverlap";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { MoreHorizontal, Edit, Pause, Play, X, Loader2, Receipt } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { generateTuitions } from "@/lib/generateTuitions";
import { getFriendlyErrorMessage } from "@/lib/friendlyError";
import { useSchool } from "@/contexts/SchoolContext";
import { todaySaoPaulo } from "@/lib/dateUtils";
import { formatDate, formatMoney } from "@/lib/format";
import type { SortState } from "@/lib/tableState";
import {
  actionsFor, contractKind, finalAmount, isScholarshipContract, KIND_LABEL, periodHint, SORT_VALUES, toListContract,
  type ContractData, type ContractKind,
} from "@/lib/contractList";

export type { ContractData };

const TONE: Record<ContractKind, StatusTone> = {
  vigente: "sucesso",
  agendado: "informativo",
  encerrado: "neutro",
  suspenso: "atencao",
  cancelado: "neutro",
};

// Ações que pedem confirmação, com o efeito de cada uma sobre as mensalidades.
const CONFIRMATIONS = {
  cancelled: {
    title: "Cancelar contrato?",
    effect: "As mensalidades pendentes com vencimento futuro deste contrato serão canceladas. As atrasadas e as parcelas de renegociação permanecem.",
    action: "Cancelar contrato",
  },
  suspended: {
    title: "Suspender contrato?",
    effect: "A suspensão não altera as mensalidades deste contrato.",
    action: "Suspender contrato",
  },
  active: {
    title: "Reativar contrato?",
    effect: "O contrato volta a ficar ativo e as mensalidades não mudam. Para criar as que faltam, use \"Gerar mensalidades\" no menu.",
    action: "Reativar contrato",
  },
} as const;

interface ContractTableProps {
  data: ContractData[];
  loading: boolean;
  onEdit: (contract: ContractData) => void;
  onRefresh: () => void;
  /** 'YYYY-MM-DD' de São Paulo; padrão: hoje. */
  today?: string;
  sort?: SortState | null;
  onSortChange?: (sort: SortState | null) => void;
  emptyMessage?: string;
}

/** Tabela de contratos (a página filtra, ordena e pagina): selo pelo estado derivado e menu "…" com as ações válidas. */
export function ContractTable({ data, loading, onEdit, onRefresh, today = todaySaoPaulo(), sort = null, onSortChange, emptyMessage }: ContractTableProps) {
  const { toast } = useToast();
  const { schoolId } = useSchool();
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [pending, setPending] = useState<{ contract: ContractData; status: keyof typeof CONFIRMATIONS } | null>(null);
  // Menu controlado: a ação com confirmação fecha o menu e o diálogo só abre quando o menu terminou de sair da tela
  // (onCloseAutoFocus, depois da animação), para as opções do menu não ficarem visíveis por trás da sobreposição.
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const queued = useRef<{ contract: ContractData; status: keyof typeof CONFIRMATIONS } | null>(null);
  const confirm = (contract: ContractData, status: keyof typeof CONFIRMATIONS) => {
    queued.current = { contract, status };
    setMenuFor(null);
  };
  const openQueued = (e: Event) => {
    if (!queued.current) return;
    e.preventDefault(); // o foco vai para o diálogo, não de volta ao botão "…"
    setPending(queued.current);
    queued.current = null;
  };

  const handleStatusChange = async (contract: ContractData, newStatus: "active" | "suspended" | "cancelled") => {
    try {
      setActionLoading(contract.id);
      // Bloco C2: reativar (suspenso para ativo) revalida a sobreposição com outro contrato ativo do mesmo aluno.
      if (newStatus === "active") {
        const clash = await fetchOverlappingContract(supabase, schoolId, {
          student_id: contract.student_id, start_date: contract.start_date, end_date: contract.end_date, excludeId: contract.id,
        });
        if (clash) {
          toast({ title: "Não foi possível reativar", description: overlapMessage(clash), variant: "destructive" });
          return;
        }
      }
      let description = `Contrato ${newStatus === "active" ? "reativado" : "suspenso"} com sucesso`;
      if (newStatus === "cancelled") {
        // RPC transacional: contrato e mensalidades futuras pendentes mudam juntos, ou nada muda.
        const { data: result, error } = await supabase.rpc("cancel_contract" as never, { p_school_id: schoolId, p_contract_id: contract.id } as never);
        if (error) throw error;
        const n = (result as { cancelled_tuitions: number } | null)?.cancelled_tuitions ?? 0;
        description = `Contrato cancelado. ${n === 1 ? "1 mensalidade futura cancelada" : `${n} mensalidades futuras canceladas`}.`;
      } else {
        // Um só UPDATE do status (atômico); suspender não mexe nas mensalidades.
        const { error } = await supabase.from("contracts").update({ status: newStatus }).eq("id", contract.id).eq("school_id", schoolId);
        if (error) throw error;
      }
      toast({ title: "Sucesso", description });
      onRefresh();
    } catch (error) {
      console.error("Error updating contract status:", error);
      toast({ title: "Erro", description: getFriendlyErrorMessage(error, "Erro ao alterar status do contrato"), variant: "destructive" });
    } finally {
      setActionLoading(null);
    }
  };

  const handleGenerateTuitions = async (contractId: string) => {
    try {
      setActionLoading(contractId);
      const result = await generateTuitions(contractId);
      if (result.error) {
        toast({ title: "Erro", description: getFriendlyErrorMessage(new Error(result.error), "Erro ao gerar mensalidades"), variant: "destructive" });
        return;
      }
      toast({
        title: "Sucesso",
        description:
          result.inserted > 0
            ? `${result.inserted} mensalidade${result.inserted !== 1 ? "s" : ""} gerada${result.inserted !== 1 ? "s" : ""}.`
            : "As mensalidades deste contrato já estavam todas geradas.",
      });
    } catch (error) {
      console.error("Error generating tuitions:", error);
      toast({ title: "Erro", description: getFriendlyErrorMessage(error, "Erro ao gerar mensalidades"), variant: "destructive" });
    } finally {
      setActionLoading(null);
    }
  };

  const rows = data.map((raw) => ({ raw, c: toListContract(raw) }));
  type Row = (typeof rows)[number];

  const menu = ({ raw, c }: Row) => {
    const name = c.student_name;
    const acts = actionsFor(c, today);
    return (
      <DropdownMenu open={menuFor === raw.id} onOpenChange={(open) => setMenuFor(open ? raw.id : null)}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" className="h-11 w-11 p-0" aria-label={`Ações do contrato de ${name}`}>
            {actionLoading === raw.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <MoreHorizontal className="h-4 w-4" />}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" onCloseAutoFocus={openQueued}>
          {acts.includes("edit") && (
            <DropdownMenuItem className="min-h-11" onClick={() => onEdit(raw)}>
              <Edit className="mr-2 h-4 w-4" />
              Editar
            </DropdownMenuItem>
          )}
          {acts.includes("generate") && (
            <DropdownMenuItem className="min-h-11" onClick={() => handleGenerateTuitions(raw.id)}>
              <Receipt className="mr-2 h-4 w-4" />
              Gerar mensalidades
            </DropdownMenuItem>
          )}
          {acts.includes("suspend") && (
            <DropdownMenuItem className="min-h-11" onSelect={() => confirm(raw, "suspended")}>
              <Pause className="mr-2 h-4 w-4" />
              Suspender
            </DropdownMenuItem>
          )}
          {acts.includes("reactivate") && (
            <DropdownMenuItem className="min-h-11" onSelect={() => confirm(raw, "active")}>
              <Play className="mr-2 h-4 w-4" />
              Reativar
            </DropdownMenuItem>
          )}
          {acts.includes("cancel") && (
            <DropdownMenuItem className="min-h-11 text-destructive" onSelect={() => confirm(raw, "cancelled")}>
              <X className="mr-2 h-4 w-4" />
              Cancelar
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  };

  const columns: DataColumn<Row>[] = [
    { key: "aluno", header: "Aluno", card: "title", cell: ({ c }) => c.student_name, sortValue: ({ c }) => SORT_VALUES.aluno(c) },
    { key: "turma", header: "Turma", cell: ({ c }) => c.class_name ?? "Sem turma", sortValue: ({ c }) => SORT_VALUES.turma(c) },
    { key: "base", header: "Valor base", align: "right", cell: ({ c }) => formatMoney(c.monthly_amount), sortValue: ({ c }) => SORT_VALUES.base(c) },
    {
      key: "desconto", header: "Desconto", sortValue: ({ c }) => SORT_VALUES.desconto(c),
      cell: ({ c }) => (
        <span className="inline-flex flex-wrap items-center gap-2">
          {`${c.discount.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`}
          {isScholarshipContract(c) && <StatusBadge tone="bolsa">{SCHOLARSHIP_LABEL}</StatusBadge>}
        </span>
      ),
    },
    {
      key: "final", header: "Valor final", card: "value", align: "right", sortValue: ({ c }) => SORT_VALUES.final(c),
      cell: ({ c }) => <span className="font-medium">{formatMoney(finalAmount(c))}</span>,
    },
    {
      key: "fim", header: "Período", sortValue: ({ c }) => SORT_VALUES.fim(c),
      cell: ({ c }) => {
        const hint = periodHint(c, today);
        return (
          <span className="block text-sm">
            <span className="block whitespace-nowrap">{`${formatDate(c.start_date)} a ${formatDate(c.end_date)}`}</span>
            {hint && <span className="block text-xs text-kpi-label">{hint}</span>}
          </span>
        );
      },
    },
    {
      key: "status", header: "Status", card: "status", sortValue: ({ c }) => KIND_LABEL[contractKind(c, today)],
      cell: ({ c }) => {
        const kind = contractKind(c, today);
        return <StatusBadge tone={TONE[kind]}>{KIND_LABEL[kind]}</StatusBadge>;
      },
    },
    { key: "acoes", header: "Ações", cell: menu },
  ];

  return (
    <>
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={({ raw }) => raw.id}
        rowName={({ c }) => c.student_name}
        sort={sort}
        onSortChange={onSortChange}
        loading={loading}
        emptyMessage={emptyMessage ?? "Nenhum contrato encontrado."}
      />

      <AlertDialog open={pending !== null} onOpenChange={(open) => { if (!open) setPending(null); }}>
        {pending && (
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{CONFIRMATIONS[pending.status].title}</AlertDialogTitle>
              <AlertDialogDescription>
                Contrato de {toListContract(pending.contract).student_name}. {CONFIRMATIONS[pending.status].effect}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel className="h-11">Voltar</AlertDialogCancel>
              <AlertDialogAction className="h-11" onClick={() => handleStatusChange(pending.contract, pending.status)}>
                {CONFIRMATIONS[pending.status].action}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        )}
      </AlertDialog>
    </>
  );
}
