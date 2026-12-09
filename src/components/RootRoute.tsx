import { useEffect } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useMasterAdmin } from "@/contexts/MasterAdminContext";
import { useRole } from "@/hooks/use-role";
import { homeFor } from "@/lib/roleHome";
import Landing from "@/pages/Landing";
import { APP_ORIGIN, isAppHost, isLandingHost } from "@/lib/hostRouting";

/**
 * Rota raiz: usuário logado vai para /master (master admin), /alunos (professor) ou /dashboard; visitante vê o login nos domínios do app
 * (app.classcash.com.br, class-cash-tan.vercel.app) e a landing page nos demais (classcash.com.br, www, previews, localhost).
 * Item A: usuário logado em classcash.com.br ou www NÃO navega para /dashboard ali (o app nesse domínio quebra o CORS
 * das Edge Functions); vai, com redirect absoluto, para a raiz do app, que decide entre /dashboard, /master e /auth.
 * `hostname` e `replace` existem só para teste; em produção valem o host da janela e `window.location.replace`.
 */
export function RootRoute({
  hostname = window.location.hostname,
  replace = (url: string) => window.location.replace(url),
}: {
  hostname?: string;
  replace?: (url: string) => void;
}) {
  const { user, loading } = useAuth();
  const { isMasterAdmin } = useMasterAdmin();
  const { role, roleResolved } = useRole();
  const leaveLanding = !loading && !!user && isLandingHost(hostname);

  useEffect(() => {
    if (leaveLanding) replace(`${APP_ORIGIN}/`);
  }, [leaveLanding, replace]);

  // Enquanto a sessão carrega não redireciona: um link com token (confirmação de e-mail) não pode perder o fragmento.
  if (loading) return null;
  if (leaveLanding) return null;
  // O destino depende do papel (professor não tem Dashboard): sem papel resolvido não redireciona, para não piscar a tela errada.
  if (user && !isMasterAdmin && !roleResolved) return null;
  if (user) return <Navigate to={homeFor(role, isMasterAdmin)} replace />;
  if (isAppHost(hostname)) return <Navigate to="/auth" replace />;
  return <Landing />;
}
