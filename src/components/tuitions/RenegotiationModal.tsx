import { useState, useEffect } from "react";
import { format } from "date-fns";
import { MAX_INSTALLMENTS, MAX_INSTALLMENT_AMOUNT, parseRenegotiation, renegotiationErrors, sumPenalties } from "@/lib/renegotiation";
import { ptBR } from "date-fns/locale";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { todaySaoPaulo } from "@/lib/dateUtils";
import { isTuitionLate } from "@/lib/delinquency";
import { getFriendlyErrorMessage } from "@/lib/friendlyError";
import { getTuitionValue } from "@/lib/calculations";
import { RENEGOTIATE_BUTTON } from '@/lib/actionStyles';

interface OverdueTuition {
  id: string;
  amount: number;
  final_amount: number | null;
  penalty_amount: number | null;
  due_date: string;
  contract_id: string | null;
}

interface RenegotiationModalProps {
  studentId: string;
  studentName: string;
  schoolId: string;
  onSuccess: () => void;
  onClose: () => void;
}

export function RenegotiationModal({
  studentId,
  studentName,
  schoolId,
  onSuccess,
  onClose,
}: RenegotiationModalProps) {
  const { toast } = useToast();
  const { user } = useAuth();

  const [overdueTuitions, setOverdueTuitions] = useState<OverdueTuition[]>([]);
  const [loadingTuitions, setLoadingTuitions] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const today = todaySaoPaulo();
  const [newInstallmentAmount, setNewInstallmentAmount] = useState("");
  const [installments, setInstallments] = useState("1");
  const [firstDueDate, setFirstDueDate] = useState(today);
  const [notes, setNotes] = useState("");
  // Os erros só aparecem depois que a pessoa mexe no acordo ou tenta confirmar.
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    fetchOverdueTuitions();
  }, [studentId, schoolId]);

  const fetchOverdueTuitions = async () => {
    setLoadingTuitions(true);
    // Busca tanto status='overdue' (gravado no banco) quanto
    // status='pending' com due_date no passado (calculado em runtime)
    const { data, error } = await supabase
      .from("tuitions")
      .select("id, amount, final_amount, penalty_amount, due_date, contract_id, status")
      .eq("student_id", studentId)
      .eq("school_id", schoolId)
      .in("status", ["pending", "overdue"])
      .order("due_date");

    if (error) {
      toast({ title: "Erro", description: "Não foi possível carregar mensalidades em atraso.", variant: "destructive" });
    } else {
      // Mesma regra de "mensalidade atrasada" das outras telas.
      const overdue = (data || []).filter((t) => isTuitionLate(t, today));
      setOverdueTuitions(overdue);
    }
    setLoadingTuitions(false);
  };

  const originalAmount = overdueTuitions.reduce(
    (sum, t) => sum + getTuitionValue(t),
    0
  );

  const { amount: parsedInstallmentAmount, installments: parsedInstallments } = parseRenegotiation(newInstallmentAmount, installments);
  const totalRenegotiated = parsedInstallmentAmount * parsedInstallments;
  const penalties = sumPenalties(overdueTuitions);

  const formatCurrency = (v: number) =>
    new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number.isFinite(Number(v)) ? v : 0);

  const errors = renegotiationErrors({ amount: newInstallmentAmount, installments, firstDueDate, debt: originalAmount, today });

  const showErrors = touched && errors.length > 0;

  const handleSubmit = async () => {
    setTouched(true);
    if (errors.length > 0 || overdueTuitions.length === 0) return;
    setSubmitting(true);

    try {
      // Tudo isso roda atomicamente numa função no banco (renegotiate_tuitions)
      // — insere a renegociação, cancela as mensalidades atrasadas (revalidando
      // que ainda estão pending/overdue) e gera as novas parcelas, tudo ou nada.
      const { error } = await supabase.rpc("renegotiate_tuitions", {
        p_student_id: studentId,
        p_school_id: schoolId,
        p_tuition_ids: overdueTuitions.map((t) => t.id),
        p_new_installment_amount: parsedInstallmentAmount,
        p_installments: parsedInstallments,
        p_first_due_date: firstDueDate,
        p_notes: notes.trim() || null,
        p_created_by: user?.id ?? null,
      });

      if (error) throw error;

      toast({ title: "Renegociação registrada!", description: `${parsedInstallments} nova(s) parcela(s) gerada(s).` });
      onSuccess();
    } catch (err: any) {
      console.error("Renegotiation error:", err);
      toast({ title: "Erro", description: getFriendlyErrorMessage(err, "Erro ao registrar renegociação."), variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open onOpenChange={onClose}>
      {/* [&>button] é o X de fechar do Dialog: alvo de toque de 44 px. */}
      <DialogContent className="max-w-lg [&>button]:right-0.5 [&>button]:top-0.5 [&>button]:flex [&>button]:h-11 [&>button]:w-11 [&>button]:items-center [&>button]:justify-center">
        <DialogHeader>
          <DialogTitle>Renegociar mensalidades — {studentName}</DialogTitle>
        </DialogHeader>

        {loadingTuitions ? (
          <div className="flex justify-center py-8">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
          </div>
        ) : overdueTuitions.length === 0 ? (
          <p className="text-center py-6 text-muted-foreground">
            Nenhuma mensalidade em atraso encontrada para este aluno.
          </p>
        ) : (
          <div className="space-y-5">
            {/* Read-only summary */}
            <div className="rounded-lg bg-red-50 border border-red-200 p-4 space-y-1">
              <p className="text-sm font-medium text-red-700">Mensalidades em atraso</p>
              <p className="text-2xl font-bold text-red-600">{formatCurrency(originalAmount)}</p>
              <p className="text-xs text-red-500">
                {overdueTuitions.length} parcela{overdueTuitions.length !== 1 ? "s" : ""} ·{" "}
                mais antiga em{" "}
                {format(new Date(overdueTuitions[0].due_date + "T12:00:00"), "MMM yyyy", { locale: ptBR })}
              </p>
              {penalties > 0 && (
                <p className="text-xs font-medium text-red-700" data-testid="penalty-excluded">
                  Multa já aplicada: {formatCurrency(penalties)} — não entra no acordo.
                </p>
              )}
            </div>

            {/* Form */}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1">
                <Label htmlFor="installment-amount">Valor por parcela (R$)</Label>
                <Input
                  id="installment-amount"
                  type="number"
                  min="0.01"
                  max={MAX_INSTALLMENT_AMOUNT}
                  step="0.01"
                  placeholder="0,00"
                  value={newInstallmentAmount}
                  onChange={(e) => {
                    setTouched(true);
                    setNewInstallmentAmount(e.target.value);
                  }}
                />
                {!showErrors && <p className="text-xs text-muted-foreground">Informe o valor de cada parcela.</p>}
              </div>
              <div className="space-y-1">
                <Label htmlFor="installments">Número de parcelas</Label>
                <Input
                  id="installments"
                  type="number"
                  min="1"
                  max={MAX_INSTALLMENTS}
                  step="1"
                  value={installments}
                  onChange={(e) => {
                    setTouched(true);
                    setInstallments(e.target.value);
                  }}
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label htmlFor="first-due-date">Data da primeira parcela</Label>
              <Input
                id="first-due-date"
                type="date"
                min={today}
                value={firstDueDate}
                onChange={(e) => {
                  setTouched(true);
                  setFirstDueDate(e.target.value);
                }}
              />
            </div>

            {/* Preview */}
            {parsedInstallmentAmount > 0 && parsedInstallments >= 1 && parsedInstallments <= MAX_INSTALLMENTS && (
              <div className="rounded-lg bg-blue-50 border border-blue-200 p-3 text-sm text-blue-800">
                <span className="font-medium">
                  {parsedInstallments}x de {formatCurrency(parsedInstallmentAmount)}
                </span>{" "}
                = <span className="font-bold">{formatCurrency(totalRenegotiated)} total</span>
                {totalRenegotiated >= originalAmount && (
                  <span className="ml-2 text-green-700 font-medium">
                    (+{formatCurrency(totalRenegotiated - originalAmount)} em relação ao débito)
                  </span>
                )}
              </div>
            )}

            <div className="space-y-1">
              <Label htmlFor="notes">Observação do acordo (opcional)</Label>
              <Textarea
                id="notes"
                placeholder="Ex: Acordo verbal com responsável em 07/04/2026"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={2}
              />
            </div>

            {/* Validation errors */}
            {showErrors && (
              <ul className="text-sm text-red-600 space-y-0.5">
                {errors.map((e, i) => (
                  <li key={i}>• {e}</li>
                ))}
              </ul>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={onClose} disabled={submitting}>
                Cancelar
              </Button>
              <Button
                className={RENEGOTIATE_BUTTON}
                onClick={handleSubmit}
                disabled={submitting || showErrors}
              >
                {submitting ? "Registrando..." : "Confirmar renegociação"}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
