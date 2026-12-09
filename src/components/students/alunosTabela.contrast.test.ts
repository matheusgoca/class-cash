// PR 9a (ajustes 2 e 3): textos secundários da tabela de Alunos ("Sem contato", "Sem turma", "Sem contrato", "Contrato
// encerrado/agendado/suspenso") e o motivo do Excluir desabilitado, com pelo menos 4,5:1 nos dois temas, sobre cada fundo onde aparecem:
// card, página, linha em hover (bg-muted/50) e menu (popover). O contato real usa o texto principal (foreground).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contrastRatio } from "@/lib/classHealthColors";
import { NO_CONTRACT_LABEL } from "@/lib/studentList";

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

const BACKGROUNDS = (theme: keyof typeof THEMES) => ({
  "card": hex(theme, "card"),
  "página": hex(theme, "background"),
  "linha em hover (muted/50)": over(theme, "muted", 0.5, "card"),
  "menu (popover)": hex(theme, "popover"),
});

describe("contraste: textos secundários da tabela de Alunos", () => {
  for (const theme of ["claro", "escuro"] as const) {
    for (const [onde, fundo] of Object.entries(BACKGROUNDS(theme))) {
      it(`${theme}: texto secundário sobre ${onde} (Sem contato, Sem turma, ${Object.values(NO_CONTRACT_LABEL).join(", ")}, motivo do Excluir)`, () => {
        expect(contrastRatio(fundo, hex(theme, "muted-foreground"))).toBeGreaterThanOrEqual(4.5);
      });
    }
    it(`${theme}: contato real (texto principal) sobre card e linha em hover`, () => {
      expect(contrastRatio(hex(theme, "card"), hex(theme, "foreground"))).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(over(theme, "muted", 0.5, "card"), hex(theme, "foreground"))).toBeGreaterThanOrEqual(4.5);
    });
  }
  it("o motivo do Excluir não usa a opacidade do item desabilitado (que cairia abaixo de 4,5:1)", () => {
    // Com data-[disabled]:opacity-50 o muted-foreground sobre o popover claro cai a ~2:1: por isso o motivo fica fora do item.
    const fundo = hex("claro", "popover");
    const esmaecido = over("claro", "muted-foreground", 0.5, "popover");
    expect(contrastRatio(fundo, esmaecido)).toBeLessThan(4.5);
  });
});
