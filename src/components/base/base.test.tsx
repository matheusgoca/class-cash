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
    expect(screen.getByText("Em andamento · dia 2 de 31").className).toContain("bg-chip-andamento");
    expect(screen.getByRole("button", { name: /Próximo mês/ })).toHaveProperty("disabled", true);
  });
  it("mês passado: 'Encerrado', e o anterior navega", () => {
    const onMonthChange = vi.fn();
    render(<PageHeader title="x" selectedMonth="2026-10" onMonthChange={onMonthChange} />);
    expect(screen.getByText("Encerrado").className).not.toContain("chip-andamento");
    fireEvent.click(screen.getByRole("button", { name: /Mês anterior/ }));
    expect(onMonthChange).toHaveBeenCalledWith("2026-09");
  });
  it("com intervalo próprio: vai a meses futuros e oferece 'Todos os meses'", () => {
    const onMonthChange = vi.fn();
    const range = { first: "2025-01", last: "2027-03" };
    const { rerender } = render(<PageHeader title="x" selectedMonth="2026-12" onMonthChange={onMonthChange} monthRange={range} allMonthsValue="todos" />);
    fireEvent.click(screen.getByRole("button", { name: /Próximo mês/ }));
    expect(onMonthChange).toHaveBeenCalledWith("2027-01");
    rerender(<PageHeader title="x" selectedMonth="todos" onMonthChange={onMonthChange} monthRange={range} allMonthsValue="todos" />);
    expect(screen.getByText("Todos os meses", { selector: "span.rounded-full" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Mês anterior" })).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "Próximo mês" })).toHaveProperty("disabled", true);
  });
  it("estado fixo, sem seletor", () => {
    render(<PageHeader title="x" stateLabel="Todos os meses" />);
    expect(screen.getByText("Todos os meses")).toBeTruthy();
    expect(screen.queryByRole("group")).toBeNull();
  });
  it("sem mês: só o título", () => {
    render(<PageHeader title="Equipe" />);
    expect(screen.queryByRole("group")).toBeNull();
    expect(screen.queryByText("Encerrado")).toBeNull();
  });
});

describe("KpiCard", () => {
  it("valor e comparação com o mês anterior", () => {
    render(<KpiCard label="Recebido" value="R$ 150,00" comparison={{ current: 150, previous: 100 }} />);
    expect(screen.getByText("R$ 150,00")).toBeTruthy();
    expect(screen.getByText("+50,0% vs mês anterior")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
  it("legenda abaixo do valor", () => {
    render(<KpiCard label="Pagas" value="1" hint="mensalidades que vencem no mês" />);
    expect(screen.getByText("mensalidades que vencem no mês")).toBeTruthy();
  });
  it("sem base de comparação", () => {
    render(<KpiCard label="x" value="1" comparison={{ current: 5, previous: 0 }} />);
    expect(screen.getByText("Sem base de comparação")).toBeTruthy();
  });
  it("em erro, mostra só 'Não carregou': sem valor, sem zero e sem botão próprio", () => {
    const { container } = render(<KpiCard label="Recebido" value="R$ 0,00" comparison={{ current: 0, previous: 10 }} onClick={vi.fn()} error />);
    expect(container.textContent).toBe("RecebidoNão carregou");
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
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

describe("KpiCard com cor de destaque", () => {
  it("sem accent, nada muda na aparência", () => {
    const { container } = render(<KpiCard label="Recebido" value="R$ 10,00" hint="legenda" />);
    expect((container.firstChild as HTMLElement).className).not.toMatch(/border-t-|rounded-2xl|kpi-/);
    expect(screen.getByText("R$ 10,00").className).toBe("mt-1 block text-xl font-bold tabular-nums sm:text-2xl");
    expect(screen.getByText("legenda").className).toBe("mt-1 block text-xs text-muted-foreground");
    expect(screen.getByText("Recebido").className).toBe("block text-sm text-muted-foreground");
  });

  it.each(["previsto", "pago", "a-vencer", "atraso", "atencao"] as const)("accent %s: borda superior de 5px na cor do token", (accent) => {
    const { container } = render(<KpiCard label="x" value="1" accent={accent} />);
    const classes = (container.firstChild as HTMLElement).className;
    expect(classes).toContain("border-t-[5px]");
    expect(classes).toContain(`border-t-status-${accent}`);
    expect(classes).toContain("rounded-2xl");
    expect(screen.getByText("1").className).toContain("text-[28px]");
  });

  it.each([["neutro", "text-kpi-label"], ["alerta", "text-tone-alerta"], ["positivo", "text-tone-positivo"]] as const)("subtexto no tom %s", (hintTone, classe) => {
    render(<KpiCard label="x" value="1" accent="pago" hint="sub" hintTone={hintTone} />);
    expect(screen.getByText("sub").className).toContain(classe);
  });

  it("clicável e pressionado mantém a borda de destaque", () => {
    render(<KpiCard label="x" value="1" accent="atraso" onClick={vi.fn()} pressed />);
    const classes = screen.getByRole("button").className;
    expect(classes).toContain("border-t-status-atraso");
    expect(classes).toContain("ring-primary");
  });

  it("erro e carregando mantêm o formato do cartão", () => {
    const { container } = render(<KpiCard label="x" value="1" accent="pago" error />);
    expect((container.firstChild as HTMLElement).className).toContain("border-t-status-pago");
  });

  it("barra de progresso com o percentual do previsto", () => {
    render(<KpiCard label="x" value="1" accent="pago" progress={75} />);
    const bar = screen.getByRole("progressbar", { name: "75% do previsto" });
    expect(bar.getAttribute("aria-valuenow")).toBe("75");
    expect(screen.getByText("75% do previsto")).toBeTruthy();
  });
});

describe("KpiCard: variação neutra (higherIsBetter null)", () => {
  it.each([
    ["alta", 150, "+50,0% vs mês anterior"],
    ["queda", 50, "−50,0% vs mês anterior"],
  ])("%s em tom neutro, sem verde nem vermelho", (_nome, current, texto) => {
    render(<KpiCard label="A vencer" value="1" accent="a-vencer" higherIsBetter={null} comparison={{ current, previous: 100 }} />);
    expect(screen.getByText(texto).className).toBe("text-kpi-label");
  });

  it("sem base de comparação", () => {
    render(<KpiCard label="A vencer" value="1" accent="a-vencer" higherIsBetter={null} comparison={{ current: 150, previous: 0 }} />);
    expect(screen.getByText("Sem base de comparação").className).toBe("text-muted-foreground");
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

describe("DataTable em largura estreita: lista de cartões", () => {
  type R = { id: string; aluno: string; valor: number; situacao: string; venc: string };
  const columns = [
    { key: "aluno", header: "Aluno", card: "title" as const, cell: (r: R) => r.aluno, sortValue: (r: R) => r.aluno },
    { key: "venc", header: "Vencimento", cell: (r: R) => r.venc, sortValue: (r: R) => r.venc },
    { key: "valor", header: "Valor", card: "value" as const, cell: (r: R) => `R$ ${r.valor}`, sortValue: (r: R) => r.valor },
    { key: "situacao", header: "Situação", card: "status" as const, cell: (r: R) => r.situacao },
  ];
  const rows = [{ id: "1", aluno: "Ana", valor: 500, situacao: "Atrasada", venc: "10/01/2026" }];
  const narrow = () =>
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(max-width: 639px)", media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(),
    }));
  afterEach(() => vi.unstubAllGlobals());

  const renderCards = (extra: Record<string, unknown> = {}) =>
    render(<DataTable columns={columns} rows={rows} rowKey={(r) => r.id} rowName={(r) => r.aluno}
      actions={() => [{ label: "Editar", onClick: vi.fn() }, { label: "Cancelar", onClick: vi.fn(), destructive: true }]} {...extra} />);

  it("sem tabela: título, valor, situação e os demais como rótulo e valor", () => {
    narrow();
    const { container } = renderCards();
    expect(container.querySelector("table")).toBeNull();
    const card = screen.getByRole("listitem");
    expect(within(card).getByRole("heading", { name: "Ana" })).toBeTruthy();
    expect(card.textContent).toContain("R$ 500");
    expect(card.textContent).toContain("Atrasada");
    expect(card.querySelector("dt")?.textContent).toBe("Vencimento");
    expect(card.querySelector("dd")?.textContent).toBe("10/01/2026");
    expect(card.querySelectorAll("dt")).toHaveLength(1);
  });

  it("célula vazia não vira linha: sem o rótulo 'Ações' quando a linha não tem ação", () => {
    narrow();
    const withActions = [...columns, { key: "acoes", header: "Ações", cell: (r: R) => (r.situacao === "Paga" ? null : "Receber") }];
    render(<DataTable columns={withActions} rows={[rows[0], { id: "2", aluno: "Bia", valor: 10, situacao: "Paga", venc: "01/01/2026" }]} rowKey={(r) => r.id} />);
    const [aberta, paga] = screen.getAllByRole("listitem");
    expect(within(aberta).getAllByRole("term").map((d) => d.textContent)).toEqual(["Vencimento", "Ações"]);
    expect(within(paga).getAllByRole("term").map((d) => d.textContent)).toEqual(["Vencimento"]);
  });

  it("ações visíveis de 44 px, com nome acessível", () => {
    narrow();
    renderCards();
    for (const name of ["Editar Ana", "Cancelar Ana"]) expect(screen.getByRole("button", { name }).className).toContain("min-h-11");
  });

  it("'Ordenar por' oferece as colunas ordenáveis nas duas direções", () => {
    narrow();
    const onSortChange = vi.fn();
    renderCards({ onSortChange, sort: { column: "valor", dir: "desc" } });
    const select = screen.getByLabelText("Ordenar por") as HTMLSelectElement;
    expect(select.value).toBe("valor:desc");
    expect(select.querySelectorAll("option")).toHaveLength(7); // "Padrão" + 3 colunas × 2
    fireEvent.change(select, { target: { value: "venc:asc" } });
    expect(onSortChange).toHaveBeenCalledWith({ column: "venc", dir: "asc" });
  });

  it("sem ordenação escolhida mostra 'Padrão', e dá para voltar a ele", () => {
    narrow();
    const onSortChange = vi.fn();
    const { rerender } = renderCards({ onSortChange, sort: null });
    const select = screen.getByLabelText("Ordenar por") as HTMLSelectElement;
    expect(select.options[select.selectedIndex].textContent).toBe("Padrão");
    rerender(<DataTable columns={columns} rows={rows} rowKey={(r) => r.id} onSortChange={onSortChange} sort={{ column: "valor", dir: "asc" }} />);
    fireEvent.change(screen.getByLabelText("Ordenar por"), { target: { value: "" } });
    expect(onSortChange).toHaveBeenCalledWith(null);
  });

  it("acima de 640 px continua tabela, sem o seletor", () => {
    const { container } = renderCards({ onSortChange: vi.fn() });
    expect(container.querySelector("table")).toBeTruthy();
    expect(screen.queryByLabelText("Ordenar por")).toBeNull();
  });
});
