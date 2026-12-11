// Decisão de autorização da Edge Function reset-user-mfa, isolada e SEM imports
// de Deno/Supabase para poder ser testada no Vitest (não há Deno/Docker na
// máquina de desenvolvimento). A função só busca os dados e delega para cá.

import { needsSecondFactor, SECOND_FACTOR_MESSAGE } from "../_shared/secondFactor.ts";

export { jwtAal } from "../_shared/secondFactor.ts";

export const MASTER_SELF_RESET_MESSAGE =
  "A conta master não redefine o próprio 2FA por aqui. A recuperação é feita pelo painel do Supabase.";

export interface AuthzInput {
  callerId: string;
  targetId: string;
  /** Claim `aal` do JWT de quem chama. */
  callerAal: string;
  caller: { isMaster: boolean; schoolId: string | null; isAdminRole: boolean };
  /** null = perfil do alvo não encontrado. */
  target: { schoolId: string | null; isMaster: boolean } | null;
  /** Escola do ALVO. */
  school: { ownerUserId: string | null; require2fa: boolean } | null;
}

export type AuthzResult =
  | { ok: true; actorRole: "master" | "admin" }
  | { ok: false; status: number; error: string };

const deny = (status: number, error: string): AuthzResult => ({ ok: false, status, error });

export function authorizeMfaReset(i: AuthzInput): AuthzResult {
  if (i.callerId === i.targetId && i.caller.isMaster) return deny(403, MASTER_SELF_RESET_MESSAGE);

  if (!i.target?.schoolId) return deny(404, "Usuário não encontrado.");

  if (i.callerId === i.targetId) {
    return deny(403, "Peça a outro administrador (ou ao suporte) para redefinir o seu 2FA.");
  }

  if (i.caller.isMaster) {
    if (needsSecondFactor({ callerIsMaster: true, schoolRequires2fa: false, callerAal: i.callerAal })) {
      return deny(403, SECOND_FACTOR_MESSAGE);
    }
    return { ok: true, actorRole: "master" };
  }

  // O master do Class Cash também pode ser owner/admin de uma escola. Sem esta
  // regra, qualquer admin dela removeria o 2FA do master.
  if (i.target.isMaster) {
    return deny(403, "Apenas o suporte Class Cash pode redefinir o 2FA de uma conta master.");
  }

  const sameSchool = i.caller.schoolId === i.target.schoolId;
  const isOwner = !!i.school?.ownerUserId && i.school.ownerUserId === i.callerId;
  if (!sameSchool || (!isOwner && !i.caller.isAdminRole)) {
    return deny(403, "Apenas admins da escola podem redefinir o 2FA de um membro.");
  }

  // Se a escola exige 2FA, quem chama precisa ter provado o segundo fator na sessão atual.
  if (needsSecondFactor({ callerIsMaster: false, schoolRequires2fa: !!i.school?.require2fa, callerAal: i.callerAal })) {
    return deny(403, SECOND_FACTOR_MESSAGE);
  }

  return { ok: true, actorRole: "admin" };
}
