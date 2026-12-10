// Entrada de quem está logado e ainda sem escola. A decisão é do servidor (RPC claim_my_invite).
import { supabase } from "@/integrations/supabase/client";

export type ClaimStatus = "member" | "linked" | "owner" | "conflict" | "none";

const STATUSES: ClaimStatus[] = ["member", "linked", "owner", "conflict", "none"];

/** Vincula o convite de equipe pendente (se houver). Pode ser chamada várias vezes. */
export async function claimInvite(): Promise<ClaimStatus> {
  const { data, error } = await supabase.rpc("claim_my_invite");
  if (error) throw error;
  const status = (data as { status?: string } | null)?.status as ClaimStatus;
  if (!STATUSES.includes(status)) throw new Error("Resposta inesperada ao verificar o convite.");
  return status;
}

/**
 * A senha ainda não foi definida pela pessoa. A marca é gravada ao enviar o convite; contas antigas não a têm.
 * Só decide qual tela mostrar, não libera acesso a nada.
 */
export const needsPassword = (user: { user_metadata?: Record<string, unknown> } | null | undefined): boolean =>
  user?.user_metadata?.password_pending === true;

/** Toda definição de senha limpa a marca na mesma chamada. */
export const passwordPayload = (password: string) => ({ password, data: { password_pending: false } });
