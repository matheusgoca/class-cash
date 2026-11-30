import { useEffect, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { appRedirectTarget, type LocationParts } from "@/lib/hostRouting";

/**
 * Domínio único do app: em classcash.com.br e www.classcash.com.br, qualquer rota que não seja página da LP
 * ("/", "/privacidade", "/termos") vai para https://app.classcash.com.br com o mesmo caminho, query e hash.
 * Fica fora do BrowserRouter para não montar sessão nem providers antes de sair. `location` e `replace` existem
 * só para teste; em produção valem a janela e `window.location.replace`.
 */
export function HostGate({
  children,
  location = window.location,
  replace = (url: string) => window.location.replace(url),
}: {
  children: ReactNode;
  location?: LocationParts;
  replace?: (url: string) => void;
}) {
  const target = appRedirectTarget(location);
  useEffect(() => {
    if (target) replace(target);
  }, [target, replace]);
  return target ? null : <>{children}</>;
}

/**
 * Item A: o HostGate só vê a URL da carga inicial. Uma navegação do lado do cliente (ex.: um <Navigate> para /dashboard
 * a partir de "/") deixava o app em classcash.com.br/dashboard. Este componente, dentro do BrowserRouter, repete a mesma
 * regra (`appRedirectTarget`) a cada mudança de rota. `hostname` e `replace` existem só para teste.
 */
export function HostRouteWatcher({
  hostname = window.location.hostname,
  replace = (url: string) => window.location.replace(url),
}: {
  hostname?: string;
  replace?: (url: string) => void;
}) {
  const { pathname, search, hash } = useLocation();
  const target = appRedirectTarget({ hostname, pathname, search, hash });
  useEffect(() => {
    if (target) replace(target);
  }, [target, replace]);
  return null;
}
