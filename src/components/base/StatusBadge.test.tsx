// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { StatusBadge } from "./StatusBadge";

afterEach(cleanup);

const TONES = [
  ["perigo", "atrasada"],
  ["informativo", "a-vencer"],
  ["sucesso", "paga"],
  ["atencao", "atencao"],
  ["renegociado", "renegociada"],
  ["bolsa", "bolsa"],
  ["neutro", "neutro"],
] as const;

describe("StatusBadge", () => {
  it.each(TONES)("tom %s: pill de 12px/600 nos tokens selo-%s, sem hex solto", (tone, token) => {
    render(<StatusBadge tone={tone}>Texto</StatusBadge>);
    const el = screen.getByText("Texto");
    expect(el.getAttribute("data-tone")).toBe(tone);
    const classes = el.className.split(" ");
    for (const part of ["rounded-full", "text-xs", "font-semibold", "border-transparent", `bg-selo-${token}`, `text-selo-${token}-texto`]) {
      expect(classes).toContain(part);
    }
    expect(el.className).not.toMatch(/#|text-foreground|hover:bg-/);
  });

  it("aceita classe de posição sem perder o tom", () => {
    render(<StatusBadge tone="bolsa" className="ml-2">Bolsa 100%</StatusBadge>);
    const classes = screen.getByText("Bolsa 100%").className.split(" ");
    expect(classes).toContain("ml-2");
    expect(classes).toContain("bg-selo-bolsa");
  });
});
