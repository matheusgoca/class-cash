// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { landingPageSeo, robotsMetaFor, applyHostRobotsMeta, applyLandingPageSeo, APP_ROBOTS, DEFAULT_TITLE } from "./seo";

afterEach(() => {
  document.head.innerHTML = "";
  document.title = "";
});

describe("SEO da landing por rota", () => {
  it("canonical e título das rotas públicas, sem barra final e sem maiúsculas", () => {
    expect(landingPageSeo("/")).toEqual({ title: DEFAULT_TITLE, canonical: "https://classcash.com.br/" });
    expect(landingPageSeo("/Termos/")).toEqual({ title: "Termos de Uso | Class Cash", canonical: "https://classcash.com.br/termos" });
    expect(landingPageSeo("/privacidade")?.canonical).toBe("https://classcash.com.br/privacidade");
  });
  it("fora das rotas públicas: nada", () => {
    expect(landingPageSeo("/dashboard")).toBeNull();
    expect(landingPageSeo("/auth")).toBeNull();
  });
  it("títulos com até 60 caracteres", () => {
    for (const p of ["/", "/termos", "/privacidade"]) expect(landingPageSeo(p)!.title.length).toBeLessThanOrEqual(60);
  });
  it("aplica título e canonical e limpa ao sair da página", () => {
    document.title = "antes";
    const cleanup = applyLandingPageSeo(document, "/termos");
    expect(document.title).toBe("Termos de Uso | Class Cash");
    expect(document.head.querySelectorAll('link[rel="canonical"]')).toHaveLength(1);
    expect(document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')!.href).toBe("https://classcash.com.br/termos");
    cleanup();
    expect(document.head.querySelector('link[rel="canonical"]')).toBeNull();
    expect(document.title).toBe("antes");
  });
});

describe("noindex por host", () => {
  it("só nos hosts do app", () => {
    expect(robotsMetaFor("app.classcash.com.br")).toBe(APP_ROBOTS);
    expect(robotsMetaFor("class-cash-tan.vercel.app")).toBe(APP_ROBOTS);
    expect(robotsMetaFor("classcash.com.br")).toBeNull();
    expect(robotsMetaFor("www.classcash.com.br")).toBeNull();
    expect(robotsMetaFor("class-cash-git-x-y.vercel.app")).toBeNull();
    expect(robotsMetaFor("localhost")).toBeNull();
    expect(robotsMetaFor("app.classcash.com.br.evil.com")).toBeNull();
  });
  it("põe a meta robots uma vez no app e nada na landing", () => {
    applyHostRobotsMeta(document, "app.classcash.com.br");
    applyHostRobotsMeta(document, "app.classcash.com.br");
    const metas = document.head.querySelectorAll('meta[name="robots"]');
    expect(metas).toHaveLength(1);
    expect(metas[0].getAttribute("content")).toBe("noindex, nofollow, noarchive");
    document.head.innerHTML = "";
    applyHostRobotsMeta(document, "classcash.com.br");
    expect(document.head.querySelector('meta[name="robots"]')).toBeNull();
  });
});
