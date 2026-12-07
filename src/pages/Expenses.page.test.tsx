// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";

// Tela Despesas com escola fictícia. Relógio fixo: 07/12/2026 em São Paulo (dezembro em andamento).
const mocks = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, unknown>[]>, fail: false }));
vi.mock("@/contexts/SchoolContext", () => ({ useSchool: () => ({ schoolId: "school-1" }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/integrations/supabase/client", async () => {
  const { createFakePostgrest } = await vi.importActual<typeof import("@/lib/fakePostgrest")>("@/lib/fakePostgrest");
  return {
    supabase: {
      from: (t: string) => {
        if (mocks.fail) throw new Error("rede fora");
        return createFakePostgrest(mocks.tables).client.from(t);
      },
    },
  };
});

import Expenses from "./Expenses";

const S = "school-1";
const agua = { name: "Água", color: "#0EA5E9" };
const luz = { name: "Luz", color: "#F59E0B" };
let n = 0;
const ex = (o: Record<string, unknown>) => ({
  id: `e${String(n++).padStart(3, "0")}`, school_id: S, description: `Despesa ${n}`, amount: 100, due_date: "2026-12-10", paid_date: null, status: "pending",
  category_id: "c-agua", expense_categories: agua, class_id: null, classes: null, payment_method: null, notes: null, recurring_expense_id: null, ...o,
});

function Where() {
  return <output data-testid="where">{useLocation().search}</output>;
}
const renderAt = (url = "/despesas") =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Expenses />
      <Where />
    </MemoryRouter>,
  );
const norm = (t: string | null | undefined) => (t ?? "").replace(/\s/g, " ");
/** Texto do KpiCard pelo rótulo (o chip de mesmo nome fica de fora: o cartão tem valor em R$). */
const card = (label: string) => norm(screen.getAllByText(label).map((el) => el.closest("button")).find((b) => b && norm(b.textContent).includes("R$"))?.textContent);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-07T15:00:00Z"));
  n = 0;
  mocks.fail = false;
  mocks.tables = {
    expenses: [
      ex({ description: "Conta de água dez", due_date: "2026-12-02", status: "paid", paid_date: "2026-12-02", amount: 300 }),
      ex({ description: "Luz dez", due_date: "2026-12-03", amount: 50, category_id: "c-luz", expense_categories: luz }), // atrasada
      ex({ description: "Internet dez", due_date: "2026-12-20", amount: 40, recurring_expense_id: "r1" }), // a pagar
      ex({ description: "Água nov", due_date: "2026-11-10", status: "overdue", amount: 15 }), // atrasada de mês anterior
      ex({ description: "Luz nov", due_date: "2026-11-12", status: "paid", paid_date: "2026-11-12", amount: 200, category_id: "c-luz", expense_categories: luz }),
      ex({ description: "Material jan", due_date: "2027-01-10", amount: 80 }),
      ex({ description: "Cancelada dez", due_date: "2026-12-15", status: "cancelled", amount: 9999 }),
    ],
    recurring_expenses: [{ id: "r1", school_id: S, description: "Internet", amount: 40, due_day: 20, start_date: "2026-01-01", end_date: null, active: true, expense_categories: null, classes: null, created_at: "2026-01-01" }],
    expense_categories: [
      { id: "c-agua", school_id: S, name: "Água", color: "#0EA5E9", is_fixed_cost: true, allocation_method: "school" },
      { id: "c-luz", school_id: S, name: "Luz", color: "#F59E0B", is_fixed_cost: true, allocation_method: "school" },
      { id: "c-livre", school_id: S, name: "Sem uso", color: "#22C55E", is_fixed_cost: false, allocation_method: "school" },
    ],
    classes: [],
  };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Despesas no padrão", () => {
  it("mês em andamento: cartões pelo vencimento, Lançado = Pagas + A pagar + Atrasadas, sem % e sem barra", async () => {
    renderAt();
    expect(await screen.findByText("Em andamento · dia 7 de 31")).toBeTruthy();
    await waitFor(() => expect(card("Lançado no mês")).toContain("R$ 390,00"));
    expect(card("Lançado no mês")).toContain("3 despesas");
    expect(card("Pagas")).toBe("PagasR$ 300,00despesas que vencem no mês e já foram pagasmês em andamento");
    expect(card("A pagar")).toBe("A pagarR$ 40,001 despesa · próximo vencimento 20/12/2026");
    expect(card("Atrasadas (vencidas no mês)")).toBe("Atrasadas (vencidas no mês)R$ 50,001 despesa");
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("aviso das atrasadas de meses anteriores e 'Ver' aplica o chip Atrasadas", async () => {
    renderAt();
    const notice = await screen.findByTestId("earlier-late");
    expect(norm(notice.textContent)).toContain("1 despesa atrasada de meses anteriores · R$ 15,00");
    await userEvent.setup().click(within(notice).getByRole("button", { name: "Ver" }));
    await waitFor(() => expect(screen.getByTestId("where").textContent).toContain("status=atrasadas"));
    await waitFor(() => expect(screen.queryByText("Internet dez")).toBeNull());
    expect(screen.getByText("Água nov")).toBeTruthy();
    expect(screen.getByText("Luz dez")).toBeTruthy();
  });

  it("chips com contagem: os três de status somam Todas; atrasada anterior no topo; Pagar sólido só na atrasada", async () => {
    renderAt();
    await screen.findByText("Luz dez");
    const group = screen.getByRole("group", { name: "Situação" });
    const chips = within(group).getAllByRole("button").map((b) => b.textContent!.replace(/\s+/g, " ").trim());
    expect(chips.slice(0, 5)).toEqual(["Todas (4)", "Atrasadas (2)", "A pagar (1)", "Pagas (1)", "Recorrentes (1)"]);
    const rows = screen.getAllByRole("row").slice(1).map((r) => r.textContent);
    expect(rows[0]).toContain("Água nov");
    expect(rows[0]).toContain("há 27 dias");
    expect(screen.getByRole("button", { name: "Pagar Luz dez" }).className).not.toContain("border-input");
    expect(screen.getByRole("button", { name: "Pagar Internet dez" }).className).toContain("border");
    expect(screen.getByRole("button", { name: "Editar Luz dez" })).toBeTruthy();
    expect(screen.queryByText("Cancelada dez")).toBeNull();
  });

  it("mês encerrado: barra de progresso nas Pagas e variação neutra no Lançado", async () => {
    renderAt("/despesas?mes=2026-11");
    expect(await screen.findByText("Encerrado")).toBeTruthy();
    await waitFor(() => expect(card("Pagas")).toContain("R$ 200,00"));
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("93");
    expect(card("Pagas")).toContain("93% do lançado");
    expect(card("Pagas")).not.toContain("previsto");
    expect(card("Lançado no mês")).toContain("Sem base de comparação");
  });

  it("mês futuro: 'mês futuro' no lugar de percentuais e variação", async () => {
    renderAt("/despesas?mes=2027-01");
    expect(await screen.findByText("Mês futuro")).toBeTruthy();
    await waitFor(() => expect(card("Lançado no mês")).toContain("R$ 80,00"));
    expect(card("Lançado no mês")).toContain("mês futuro");
    expect(card("Pagas")).toContain("mês futuro");
  });

  it("maiores categorias do mês somam o Lançado", async () => {
    renderAt();
    const bars = await screen.findByTestId("category-bars");
    expect(bars.textContent).toContain("Água");
    expect(norm(bars.textContent)).toContain("R$ 340,00 · 87%");
    expect(norm(bars.textContent)).toContain("R$ 50,00 · 13%");
  });

  it("abas com contagem na URL; Recorrentes e Categorias reaproveitam o que existe", async () => {
    renderAt();
    await screen.findByText("Luz dez");
    expect(screen.getByRole("tab", { name: "Lista (4)" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Recorrentes (1)" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Categorias (3)" })).toBeTruthy();
    const user = userEvent.setup();
    await user.click(screen.getByRole("tab", { name: "Recorrentes (1)" }));
    await waitFor(() => expect(screen.getByTestId("where").textContent).toContain("aba=recorrentes"));
    expect(await screen.findByTestId("recurring-list")).toBeTruthy();
  });

  it("categoria em uso: exclusão bloqueada com 'em uso por N despesas'", async () => {
    renderAt("/despesas?aba=categorias");
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Remover a categoria Luz" }));
    await waitFor(() => expect(screen.getByTestId("category-delete-text").textContent).toContain("em uso por 2 despesas"));
    expect(screen.queryByRole("button", { name: "Remover" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Fechar" }));
    await user.click(screen.getByRole("button", { name: "Remover a categoria Sem uso" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Remover" })).toBeTruthy());
  });

  it("erro de carga: 'Não carregou' com tentar de novo, sem zeros nem lista", async () => {
    mocks.fail = true;
    renderAt();
    expect(await screen.findByText(/Não carregou as despesas/)).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Situação" })).toBeNull();
    expect(screen.queryByText("R$ 0,00")).toBeNull();
    mocks.fail = false;
    await userEvent.setup().click(screen.getByRole("button", { name: "Tentar de novo" }));
    await screen.findByText("Luz dez");
  });

  it("filtro na URL volta à página 1 e a busca opera no conjunto inteiro", async () => {
    mocks.tables.expenses.push(...Array.from({ length: 40 }, (_, i) => ex({ description: i === 39 ? "Zeladoria extra" : `Item ${i}`, due_date: "2026-12-25" })));
    renderAt("/despesas?pagina=2");
    await screen.findAllByRole("row");
    await userEvent.setup().type(screen.getByRole("textbox", { name: "Buscar descrição" }), "Zeladoria");
    await waitFor(() => expect(screen.getByText("Zeladoria extra")).toBeTruthy());
    expect(screen.getByTestId("where").textContent).not.toContain("pagina");
  });
});
