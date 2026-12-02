// SEO da landing e noindex do app. O mesmo index.html (SPA, sem pré-renderização) serve a landing e o app; o que muda
// por host é feito aqui no cliente e, no servidor, pelo vercel.json (X-Robots-Tag e robots.txt por host).
//  - Landing (classcash.com.br): canonical e título por rota pública (LANDING_PATHS). O canonical NÃO fica no
//    index.html: um valor fixo ali diria "/" também em /termos, e o Google pede que o HTML inicial não contradiga o
//    canonical definido por JavaScript.
//  - App (APP_HOSTS): meta robots noindex, além do cabeçalho X-Robots-Tag do vercel.json.
import { isAppHost, isLandingPath } from "./hostRouting";

export const LANDING_ORIGIN = "https://classcash.com.br";
export const APP_ROBOTS = "noindex, nofollow, noarchive";
export const DEFAULT_TITLE = "Class Cash | Gestão financeira para escolas";

const TITLES: Record<string, string> = {
  "/": DEFAULT_TITLE,
  "/termos": "Termos de Uso | Class Cash",
  "/privacidade": "Política de Privacidade | Class Cash",
};

/** Páginas públicas ainda sem conteúdo ("em elaboração"): fora do sitemap e com noindex até o texto existir. */
export const NOINDEX_LANDING_PATHS: readonly string[] = ["/privacidade", "/termos"];

const normalize = (pathname: string) => pathname.toLowerCase().replace(/\/+$/, "") || "/";

/** Título e canonical da página pública da landing; null fora das rotas públicas. */
export function landingPageSeo(pathname: string): { title: string; canonical: string } | null {
  if (!isLandingPath(pathname)) return null;
  const p = normalize(pathname);
  return { title: TITLES[p] ?? DEFAULT_TITLE, canonical: p === "/" ? `${LANDING_ORIGIN}/` : `${LANDING_ORIGIN}${p}` };
}

/** Meta robots do host: noindex no app; null na landing, previews e localhost (previews já têm noindex da Vercel). */
export function robotsMetaFor(hostname: string): string | null {
  return isAppHost(hostname) ? APP_ROBOTS : null;
}

/** Põe a meta robots do app no <head>, uma vez, antes do primeiro render. */
export function applyHostRobotsMeta(doc: Document, hostname: string): void {
  const content = robotsMetaFor(hostname);
  if (!content || doc.head.querySelector('meta[name="robots"]')) return;
  const m = doc.createElement("meta");
  m.name = "robots";
  m.content = content;
  doc.head.appendChild(m);
}

/** Aplica título, canonical e o noindex das páginas em elaboração; devolve a limpeza (remove ao sair da página). */
export function applyLandingPageSeo(doc: Document, pathname: string): () => void {
  const seo = landingPageSeo(pathname);
  if (!seo) return () => {};
  const previousTitle = doc.title;
  doc.title = seo.title;
  let link = doc.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!link) {
    link = doc.createElement("link");
    link.rel = "canonical";
    doc.head.appendChild(link);
  }
  link.href = seo.canonical;
  const created = link;
  // No app a meta do host (applyHostRobotsMeta) já existe: não duplica nem remove.
  let robots: HTMLMetaElement | null = null;
  if (NOINDEX_LANDING_PATHS.includes(normalize(pathname)) && !doc.head.querySelector('meta[name="robots"]')) {
    robots = doc.createElement("meta");
    robots.name = "robots";
    robots.content = "noindex";
    doc.head.appendChild(robots);
  }
  return () => {
    robots?.remove();
    created.remove();
    doc.title = previousTitle;
  };
}
