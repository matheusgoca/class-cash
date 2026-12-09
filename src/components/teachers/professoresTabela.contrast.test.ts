// PR 9b: textos secundários da tabela de Professores ("Sem turma", "Sem contato", salário de inativo esmaecido, "+N", motivo do Excluir
// desabilitado e nota da folha) e o texto dos chips de turma, com pelo menos 4,5:1 nos dois temas, sobre cada fundo onde aparecem.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contrastRatio } from "@/lib/classHealthColors";

const css = readFileSync("src/index.css", "utf-8");
const dark = css.indexOf(".dark {");
const THEMES = { claro: css.slice(0, dark), escuro: css.slice(dark) };

function rgb(theme: keyof typeof THEMES, token: string): [number, number, number] {
  const m = new RegExp(`--${token}:\\s*([\\d.]+)\\s+([\\d.]+)%\\s+([\\d.]+)%`).exec(THEMES[theme]);
  if (!m) throw new Error(`token --${token} ausente no tema ${theme}`);
  const [h, s, l] = [Number(m[1]), Number(m[2]) / 100, Number(m[3]) / 100];
  const channel = (n: number) => {
    const k = (n + h / 30) % 12;
    return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [channel(0) * 255, channel(8) * 255, channel(4) * 255];
}
const toHex = (c: number[]) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
const hex = (theme: keyof typeof THEMES, token: string) => toHex(rgb(theme, token));
/** `top` com opacidade `alpha` sobre `bottom` (ex.: hover bg-muted/50 sobre o card). */
const over = (theme: keyof typeof THEMES, top: string, alpha: number, bottom: string) =>
  toHex(rgb(theme, top).map((v, i) => v * alpha + rgb(theme, bottom)[i] * (1 - alpha)));

/** Como `over`, mas sobre um fundo já calculado em hex (chip sobre a linha em hover). */
const overHex = (theme: keyof typeof THEMES, top: string, alpha: number, bottomHex: string) => {
  const b = [1, 3, 5].map((i) => parseInt(bottomHex.slice(i, i + 2), 16));
  return toHex(rgb(theme, top).map((v, i) => v * alpha + b[i] * (1 - alpha)));
};

const BACKGROUNDS = (theme: keyof typeof THEMES) => ({
  "card": hex(theme, "card"),
  "página": hex(theme, "background"),
  "linha em hover (muted/50)": over(theme, "muted", 0.5, "card"),
  "menu (popover)": hex(theme, "popover"),
});

describe("contraste: textos secundários da tabela de Professores", () => {
  for (const theme of ["claro", "escuro"] as const) {
    for (const [onde, fundo] of Object.entries(BACKGROUNDS(theme))) {
      it(`${theme}: texto secundário sobre ${onde} (Sem turma, Sem contato, salário de inativo, +N, nota da folha, motivo do Excluir)`, () => {
        expect(contrastRatio(fundo, hex(theme, "muted-foreground"))).toBeGreaterThanOrEqual(4.5);
      });
    }
    it(`${theme}: nome da turma no chip (bg-muted/40) sobre card e linha em hover`, () => {
      const chipOnCard = over(theme, "muted", 0.4, "card");
      const chipOnHover = overHex(theme, "muted", 0.4, over(theme, "muted", 0.5, "card"));
      expect(contrastRatio(chipOnCard, hex(theme, "foreground"))).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(chipOnHover, hex(theme, "foreground"))).toBeGreaterThanOrEqual(4.5);
    });
  }
});
