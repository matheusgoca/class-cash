// PR 9a: "Sem contato" (Alunos) e etiquetas de papel (Equipe), com pelo menos 4,5:1 nos dois temas.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contrastRatio } from "@/lib/classHealthColors";
import { ROLE_BADGE_CLASS } from "@/lib/roleBadge";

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

// Tailwind 3 (cores fixas usadas por Owner e Admin, que não mudam com o tema).
const FIXED: Record<string, string> = { "purple-600": "#9333EA", "blue-600": "#2563EB", white: "#FFFFFF" };
const color = (theme: keyof typeof THEMES, name: string) => FIXED[name] ?? hex(theme, name);
const pair = (cls: string) => {
  const bg = /(?:^|\s)bg-([\w-]+)/.exec(cls)![1];
  const fg = /(?:^|\s)text-([\w-]+)/.exec(cls)![1];
  return { bg, fg };
};

describe("contraste: Sem contato e etiquetas de Equipe", () => {
  for (const theme of ["claro", "escuro"] as const) {
    it(`${theme}: "Sem contato" (texto secundário) sobre o fundo da tabela e da página`, () => {
      expect(contrastRatio(hex(theme, "card"), hex(theme, "muted-foreground"))).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(hex(theme, "background"), hex(theme, "muted-foreground"))).toBeGreaterThanOrEqual(4.5);
    });
    for (const [role, cls] of Object.entries(ROLE_BADGE_CLASS)) {
      it(`${theme}: etiqueta ${role}`, () => {
        const { bg, fg } = pair(cls);
        expect(contrastRatio(color(theme, bg), color(theme, fg))).toBeGreaterThanOrEqual(4.5);
      });
    }
  }
  it('"Sem contato" não usa o cinza #8A98A0 do mockup (3,0:1)', () => {
    expect(hex("claro", "muted-foreground")).not.toBe("#8A98A0");
  });
});
