// Chip "Hoje" (Contratos): texto --tone-positivo sobre --chip-hoje, nos dois temas, com pelo menos 4,5:1.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contrastRatio } from "@/lib/classHealthColors";

const css = readFileSync("src/index.css", "utf-8");
const dark = css.indexOf(".dark {");
const THEMES = { claro: css.slice(0, dark), escuro: css.slice(dark) };

function hex(theme: keyof typeof THEMES, token: string): string {
  const m = new RegExp(`--${token}:\\s*([\\d.]+)\\s+([\\d.]+)%\\s+([\\d.]+)%`).exec(THEMES[theme]);
  if (!m) throw new Error(`token --${token} ausente no tema ${theme}`);
  const [h, s, l] = [Number(m[1]), Number(m[2]) / 100, Number(m[3]) / 100];
  const channel = (n: number) => {
    const k = (n + h / 30) % 12;
    const v = l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(v * 255).toString(16).padStart(2, "0");
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`.toUpperCase();
}

describe("chip Hoje: contraste", () => {
  it("claro usa as cores do mockup", () => {
    expect(hex("claro", "chip-hoje")).toBe("#E3F1EA");
    expect(hex("claro", "tone-positivo")).toBe("#1F5A47");
  });
  for (const theme of ["claro", "escuro"] as const) {
    it(`${theme}: pelo menos 4,5:1`, () => {
      expect(contrastRatio(hex(theme, "chip-hoje"), hex(theme, "tone-positivo"))).toBeGreaterThanOrEqual(4.5);
    });
  }
  it("barra da Rematrícula: as cores do mockup no claro", () => {
    expect([hex("claro", "progresso-trilho"), hex("claro", "progresso-barra")]).toEqual(["#DDE3E0", "#2F6B5F"]);
  });
});
