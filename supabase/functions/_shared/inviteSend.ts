// Envio do e-mail (convite ou redefinição de senha) com prazo e log. Usado pelas duas funções de convite.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { authRedirectUrl } from "./appUrl.ts";
import {
  INVITE_TIMEOUT_CODE, INVITE_TIMEOUT_MESSAGE, INVITE_TIMEOUT_MS,
  logInviteResult, logInviteStart, timeoutFetch,
} from "./inviteGuard.ts";
import { sendErrorReply, type SendResult } from "./inviteFlow.ts";

export async function sendInviteEmail(input: {
  fn: "invite-user" | "invite-school-owner";
  action: "invite" | "recovery";
  email: string;
  /** Conta já existente (caso da redefinição de senha). */
  accountId: string | null;
  data: Record<string, unknown>;
}): Promise<SendResult> {
  // Cliente dedicado com prazo de 20 s: se o SMTP do Auth pendurar, cancela a requisição e responde 504.
  const guard = timeoutFetch(INVITE_TIMEOUT_MS);
  const client = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { autoRefreshToken: false, persistSession: false }, global: { fetch: guard.fetch } },
  );
  const redirectTo = authRedirectUrl(Deno.env.get("APP_URL"));

  logInviteStart(input.fn, input.email);
  const startedAt = Date.now();
  let userId = input.accountId;
  let error: { status?: number; code?: string; name: string; message: string } | null = null;
  if (input.action === "invite") {
    const res = await client.auth.admin.inviteUserByEmail(input.email, { redirectTo, data: input.data });
    userId = res.data?.user?.id ?? userId;
    error = res.error;
  } else {
    error = (await client.auth.resetPasswordForEmail(input.email, { redirectTo })).error;
  }
  const ms = Date.now() - startedAt;

  if (guard.timedOut()) {
    logInviteResult(input.fn, { email: input.email, ok: false, status: 504, ms, timeout: true });
    return { ok: false, status: 504, body: { error: INVITE_TIMEOUT_CODE, message: INVITE_TIMEOUT_MESSAGE } };
  }
  if (error) {
    logInviteResult(input.fn, { email: input.email, ok: false, status: error.status ?? 400, ms, codigo: error.code ?? error.name });
    return { ok: false, ...sendErrorReply(error) };
  }
  logInviteResult(input.fn, { email: input.email, ok: true, status: 200, ms });
  return { ok: true, userId };
}
