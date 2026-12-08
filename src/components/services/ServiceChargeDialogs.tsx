import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useSchool } from "@/contexts/SchoolContext";
import { formatDate, formatInteger, formatMoney } from "@/lib/format";
import { getFriendlyErrorMessage } from "@/lib/friendlyError";
import {
  cancelServiceCharge, cancelSubscription, previewCancelSubscription, reverseServiceChargePayment, updateServiceCharge,
} from "@/lib/serviceChargeApi";
import type { ListCharge } from "@/lib/serviceList";

export type ChargeDialog = { kind: "edit" | "cancel" | "reverse" | "cancel-subscription"; charge: ListCharge } | null;

const cobrancas = (n: number) => `${formatInteger(n)} ${n === 1 ? "cobrança" : "cobranças"}`;

/** Diálogos das ações da cobrança. Erro fica dentro do diálogo; só fecha quando a ação dá certo (e aí chama onDone). */
export function ServiceChargeDialogs({ dialog, onClose, onDone }: { dialog: ChargeDialog; onClose: () => void; onDone: (message: string) => void }) {
  const { schoolId } = useSchool();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [amount, setAmount] = useState(0);
  const [dueDate, setDueDate] = useState("");
  const [description, setDescription] = useState("");
  const [preview, setPreview] = useState<{ charges: number; total: number } | null>(null);

  const c = dialog?.charge ?? null;
  const kind = dialog?.kind ?? null;

  useEffect(() => {
    setError(null);
    setSaving(false);
    setPreview(null);
    if (!c || !kind) return;
    setAmount(Number(c.amount));
    setDueDate(c.due_date);
    setDescription(c.description ?? "");
    if (kind === "cancel-subscription" && c.student_service_id && schoolId) {
      previewCancelSubscription(schoolId, c.student_service_id)
        .then(setPreview)
        .catch((e) => setError(getFriendlyErrorMessage(e, "Não foi possível calcular as cobranças da assinatura.")));
    }
  }, [c, kind, schoolId]);

  if (!c || !kind || !schoolId) return null;

  const run = async (action: () => Promise<string>) => {
    setSaving(true);
    setError(null);
    try {
      const message = await action();
      onDone(message);
    } catch (e) {
      setError(getFriendlyErrorMessage(e, "Não foi possível concluir. Tente de novo."));
    } finally {
      setSaving(false);
    }
  };

  const who = `${c.serviceName} de ${c.studentName}`;
  const errorBox = error && (
    <p role="alert" className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive" data-testid="dialog-error">
      {error}
    </p>
  );
  const footer = (confirm: string, onConfirm: () => void, destructive: boolean, disabled = false) => (
    <DialogFooter className="gap-2 sm:gap-0">
      <Button type="button" variant="outline" className="h-11" onClick={onClose} disabled={saving} autoFocus={kind !== "edit"}>
        Voltar
      </Button>
      <Button type="button" className="h-11" variant={destructive ? "destructive" : "default"} onClick={onConfirm} disabled={saving || disabled}>
        {saving ? "Salvando..." : confirm}
      </Button>
    </DialogFooter>
  );

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="max-w-md" data-testid={`dialog-${kind}`}>
        {kind === "edit" && (
          <>
            <DialogHeader>
              <DialogTitle>Editar cobrança</DialogTitle>
              <DialogDescription>{`${who}. O serviço e o aluno não mudam.`}</DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="svc-amount">Valor</Label>
                <CurrencyInput id="svc-amount" value={amount} onChange={(v) => setAmount(v ?? 0)} className="h-11" autoFocus />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="svc-due">Vencimento</Label>
                <Input id="svc-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="h-11" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="svc-desc">Observação</Label>
                <Input id="svc-desc" value={description} maxLength={200} onChange={(e) => setDescription(e.target.value)} className="h-11" />
              </div>
              {errorBox}
            </div>
            {footer("Salvar", () => {
              if (!(amount > 0)) return setError("O valor precisa ser maior que zero.");
              if (!dueDate) return setError("Informe a data de vencimento.");
              run(async () => {
                await updateServiceCharge(schoolId, c.id, { amount, dueDate, description: description.trim() || null });
                return "Cobrança atualizada.";
              });
            }, false)}
          </>
        )}

        {kind === "cancel" && (
          <>
            <DialogHeader>
              <DialogTitle>Cancelar esta cobrança?</DialogTitle>
              <DialogDescription>{`${who}, ${formatMoney(Number(c.amount))}, vencimento ${formatDate(c.due_date)}. Ela deixa de contar como em aberto.`}</DialogDescription>
            </DialogHeader>
            {errorBox}
            {footer("Cancelar cobrança", () => run(async () => {
              await cancelServiceCharge(schoolId, c.id);
              return "Cobrança cancelada.";
            }), true)}
          </>
        )}

        {kind === "reverse" && (
          <>
            <DialogHeader>
              <DialogTitle>Estornar o pagamento?</DialogTitle>
              <DialogDescription>
                {`${who}, ${formatMoney(Number(c.amount))}${c.paid_date ? `, paga em ${formatDate(c.paid_date)}` : ""}. O valor sai do Recebido do mês e a cobrança volta a ficar em aberto.`}
              </DialogDescription>
            </DialogHeader>
            {errorBox}
            {footer("Estornar", () => run(async () => {
              await reverseServiceChargePayment(schoolId, c.id);
              return "Pagamento estornado. A cobrança voltou a ficar em aberto.";
            }), true)}
          </>
        )}

        {kind === "cancel-subscription" && (
          <>
            <DialogHeader>
              <DialogTitle>Cancelar a assinatura?</DialogTitle>
              <DialogDescription>{`${c.serviceName} de ${c.studentName}.`}</DialogDescription>
            </DialogHeader>
            <p className="text-sm" data-testid="subscription-preview">
              {preview === null && !error
                ? "Calculando as cobranças..."
                : preview
                  ? preview.charges > 0
                    ? `${cobrancas(preview.charges)} não ${preview.charges === 1 ? "paga" : "pagas"}, de hoje em diante, ${preview.charges === 1 ? "será cancelada" : "serão canceladas"} (total de ${formatMoney(preview.total)}). As vencidas e as pagas permanecem.`
                    : "Nenhuma cobrança futura em aberto será cancelada. As vencidas e as pagas permanecem."
                  : null}
            </p>
            {errorBox}
            {footer("Cancelar assinatura", () => run(async () => {
              const r = await cancelSubscription(schoolId, c.student_service_id!);
              return `Assinatura cancelada. ${cobrancas(r.charges)} ${r.charges === 1 ? "cancelada" : "canceladas"}.`;
            }), true, preview === null)}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
