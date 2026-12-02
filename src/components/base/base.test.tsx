// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { DataTable } from "./DataTable";
import { FilterChips } from "./FilterChips";
import { KpiCard } from "./KpiCard";
import { LoadError } from "./LoadError";
import { PageHeader } from "./PageHeader";
import { Pager } from "./Pager";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-02T12:00:00Z"));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("PageHeader", () => {
  it("mês corrente: 'Em andamento · dia X de N'", () => {
    render(<PageHeader title="Mensalidades" selectedMonth="2026-12" onMonthChange={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "Mensalidades" })).toBeTruthy();
    expect(screen.getByText("Em andamento · dia 2 de 31")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Próximo mês/ })).toHaveProperty("disabled", true);
  });
  it("mês passado: 'Mês fechado', e o anterior navega", () => {
    const onMonthChange = vi.fn();
    render(<PageHeader title="x" selectedMonth="2026-10" onMonthChange={onMonthChange} />);
    expect(screen.getByText("Mês fechado")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Mês anterior/ }));
    expect(onMonthChange).toHaveBeenCalledWith("2026-09");
  });
  it("sem mês: só o título", () => {
    render(<PageHeader title="Equipe" />);
    expect(screen.queryByRole("group")).toBeNull();
    expect(screen.queryByText("Mês fechado")).toBeNull();
  });
});

describe("KpiCard", () => {
  it("valor e comparação com o mês anterior", () => {
    render(<KpiCard label="Recebido" value="R$ 150,00" comparison={{ current: 150, previous: 100 }} />);
    expect(screen.getByText("R$ 150,00")).toBeTruthy();
    expect(screen.getByText("+50,0% vs mês anterior")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
  it("sem base de comparação", () => {
    render(<KpiCard label="x" value="1" comparison={{ current: 5, previous: 0 }} />);
    expect(screen.getByText("Sem base de comparação")).toBeTruthy();
  });
  it("em erro, nunca mostra valor nem zero, e oferece tentar de novo", () => {
    const onRetry = vi.fn();
    const { container } = render(<KpiCard label="Recebido" value="R$ 0,00" comparison={{ current: 0, previous: 10 }} error onRetry={onRetry} />);
    expect(container.textContent).not.toMatch(/0/);
    expect(screen.getByText("Não foi possível carregar")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(onRetry).toHaveBeenCalled();
  });
  it("carregando: não mostra valor", () => {
    const { container } = render(<KpiCard label="x" value="R$ 0,00" loading />);
    expect(container.textContent).not.toContain("0,00");
  });
  it("clicável como filtro, com estado pressionado", () => {
    const onClick = vi.fn();
    render(<KpiCard label="Atrasadas" value="3" onClick={onClick} pressed />);
    const b = screen.getByRole("button", { name: /Atrasadas/ });
    expect(b.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(b);
    expect(onClick).toHaveBeenCalled();
  });
});

describe("FilterChips", () => {
  const chips = [{ value: "paga", label: "Pagas", count: 2796 }, { value: "atrasada", label: "Atrasadas", count: 0 }];
  it("contagem com milhar, seleção e limpar", () => {
    const onChange = vi.fn();
    const onClear = vi.fn();
    render(<FilterChips label="Situação" chips={chips} selected="paga" onChange={onChange} onClear={onClear} />);
    const paga = screen.getByRole("button", { name: "Pagas (2.796)" });
    expect(paga.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(paga);
    expect(onChange).toHaveBeenCalledWith("");
    fireEvent.click(screen.getByRole("button", { name: "Atrasadas (0)" }));
    expect(onChange).toHaveBeenCalledWith("atrasada");
    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
    expect(onClear).toHaveBeenCalled();
  });
  it("sem filtro ativo não há 'Limpar filtros'", () => {
    render(<FilterChips label="Situação" chips={chips} selected="" onChange={vi.fn()} onClear={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Limpar filtros" })).toBeNull();
  });
});

describe("DataTable", () => {
  type R = { id: string; nome: string };
  const columns = [{ key: "nome", header: "Nome", cell: (r: R) => r.nome, sortValue: (r: R) => r.nome }];
  const rows = [{ id: "1", nome: "Ana" }];

  it("ordenar alterna asc/desc e marca aria-sort", () => {
    const onSortChange = vi.fn();
    const { rerender } = render(<DataTable columns={columns} rows={rows} rowKey={(r) => r.id} sort={null} onSortChange={onSortChange} />);
    const th = () => screen.getByRole("columnheader", { name: /Nome/ });
    fireEvent.click(within(th()).getByRole("button"));
    expect(onSortChange).toHaveBeenCalledWith({ column: "nome", dir: "asc" });
    rerender(<DataTable columns={columns} rows={rows} rowKey={(r) => r.id} sort={{ column: "nome", dir: "asc" }} onSortChange={onSortChange} />);
    expect(th().getAttribute("aria-sort")).toBe("ascending");
    fireEvent.click(within(th()).getByRole("button"));
    expect(onSortChange).toHaveBeenLastCalledWith({ column: "nome", dir: "desc" });
  });

  it("ações com rótulo visível, nome acessível e 44 px", () => {
    const onClick = vi.fn();
    render(<DataTable columns={columns} rows={rows} rowKey={(r) => r.id} rowName={(r) => r.nome} actions={() => [{ label: "Editar", onClick }]} />);
    const b = screen.getByRole("button", { name: "Editar Ana" });
    expect(b.textContent).toBe("Editar");
    expect(b.className).toContain("min-h-11");
    fireEvent.click(b);
    expect(onClick).toHaveBeenCalled();
  });

  it("vazio, carregando e erro são estados diferentes", () => {
    const { rerender, container } = render(<DataTable columns={columns} rows={[]} rowKey={(r: R) => r.id} emptyMessage="Nada aqui" />);
    expect(screen.getByText("Nada aqui")).toBeTruthy();
    rerender(<DataTable columns={columns} rows={[]} rowKey={(r: R) => r.id} emptyMessage="Nada aqui" loading />);
    expect(screen.queryByText("Nada aqui")).toBeNull();
    rerender(<DataTable columns={columns} rows={[]} rowKey={(r: R) => r.id} emptyMessage="Nada aqui" error onRetry={vi.fn()} />);
    expect(screen.queryByText("Nada aqui")).toBeNull();
    expect(container.querySelector("table")).toBeNull();
    expect(screen.getByRole("button", { name: "Tentar de novo" })).toBeTruthy();
  });
});

describe("Pager", () => {
  it("intervalo, total e navegação", () => {
    const onPageChange = vi.fn();
    render(<Pager page={2} total={2796} onPageChange={onPageChange} />);
    expect(screen.getByText("31–60 de 2.796")).toBeTruthy();
    expect(screen.getByText("Página 2 de 94")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Próxima página" }));
    expect(onPageChange).toHaveBeenCalledWith(3);
    fireEvent.click(screen.getByRole("button", { name: "Página anterior" }));
    expect(onPageChange).toHaveBeenCalledWith(1);
  });
  it("uma página só: não aparece", () => {
    const { container } = render(<Pager page={1} total={30} onPageChange={vi.fn()} />);
    expect(container.textContent).toBe("");
  });
});

describe("LoadError", () => {
  it("avisa e tenta de novo", () => {
    const onRetry = vi.fn();
    render(<LoadError onRetry={onRetry} />);
    expect(screen.getByRole("alert").textContent).toContain("Não foi possível carregar");
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(onRetry).toHaveBeenCalled();
  });
});
