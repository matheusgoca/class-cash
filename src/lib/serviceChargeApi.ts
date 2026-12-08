// Ações sobre cobranças de serviço e assinaturas (PR 7b): cada uma é uma RPC atômica no banco
// (migration 20261208120000_service_charge_actions.sql). A tela confere o número de linhas devolvido: zero é erro,
// nunca sucesso. Mensagens dos códigos SVC_* e SUB_* em friendlyError.ts.
import { supabase } from "@/integrations/supabase/client";

export class NothingChangedError extends Error {
  constructor(what: string) {
    super(`Nenhuma ${what} foi alterada. Atualize a página e tente de novo.`);
    this.name = "NothingChangedError";
  }
}

// Os tipos gerados do Supabase ainda não conhecem estas RPCs.
const rpc = async (fn: string, args: Record<string, unknown>) => {
  const { data, error } = await supabase.rpc(fn as never, args as never);
  if (error) throw error;
  return (data ?? {}) as Record<string, unknown>;
};

const ensure = (n: unknown, what: string) => {
  if (!(Number(n) > 0)) throw new NothingChangedError(what);
};

export async function updateServiceCharge(schoolId: string, chargeId: string, values: { amount: number; dueDate: string; description: string | null }) {
  const r = await rpc("update_service_charge", {
    p_school_id: schoolId, p_charge_id: chargeId, p_amount: values.amount, p_due_date: values.dueDate, p_description: values.description,
  });
  ensure(r.updated, "cobrança");
}

export async function cancelServiceCharge(schoolId: string, chargeId: string) {
  const r = await rpc("cancel_service_charge", { p_school_id: schoolId, p_charge_id: chargeId });
  ensure(r.cancelled, "cobrança");
}

export async function reverseServiceChargePayment(schoolId: string, chargeId: string) {
  const r = await rpc("reverse_service_charge_payment", { p_school_id: schoolId, p_charge_id: chargeId });
  ensure(r.reversed, "cobrança");
}

/** Prévia do cancelamento de assinatura: quantas cobranças não pagas, de hoje em diante, serão canceladas e o total. */
export async function previewCancelSubscription(schoolId: string, studentServiceId: string): Promise<{ charges: number; total: number }> {
  const r = await rpc("cancel_student_service", { p_school_id: schoolId, p_student_service_id: studentServiceId, p_dry_run: true });
  return { charges: Number(r.charges ?? 0), total: Number(r.total ?? 0) };
}

export async function cancelSubscription(schoolId: string, studentServiceId: string): Promise<{ charges: number; total: number }> {
  const r = await rpc("cancel_student_service", { p_school_id: schoolId, p_student_service_id: studentServiceId, p_dry_run: false });
  ensure(r.subscription, "assinatura");
  return { charges: Number(r.charges ?? 0), total: Number(r.total ?? 0) };
}
