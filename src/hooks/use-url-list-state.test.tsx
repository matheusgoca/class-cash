// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { useUrlListState } from "./use-url-list-state";

const setup = (url = "/x") =>
  renderHook(() => ({ s: useUrlListState({ filterKeys: ["situacao", "turma"], defaultTab: "lista" }), loc: useLocation() }), {
    wrapper: ({ children }: { children: ReactNode }) => <MemoryRouter initialEntries={[url]}>{children}</MemoryRouter>,
  });

afterEach(() => cleanup());

describe("useUrlListState", () => {
  it("sem query string: padrões", () => {
    const { result } = setup();
    expect(result.current.s).toMatchObject({ filters: {}, tab: "lista", page: 1, sort: null, activeFilterCount: 0 });
  });

  it("colar o link reproduz filtros, aba, página e ordenação", () => {
    const { result } = setup("/x?situacao=atrasada&turma=t1&aba=resumo&pagina=3&ordem=nome&dir=desc");
    expect(result.current.s).toMatchObject({
      filters: { situacao: "atrasada", turma: "t1" }, tab: "resumo", page: 3, sort: { column: "nome", dir: "desc" }, activeFilterCount: 2,
    });
  });

  it("página inválida vira 1", () => {
    for (const p of ["0", "-2", "abc", "1.5"]) expect(setup(`/x?pagina=${p}`).result.current.s.page).toBe(1);
  });

  it("mudar filtro volta à página 1 e preserva parâmetros alheios", () => {
    const { result } = setup("/x?pagina=4&mes=2026-10");
    act(() => result.current.s.setFilter("situacao", "paga"));
    expect(result.current.s.page).toBe(1);
    expect(result.current.loc.search).toBe("?mes=2026-10&situacao=paga");
  });

  it("filtro vazio sai da URL", () => {
    const { result } = setup("/x?situacao=paga");
    act(() => result.current.s.setFilter("situacao", ""));
    expect(result.current.loc.search).toBe("");
  });

  it("vários filtros de uma vez", () => {
    const { result } = setup();
    act(() => result.current.s.setFilters({ situacao: "paga", turma: "t2" }));
    expect(result.current.s.filters).toEqual({ situacao: "paga", turma: "t2" });
  });

  it("limpar filtros mantém aba e ordenação", () => {
    const { result } = setup("/x?situacao=paga&turma=t1&aba=resumo&ordem=nome&dir=asc&pagina=2");
    act(() => result.current.s.clearFilters());
    expect(result.current.s).toMatchObject({ filters: {}, tab: "resumo", page: 1, sort: { column: "nome", dir: "asc" } });
  });

  it("open: vai para a aba só com os filtros dados, sem ordenação nem página da anterior", () => {
    const { result } = setup("/x?situacao=paga&turma=t1&ordem=nome&dir=asc&pagina=2&outro=1");
    act(() => result.current.s.open("resumo", { turma: "t2" }));
    expect(result.current.loc.search).toBe("?outro=1&turma=t2&aba=resumo");
  });

  it("página, aba e ordenação", () => {
    const { result } = setup();
    act(() => result.current.s.setPage(2));
    expect(result.current.loc.search).toBe("?pagina=2");
    act(() => result.current.s.setSort({ column: "v", dir: "desc" }));
    expect(result.current.loc.search).toBe("?ordem=v&dir=desc");
    act(() => result.current.s.setTab("resumo"));
    expect(result.current.s.tab).toBe("resumo");
    act(() => result.current.s.setTab("lista"));
    expect(result.current.loc.search).toBe("?ordem=v&dir=desc");
  });
});
