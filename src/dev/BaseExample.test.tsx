// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi, beforeEach } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { BaseExample } from "./BaseExample";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-02T12:00:00Z"));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const renderAt = (url: string) => render(<MemoryRouter initialEntries={[url]}><BaseExample /></MemoryRouter>);

describe("página de exemplo da base (só local e teste)", () => {
  it("o link reproduz filtro, ordenação e página", () => {
    renderAt("/?situacao=paid&pagina=2&ordem=aluno&dir=desc");
    expect(screen.getByRole("button", { name: /^Pagas/ }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText(/^Página 2 de/)).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: /Aluno/ }).getAttribute("aria-sort")).toBe("descending");
  });

  it("escolher um filtro volta à página 1", () => {
    renderAt("/?pagina=3");
    fireEvent.click(screen.getByRole("button", { name: /^Atrasadas \(/ }));
    expect(screen.queryByText(/^Página 3 de/)).toBeNull();
  });

  it("em falha há um único aviso com um único 'Tentar de novo', e nenhum zero nos indicadores", () => {
    window.history.pushState({}, "", "/?falha=1");
    renderAt("/?falha=1");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Tentar de novo" })).toHaveLength(1);
    expect(screen.getAllByText("Não carregou")).toHaveLength(3);
    expect(screen.queryByRole("table")).toBeNull();
    window.history.pushState({}, "", "/");
  });
});
