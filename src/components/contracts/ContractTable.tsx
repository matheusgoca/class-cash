import { useState, useMemo } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/base/StatusBadge";
import { Badge } from "@/components/ui/badge";
import { SCHOLARSHIP_LABEL } from "@/lib/scholarship";
import { fetchOverlappingContract, overlapMessage } from "@/lib/contractOverlap";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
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
import {
  MoreHorizontal,
  Edit,
  Pause,
  Play,
  X,
  Loader2,
  Search,
  Receipt,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { format, parseISO } from "date-fns";
import { generateTuitions } from "@/lib/generateTuitions";
import { getFriendlyErrorMessage } from "@/lib/friendlyError";
import { useSchool } from "@/contexts/SchoolContext";

interface ContractData {
  id: string;
  student_id: string;
  class_id: string | null;
  start_date: string;
  end_date: string;
  monthly_amount: number;
  discount: number;
  status: "active" | "suspended" | "cancelled";
  created_at: string;
  updated_at: string;
  students: {
    full_name: string;
  } | null;
  classes: {
    name: string;
  } | null;
}

interface ContractTableProps {
  data: ContractData[];
  loading: boolean;
  onEdit: (contract: ContractData) => void;
  onRefresh: () => void;
}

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
} as const;

export function ContractTable({ data, loading, onEdit, onRefresh }: ContractTableProps) {
  const { toast } = useToast();
  const { schoolId } = useSchool();
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [pending, setPending] = useState<{ contract: ContractData; status: keyof typeof CONFIRMATIONS } | null>(null);

  const filtered = useMemo(() => data.filter(c => {
    const matchesSearch = !search || (c.students?.full_name ?? '').toLowerCase().includes(search.toLowerCase());
    const matchesStatus = statusFilter === 'all' || c.status === statusFilter;
    return matchesSearch && matchesStatus;
  }), [data, search, statusFilter]);

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: "BRL",
    }).format(Number.isFinite(Number(value)) ? value : 0);
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "active":
        return <StatusBadge tone="sucesso">Ativo</StatusBadge>;
      case "suspended":
        return <Badge className="bg-warning text-warning-foreground">Suspenso</Badge>;
      case "cancelled":
        return <StatusBadge tone="neutro">Cancelado</StatusBadge>;
      default:
        return <StatusBadge tone="neutro">{status}</StatusBadge>;
    }
  };

  const handleStatusChange = async (contractId: string, newStatus: "active" | "suspended" | "cancelled") => {
    try {
      setActionLoading(contractId);
      // Bloco C2: reativar (suspenso para ativo) revalida a sobreposição com outro contrato ativo do mesmo aluno.
      if (newStatus === 'active') {
        const target = data.find((c) => c.id === contractId);
        if (target) {
          const clash = await fetchOverlappingContract(supabase, schoolId, { student_id: target.student_id, start_date: target.start_date, end_date: target.end_date, excludeId: contractId });
          if (clash) {
            toast({ title: "Não foi possível reativar", description: overlapMessage(clash), variant: "destructive" });
            return;
          }
        }
      }
      let description = `Contrato ${newStatus === 'active' ? 'ativado' : 'suspenso'} com sucesso`;
      if (newStatus === 'cancelled') {
        // RPC transacional: contrato e mensalidades futuras pendentes mudam juntos, ou nada muda.
        const { data: result, error } = await supabase.rpc('cancel_contract' as never, { p_school_id: schoolId, p_contract_id: contractId } as never);
        if (error) throw error;
        const n = (result as { cancelled_tuitions: number } | null)?.cancelled_tuitions ?? 0;
        description = `Contrato cancelado. ${n === 1 ? '1 mensalidade futura cancelada' : `${n} mensalidades futuras canceladas`}.`;
      } else {
        const { error } = await supabase
          .from('contracts')
          .update({ status: newStatus })
          .eq('id', contractId)
          .eq('school_id', schoolId);
        if (error) throw error;
      }

      toast({ title: "Sucesso", description });

      onRefresh();
    } catch (error) {
      console.error('Error updating contract status:', error);
      toast({
        title: "Erro",
        description: getFriendlyErrorMessage(error, "Erro ao alterar status do contrato"),
        variant: "destructive",
      });
    } finally {
      setActionLoading(null);
    }
  };

  const handleGenerateTuitions = async (contractId: string) => {
    try {
      setActionLoading(contractId);
      const result = await generateTuitions(contractId);

      if (result.error) {
        toast({
          title: "Erro",
          description: getFriendlyErrorMessage(new Error(result.error), "Erro ao gerar mensalidades"),
          variant: "destructive",
        });
        return;
      }

      toast({
        title: "Sucesso",
        description: result.inserted > 0
          ? `${result.inserted} mensalidade${result.inserted !== 1 ? 's' : ''} gerada${result.inserted !== 1 ? 's' : ''}.`
          : "As mensalidades deste contrato já estavam todas geradas.",
      });
    } catch (error) {
      console.error('Error generating tuitions:', error);
      toast({
        title: "Erro",
        description: getFriendlyErrorMessage(error, "Erro ao gerar mensalidades"),
        variant: "destructive",
      });
    } finally {
      setActionLoading(null);
    }
  };

  const calculateFinalAmount = (amount: number, discount: number) => {
    return amount * (1 - discount / 100);
  };

  if (loading) {
    return (
      <Card>
        <CardContent className="p-6">
          <div className="flex items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin" />
            <span className="ml-2">Carregando contratos...</span>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="p-4 border-b">
        <div className="flex flex-wrap gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Buscar aluno..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="pl-9"
            />
          </div>
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-[160px]">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os status</SelectItem>
              <SelectItem value="active">Ativo</SelectItem>
              <SelectItem value="suspended">Suspenso</SelectItem>
              <SelectItem value="cancelled">Cancelado</SelectItem>
            </SelectContent>
          </Select>
          <span className="self-center text-sm text-muted-foreground whitespace-nowrap">
            {filtered.length} contrato{filtered.length !== 1 ? 's' : ''}
          </span>
        </div>
      </CardHeader>
      <CardContent className="p-0">
        {filtered.length === 0 ? (
          <div className="text-center text-muted-foreground py-8">
            Nenhum contrato encontrado.
          </div>
        ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Aluno</TableHead>
              <TableHead>Turma</TableHead>
              <TableHead>Valor Base</TableHead>
              <TableHead>Desconto</TableHead>
              <TableHead>Valor Final</TableHead>
              <TableHead>Período</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="w-[70px]">Ações</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.map((contract) => (
              <TableRow key={contract.id}>
                <TableCell className="font-medium">
                  {contract.students?.full_name || "N/A"}
                </TableCell>
                <TableCell>
                  {contract.classes?.name || "Sem turma"}
                </TableCell>
                <TableCell>
                  {formatCurrency(contract.monthly_amount)}
                </TableCell>
                <TableCell>
                  {contract.discount}%
                  {contract.discount >= 100 && (
                    <StatusBadge tone="bolsa" className="ml-2">{SCHOLARSHIP_LABEL}</StatusBadge>
                  )}
                </TableCell>
                <TableCell className="font-medium">
                  {formatCurrency(calculateFinalAmount(contract.monthly_amount, contract.discount))}
                </TableCell>
                <TableCell>
                  <div className="text-sm">
                    <div>{format(parseISO(contract.start_date), "dd/MM/yyyy")}</div>
                    <div className="text-muted-foreground">
                      até {format(parseISO(contract.end_date), "dd/MM/yyyy")}
                    </div>
                  </div>
                </TableCell>
                <TableCell>
                  {getStatusBadge(contract.status)}
                </TableCell>
                <TableCell>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" className="h-8 w-8 p-0">
                        {actionLoading === contract.id ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <MoreHorizontal className="h-4 w-4" />
                        )}
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => onEdit(contract)}>
                        <Edit className="mr-2 h-4 w-4" />
                        Editar
                      </DropdownMenuItem>

                      {contract.status === "active" && (
                        <DropdownMenuItem onClick={() => handleGenerateTuitions(contract.id)}>
                          <Receipt className="mr-2 h-4 w-4" />
                          Gerar mensalidades
                        </DropdownMenuItem>
                      )}

                      {contract.status === "active" && (
                        <DropdownMenuItem 
                          onClick={() => setPending({ contract, status: "suspended" })}
                        >
                          <Pause className="mr-2 h-4 w-4" />
                          Suspender
                        </DropdownMenuItem>
                      )}
                      
                      {contract.status === "suspended" && (
                        <DropdownMenuItem 
                          onClick={() => handleStatusChange(contract.id, "active")}
                        >
                          <Play className="mr-2 h-4 w-4" />
                          Reativar
                        </DropdownMenuItem>
                      )}
                      
                      {contract.status !== "cancelled" && (
                        <DropdownMenuItem 
                          onClick={() => setPending({ contract, status: "cancelled" })}
                          className="text-destructive"
                        >
                          <X className="mr-2 h-4 w-4" />
                          Cancelar
                        </DropdownMenuItem>
                      )}
                      
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        )}
      </CardContent>

      <AlertDialog open={pending !== null} onOpenChange={(open) => { if (!open) setPending(null); }}>
        {pending && (
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{CONFIRMATIONS[pending.status].title}</AlertDialogTitle>
              <AlertDialogDescription>
                Contrato de {pending.contract.students?.full_name || "aluno sem nome"}. {CONFIRMATIONS[pending.status].effect}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Voltar</AlertDialogCancel>
              <AlertDialogAction onClick={() => handleStatusChange(pending.contract.id, pending.status)}>
                {CONFIRMATIONS[pending.status].action}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        )}
      </AlertDialog>
    </Card>
  );
}