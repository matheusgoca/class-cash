// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { FilterChips } from "./FilterChips";

afterEach(cleanup);

const chips = [{ value: "a", label: "Todos", count: 8 }, { value: "b", label: "Ativos", count: 6 }, { value: "c", label: "Sem turma", count: 2 }];
const renderChips = () => render(<FilterChips label="Situação" chips={chips} selected="a" onChange={vi.fn()} onClear={vi.fn()} />);
const rowOf = () => screen.getByRole("group", { name: "Situação" }).querySelector("div.overflow-x-auto") as HTMLElement;
const size = (el: HTMLElement, scrollWidth: number, clientWidth: number, scrollLeft = 0) => {
  Object.defineProperty(el, "scrollWidth", { configurable: true, value: scrollWidth });
  Object.defineProperty(el, "clientWidth", { configurable: true, value: clientWidth });
  Object.defineProperty(el, "scrollLeft", { configurable: true, writable: true, value: scrollLeft });
};

describe("FilterChips: sinal de rolagem no celular", () => {
  it("sem sobra, não mostra o esmaecido", () => {
    renderChips();
    expect(screen.queryByTestId("chips-mais")).toBeNull();
  });

  it("com chips além da borda direita mostra o esmaecido (só no celular) e ele some ao chegar no fim", () => {
    renderChips();
    const row = rowOf();
    size(row, 420, 343);
    fireEvent.scroll(row);
    const fade = screen.getByTestId("chips-mais");
    expect(fade.getAttribute("aria-hidden")).toBe("true");
    expect(fade.className).toContain("sm:hidden");
    expect(fade.className).toContain("pointer-events-none");
    size(row, 420, 343, 77);
    fireEvent.scroll(row);
    expect(screen.queryByTestId("chips-mais")).toBeNull();
  });
});
