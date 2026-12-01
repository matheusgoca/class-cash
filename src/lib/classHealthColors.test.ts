import { describe, it, expect } from "vitest";
import { STATUS_COLORS, CHIP_COLORS, HEALTH_TEXT_DARK, contrastRatio } from "./classHealthColors";

const AA_TEXT = 4.5;

describe("contrastRatio", () => {
  it("bate com os valores de referência da WCAG", () => {
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
    expect(contrastRatio("#FFFFFF", "#FFFFFF")).toBeCloseTo(1, 5);
    expect(contrastRatio("#777777", "#FFFFFF")).toBeCloseTo(4.48, 2);
    expect(contrastRatio("#D64533", "#FFFFFF")).toBeCloseTo(4.41, 2); // por isso o selo Crítico escureceu
  });
});

describe("cores da Saúde das Turmas: contraste AA (>= 4,5:1)", () => {
  it.each(Object.entries(STATUS_COLORS))("selo %s: texto sobre o fundo", (_, c) => {
    expect(contrastRatio(c.badgeText, c.badgeBg)).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it.each(Object.entries(CHIP_COLORS))("etiqueta %s: texto escuro sobre o fundo claro", (_, c) => {
    expect(contrastRatio(HEALTH_TEXT_DARK, c.bg)).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it("a borda do topo segue o mockup; só o fundo do selo Crítico escurece", () => {
    expect(STATUS_COLORS.critical.border).toBe("#D64533");
    expect(STATUS_COLORS.warning.border).toBe("#E0A030");
    expect(STATUS_COLORS.good.border).toBe("#5FB871");
    expect(STATUS_COLORS.excellent.border).toBe("#2F6B5F");
    expect(STATUS_COLORS.critical.badgeBg).toBe("#C9402E");
    for (const k of ["excellent", "good", "warning", "nodata"] as const) {
      expect(STATUS_COLORS[k].badgeBg).toBe(STATUS_COLORS[k].border);
    }
  });
});
