// Cores do card "Saúde das Turmas" (mockup aprovado no PR #75) e a conta de contraste WCAG que as protege.
// A borda do topo usa o tom do mockup; o fundo do selo pode ser um tom mais escuro do MESMO vermelho/verde para o texto
// passar de 4,5:1 (texto normal, WCAG AA). Ex.: Crítico tem borda #D64533 e selo #C9402E (branco sobre #D64533 dá 4,4:1).
import type { ClassHealthStatus } from "./classHealth";

export const HEALTH_TEXT_DARK = "#14201C";
export const HEALTH_TEXT_LIGHT = "#FFFFFF";

export const STATUS_COLORS: Record<ClassHealthStatus, { border: string; badgeBg: string; badgeText: string }> = {
  excellent: { border: "#2F6B5F", badgeBg: "#2F6B5F", badgeText: HEALTH_TEXT_LIGHT },
  good: { border: "#5FB871", badgeBg: "#5FB871", badgeText: HEALTH_TEXT_DARK },
  warning: { border: "#E0A030", badgeBg: "#E0A030", badgeText: HEALTH_TEXT_DARK },
  critical: { border: "#D64533", badgeBg: "#C9402E", badgeText: HEALTH_TEXT_LIGHT },
  nodata: { border: "#9AA5A0", badgeBg: "#9AA5A0", badgeText: HEALTH_TEXT_DARK },
};

/** Etiquetas: fundo claro, borda e bolinha na cor do patamar, texto sempre HEALTH_TEXT_DARK. */
export const CHIP_COLORS = {
  critical: { bg: "#FBE8E5", border: "#D64533", dot: "#D64533" },
  warning: { bg: "#FCF2DF", border: "#E0A030", dot: "#E0A030" },
  neutral: { bg: "#F1F3F2", border: "#C5CCC9", dot: "#8A948F" },
  ok: { bg: "#E7F4EA", border: "#5FB871", dot: "#5FB871" },
} as const;

/** Barra de composição: cores fixas, a saúde não entra aqui. */
export const BAR_COLORS = { received: "#2F6B5F", toReceive: "#8DB8A6", idle: "#DDE3E0" } as const;

function relativeLuminance(hex: string): number {
  const h = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Razão de contraste WCAG 2.x entre duas cores #RRGGBB (1 a 21). */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
