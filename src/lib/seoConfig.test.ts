// Configuração estática de SEO (vercel.json, robots, sitemap, index.html) conferida contra as listas do código:
// APP_HOSTS (hosts do app) e LANDING_PATHS (rotas públicas da landing), em src/lib/hostRouting.ts.
import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { APP_HOSTS, LANDING_PATHS } from "./hostRouting";
import { APP_ROBOTS, LANDING_ORIGIN, NOINDEX_LANDING_PATHS } from "./seo";

const root = resolve(__dirname, "../..");
const read = (f: string) => readFileSync(resolve(root, f), "utf8");
type Has = { type: string; value: string }[];
const vercel = JSON.parse(read("vercel.json")) as {
  headers: { source: string; has?: Has; headers: { key: string; value: string }[] }[];
  rewrites: { source: string; has?: Has; destination: string }[];
};
const hostOf = (has?: Has) => has?.find((h) => h.type === "host")?.value;

describe("vercel.json", () => {
  it("X-Robots-Tag noindex em todas as rotas de cada host do app, e só neles", () => {
    const noindexHosts = vercel.headers
      .filter((h) => h.source === "/(.*)" && h.headers.some((x) => x.key === "X-Robots-Tag" && x.value === APP_ROBOTS))
      .map((h) => hostOf(h.has));
    expect([...noindexHosts].sort()).toEqual([...APP_HOSTS].sort());
  });
  it("robots.txt por host: app → robots-app.txt; demais → robots-landing.txt; SPA por último", () => {
    const r = vercel.rewrites;
    const appRobots = r.filter((x) => x.source === "/robots.txt" && hostOf(x.has)).map((x) => [hostOf(x.has), x.destination]);
    expect(appRobots.sort()).toEqual([...APP_HOSTS].sort().map((h) => [h, "/robots-app.txt"]));
    const generic = r.findIndex((x) => x.source === "/robots.txt" && !x.has);
    expect(r[generic].destination).toBe("/robots-landing.txt");
    // as regras por host vêm antes da genérica, e o rewrite da SPA é o último
    expect(r.findIndex((x) => x.source === "/robots.txt" && x.has)).toBeLessThan(generic);
    expect(r[r.length - 1]).toEqual({ source: "/(.*)", destination: "/index.html" });
  });
  it("não existe public/robots.txt (arquivo estático venceria o rewrite por host)", () => {
    expect(existsSync(resolve(root, "public/robots.txt"))).toBe(false);
  });
});

describe("robots e sitemap", () => {
  it("app permite rastrear (para o buscador ler o noindex)", () => {
    const app = read("public/robots-app.txt");
    expect(app).toMatch(/^Allow: \/$/m);
    expect(app).not.toMatch(/^Disallow:\s*\/\s*$/m);
  });
  it("landing permite rastrear e aponta o sitemap", () => {
    const landing = read("public/robots-landing.txt");
    expect(landing).toMatch(/^Allow: \/$/m);
    expect(landing).toContain(`Sitemap: ${LANDING_ORIGIN}/sitemap.xml`);
  });
  it("sitemap tem exatamente as rotas públicas indexáveis da landing (sem as de noindex)", () => {
    const locs = [...read("public/sitemap.xml").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    const expected = LANDING_PATHS.filter((p) => !NOINDEX_LANDING_PATHS.includes(p)).map((p) =>
      p === "/" ? `${LANDING_ORIGIN}/` : `${LANDING_ORIGIN}${p}`,
    );
    expect([...locs].sort()).toEqual([...expected].sort());
    expect(locs).toEqual([`${LANDING_ORIGIN}/`]);
  });
  it("as rotas de noindex são páginas públicas da landing", () => {
    expect([...NOINDEX_LANDING_PATHS].sort()).toEqual(["/privacidade", "/termos"]);
    for (const p of NOINDEX_LANDING_PATHS) expect(LANDING_PATHS).toContain(p);
  });
});

describe("index.html", () => {
  const html = read("index.html");
  const meta = (attr: string, name: string) => html.match(new RegExp(`<meta ${attr}="${name}" content="([^"]*)"`))?.[1];
  it("lang pt-BR, título até 60 e descrição até 155 caracteres", () => {
    expect(html).toContain('<html lang="pt-BR">');
    expect(html.match(/<title>([^<]*)<\/title>/)![1].length).toBeLessThanOrEqual(60);
    expect(meta("name", "description")!.length).toBeLessThanOrEqual(155);
  });
  it("sem canonical fixo (é por rota, em seo.ts) e sem meta robots fixa (o HTML é compartilhado com o app)", () => {
    expect(html).not.toMatch(/rel="canonical"/);
    expect(html).not.toMatch(/<meta name="robots"/);
  });
  it("título e descrição aprovados, iguais no HTML, no Open Graph e no Twitter", () => {
    const title = "Class Cash | Gestão financeira para escolas";
    const description =
      "Saiba quanto sua escola ganha, turma por turma: mensalidades, inadimplência, salários e despesas num só lugar.";
    expect(html).toContain(`<title>${title}</title>`);
    expect([meta("property", "og:title"), meta("name", "twitter:title")]).toEqual([title, title]);
    expect([meta("name", "description"), meta("property", "og:description"), meta("name", "twitter:description")]).toEqual(
      [description, description, description],
    );
  });
  it("Open Graph completo, com a imagem social de 1200×630", () => {
    expect(meta("property", "og:url")).toBe(`${LANDING_ORIGIN}/`);
    expect(meta("property", "og:locale")).toBe("pt_BR");
    expect(meta("property", "og:type")).toBe("website");
    expect(meta("property", "og:image")).toBe(`${LANDING_ORIGIN}/og-image.png`);
    expect([meta("property", "og:image:width"), meta("property", "og:image:height")]).toEqual(["1200", "630"]);
    expect(meta("name", "twitter:card")).toBe("summary_large_image");
    expect(existsSync(resolve(root, "public/og-image.png"))).toBe(true);
  });
  it("JSON-LD com Organization e SoftwareApplication, sem preço, oferta, nota ou avaliação", () => {
    const raw = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1];
    const ld = JSON.parse(raw);
    const types = ld["@graph"].map((n: { "@type": string }) => n["@type"]);
    expect(types).toEqual(["Organization", "SoftwareApplication"]);
    const app = ld["@graph"][1];
    expect(app.applicationCategory).toBe("BusinessApplication");
    expect(app.inLanguage).toBe("pt-BR");
    expect(raw).not.toMatch(/offers|aggregateRating|review|price/i);
  });
});
