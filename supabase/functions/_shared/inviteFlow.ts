// Regras de envio e reenvio de convite, sem imports de Deno/Supabase para poder ser testado.

export const normalizeEmail = (email: string): string => email.trim().toLowerCase();

export interface PendingInvite {
  id: string;
  email: string;
  role: string;
  school_id: string | null;
  pending_school_name?: string | null;
  pending_school_segments?: unknown;
  pending_school_plan?: string | null;
}

/** Onde o convite vale: equipe de uma escola, ou dono de escola nova. */
export type InviteScope = { kind: "staff"; schoolId: string } | { kind: "owner" };

export interface AccountState {
  id: string;
  /** E-mail confirmado: a pessoa já abriu um link enviado por nós. */
  confirmed: boolean;
  /** Já tem escola (vinculada ou dona) ou é master. */
  linked: boolean;
}

export type RefuseCode = "already_member" | "user_exists" | "invite_pending" | "invite_elsewhere" | "invite_not_found";

export type SendPlan =
  | { action: "invite" | "recovery" }
  | { action: "refuse"; code: RefuseCode; message: string };

const MESSAGES: Record<RefuseCode, string> = {
  already_member: "Este e-mail já tem acesso a uma escola no Class Cash.",
  user_exists: "Este e-mail já tem conta no Class Cash e não pode ser convidado.",
  invite_pending: "Já existe um convite pendente para este e-mail. Use Reenviar na lista de convites.",
  invite_elsewhere: "Já há um convite pendente para este e-mail em outro cadastro. Fale com o suporte.",
  invite_not_found: "Este convite não está mais pendente. Atualize a lista e convide de novo.",
};

const refuse = (code: RefuseCode): SendPlan => ({ action: "refuse", code, message: MESSAGES[code] });

export const sameScope = (invite: PendingInvite, scope: InviteScope): boolean =>
  scope.kind === "owner"
    ? invite.role === "owner" && invite.school_id === null
    : invite.role !== "owner" && invite.school_id === scope.schoolId;

export function decideSend(input: {
  account: AccountState | null;
  pending: PendingInvite[];
  scope: InviteScope;
  resend: boolean;
}): SendPlan {
  const { account, pending, scope, resend } = input;
  const mine = pending.some((i) => sameScope(i, scope));

  if (account?.linked) return refuse("already_member");
  if (resend && !mine) return refuse("invite_not_found");
  if (!resend && mine) return refuse("invite_pending");
  if (!resend && pending.length > 0) return refuse("invite_elsewhere");
  // Conta nova, ou que nunca abriu o link: o convite pode ser (re)enviado.
  if (!account || !account.confirmed) return { action: "invite" };
  // Abriu o link e não concluiu: o servidor de autenticação não reenvia convite a conta confirmada.
  if (mine) return { action: "recovery" };
  return refuse("user_exists");
}

export type SendResult =
  | { ok: true; userId: string | null }
  | { ok: false; status: number; body: Record<string, unknown> };

/** Envia primeiro; o convite só é gravado (ou renovado) se o envio der certo. */
export async function sendThenRecord(steps: {
  send: () => Promise<SendResult>;
  record: () => Promise<void>;
  mark: (userId: string) => Promise<void>;
}): Promise<SendResult> {
  const sent = await steps.send();
  if (!sent.ok) return sent;
  await steps.record();
  if (sent.userId) {
    // A marca só decide qual tela mostrar: se falhar, o convite continua valendo.
    try {
      await steps.mark(sent.userId);
    } catch (err) {
      console.error("marca de senha pendente não gravada:", (err as { message?: string })?.message ?? "erro");
    }
  }
  return sent;
}

export function sendErrorReply(error: { status?: number; message: string }): { status: number; body: Record<string, unknown> } {
  if (error.status === 429) {
    return { status: 429, body: { error: "rate_limit", message: "Muitos e-mails em pouco tempo. Aguarde um minuto e tente novamente." } };
  }
  return { status: error.status && error.status >= 400 ? error.status : 400, body: { error: error.message } };
}
