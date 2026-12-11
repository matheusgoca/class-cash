// Segundo fator nas funções administrativas. Sem imports de Deno/Supabase para poder ser testado no Vitest.

/** Texto que as telas mostram quando a sessão precisa do segundo fator. */
export const SECOND_FACTOR_MESSAGE =
  "Confirme seu segundo fator para continuar. Se ainda não ativou a verificação em duas etapas, ative em Segurança.";

/** A conta master sempre precisa; as demais, quando a escola exige 2FA. */
export function needsSecondFactor(i: { callerIsMaster: boolean; schoolRequires2fa: boolean; callerAal: string }): boolean {
  return (i.callerIsMaster || i.schoolRequires2fa) && i.callerAal !== "aal2";
}

/** Lê o claim `aal` do payload do JWT (sem validar assinatura: o token já passou por auth.getUser). */
export function jwtAal(token: string): string {
  try {
    const payload = token.split(".")[1];
    if (!payload) return "aal1";
    const json = atob(payload.replace(/-/g, "+").replace(/_/g, "/"));
    const aal = JSON.parse(json)?.aal;
    return typeof aal === "string" ? aal : "aal1";
  } catch {
    return "aal1";
  }
}
