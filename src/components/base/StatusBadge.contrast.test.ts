// Contraste dos selos, lido dos tokens do index.css (claro e escuro): falha se algum par ficar abaixo de 4,5:1.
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

const TOKENS = ["atrasada", "a-vencer", "paga", "atencao", "renegociada", "bolsa", "neutro"];

describe("selos de status: contraste", () => {
  for (const theme of ["claro", "escuro"] as const) {
    it.each(TOKENS)(`${theme}: %s tem pelo menos 4,5:1`, (token) => {
      expect(contrastRatio(hex(theme, `selo-${token}`), hex(theme, `selo-${token}-texto`))).toBeGreaterThanOrEqual(4.5);
    });
  }

  // Os pares do pedido; o arredondamento do HSL pode variar 1 nível por canal.
  it.each([
    ["atrasada", "#FBE9E6", "#B3331F"],
    ["a-vencer", "#E6EEFB", "#1D4E9E"],
    ["paga", "#E3F3E6", "#1F5A47"],
    ["atencao", "#FDF3DC", "#8A5A00"],
    ["renegociada", "#EFEAF8", "#4E3A80"],
    ["bolsa", "#E3EEE9", "#2F5C4F"],
    ["neutro", "#EEF1EF", "#3F4C47"],
  ])("claro: %s usa as cores definidas", (token, bg, text) => {
    const close = (a: string, b: string) => [1, 3, 5].every((i) => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)) <= 1);
    expect(close(hex("claro", `selo-${token}`), bg)).toBe(true);
    expect(close(hex("claro", `selo-${token}-texto`), text)).toBe(true);
  });
});
