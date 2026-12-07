import { useState } from "react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { StatusBadge } from "@/components/base/StatusBadge";
import { useSchool } from "@/contexts/SchoolContext";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { parseLocalDate } from "@/lib/dateUtils";
import { formatMoney } from "@/lib/format";
import { getFriendlyErrorMessage } from "@/lib/friendlyError";
import { generateExpenses } from "@/lib/generateExpenses";

export interface RecurringExpenseRow {
  id: string;
  description: string;
  amount: number;
  due_day: number;
  start_date: string;
  end_date: string | null;
  active: boolean;
  category: { name: string; color: string } | null;
  className: string | null;
}

const monthYear = (d: string) => format(parseLocalDate(d), "MM/yyyy", { locale: ptBR });

/**
 * Aba Recorrentes: a mesma lista e as mesmas ações de antes (pausar/ativar e excluir o molde). Reativar gera os lançamentos
 * em atraso (generateExpenses) e avisa quantos; excluir mantém os lançamentos já criados.
 */
export function RecurringExpensesList({ rows, onChanged }: { rows: RecurringExpenseRow[]; onChanged: (expensesToo: boolean) => void }) {
  const { schoolId } = useSchool();
  const { toast } = useToast();
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const handleToggleActive = async (r: RecurringExpenseRow) => {
    try {
      // Os tipos gerados do Supabase estão desatualizados em relação ao schema real (ver CLAUDE.md).
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase as any).from("recurring_expenses").update({ active: !r.active }).eq("id", r.id).eq("school_id", schoolId);
      if (error) throw error;
      // Reativar uma recorrente pausada há muito tempo pode gerar vários meses de lançamento em atraso: avisa quantos.
      let insertedCount = 0;
      if (!r.active) {
        const result = await generateExpenses(r.id, schoolId);
        insertedCount = result.inserted;
      }
      onChanged(!r.active);
      toast({
        title: r.active ? "Despesa recorrente pausada" : "Despesa recorrente reativada",
        description:
          !r.active && insertedCount > 0
            ? `${insertedCount} lançamento${insertedCount !== 1 ? "s" : ""} gerado${insertedCount !== 1 ? "s" : ""}, incluindo os meses em atraso desde ${monthYear(r.start_date)}.`
            : undefined,
      });
    } catch (error) {
      toast({ title: "Erro", description: getFriendlyErrorMessage(error, "Erro ao atualizar despesa recorrente"), variant: "destructive" });
    }
  };

  const handleDelete = async () => {
    if (!deletingId) return;
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase as any).from("recurring_expenses").delete().eq("id", deletingId).eq("school_id", schoolId);
      if (error) throw error;
      toast({ title: "Despesa recorrente removida", description: "Os lançamentos já gerados foram mantidos." });
      setDeletingId(null);
      onChanged(false);
    } catch (error) {
      toast({ title: "Erro", description: getFriendlyErrorMessage(error, "Erro ao remover despesa recorrente"), variant: "destructive" });
    }
  };

  return (
    <Card>
      <CardContent className="pt-6">
        {rows.length === 0 ? (
          <p className="py-4 text-center text-sm text-muted-foreground">
            Nenhuma despesa recorrente cadastrada. Marque "Despesa recorrente" ao criar uma nova despesa para gerar lançamentos automaticamente todo mês.
          </p>
        ) : (
          <ul className="space-y-2" data-testid="recurring-list">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium [overflow-wrap:anywhere]">{r.description}</span>
                    {r.category && (
                      <Badge variant="outline" className="gap-1.5">
                        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: r.category.color }} aria-hidden="true" />
                        {r.category.name}
                      </Badge>
                    )}
                    {!r.active && <StatusBadge tone="neutro">Pausada</StatusBadge>}
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {formatMoney(r.amount)} · todo dia {r.due_day} · {r.className || "Escola toda"} · desde {monthYear(r.start_date)}
                    {r.end_date ? ` até ${monthYear(r.end_date)}` : ""}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <label className="flex min-h-11 items-center gap-2">
                    <span className="text-xs text-muted-foreground">{r.active ? "Ativa" : "Pausada"}</span>
                    <Switch checked={r.active} onCheckedChange={() => handleToggleActive(r)} aria-label={`${r.active ? "Pausar" : "Ativar"} ${r.description}`} />
                  </label>
                  <Button type="button" variant="ghost" className="h-11 w-11 p-0 text-destructive hover:text-destructive"
                    onClick={() => setDeletingId(r.id)} aria-label={`Excluir a recorrente ${r.description}`}>
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      {deletingId && (
        <Dialog open onOpenChange={() => setDeletingId(null)}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle>Remover despesa recorrente</DialogTitle>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">
              Isso interrompe a geração de novos lançamentos mensais. Os lançamentos já criados continuam na lista de despesas.
            </p>
            <div className="flex justify-end gap-2 pt-4">
              <Button variant="outline" className="h-11" onClick={() => setDeletingId(null)}>Cancelar</Button>
              <Button variant="destructive" className="h-11" onClick={handleDelete}>Remover</Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </Card>
  );
}
