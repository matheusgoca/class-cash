// Destino de cada papel: tela inicial depois do login e para onde vai quem tenta abrir uma rota que não pode.
// Regra única, usada por ProtectedRoute, RootRoute e NotFoundRoute: o professor nunca é mandado ao Dashboard
// (ele não tem acesso) e, por isso, nunca entra em ciclo de redirecionamento.
import type { AppRole } from "@/hooks/use-role";

/** Papéis que abrem o Dashboard (o master entra pelo painel master ou ao ver uma escola). */
export const DASHBOARD_ROLES: AppRole[] = ["admin", "financial"];

export const TEACHER_HOME = "/alunos";
/** Única tela aberta a quem está logado sem papel nenhum: evita ciclo com o Dashboard. */
export const NO_ROLE_HOME = "/seguranca";

/** Tela inicial depois do login. `role` já resolvido (nulo = sem papel). */
export function homeFor(role: AppRole | null, isMasterAdmin: boolean): string {
  if (isMasterAdmin) return "/master";
  if (role === "teacher") return TEACHER_HOME;
  if (role === null) return NO_ROLE_HOME;
  return "/dashboard";
}

/** Destino de quem foi barrado numa rota. Nunca devolve uma rota que o próprio papel não consegue abrir. */
export function deniedTo(role: AppRole | null): string {
  if (role === "teacher") return TEACHER_HOME;
  if (role === null) return NO_ROLE_HOME;
  return "/dashboard";
}
