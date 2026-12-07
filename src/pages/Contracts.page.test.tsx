// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";

// Tela Contratos com a tabela real e escola fictícia. Relógio fixo: 07/12/2026 em São Paulo.
const mocks = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, unknown>[]>, fail: false }));
vi.mock("@/contexts/SchoolContext", () => ({ useSchool: () => ({ schoolId: "school-1" }) }));
vi.mock("@/components/contracts/ContractForm", () => ({ ContractForm: () => null }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/integrations/supabase/client", async () => {
  const { createFakePostgrest } = await vi.importActual<typeof import("@/lib/fakePostgrest")>("@/lib/fakePostgrest");
  return {
    supabase: {
      from: (t: string) => {
        if (mocks.fail) throw new Error("rede fora");
        return createFakePostgrest(mocks.tables).client.from(t);
      },
      rpc: vi.fn(),
    },
  };
});

import Contracts from "./Contracts";

let n = 0;
const k = (o: Record<string, unknown>) => {
  n += 1;
  const id = `k${String(n).padStart(3, "0")}`;
  return {
    id, school_id: "school-1", student_id: `s${n}`, class_id: "t1", status: "active", start_date: "2026-02-01", end_date: "2026-12-31",
    monthly_amount: 1000, discount: 0, final_amount: 1000, renewed_from_id: null, created_at: `2026-01-01T00:00:${String(n % 60).padStart(2, "0")}Z`,
    updated_at: "2026-01-01", students: { name: null, full_name: `Aluno ${String(n).padStart(3, "0")}` }, classes: { name: "Turma 1" }, ...o,
  };
};

function Where() {
  const loc = useLocation();
  return <output data-testid="where">{loc.search}</output>;
}
const renderAt = (url = "/contratos") =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Contracts />
      <Where />
    </MemoryRouter>,
  );
const names = () =>
  screen.queryAllByRole("button", { name: /^Ações do contrato de / }).map((b) => b.getAttribute("aria-label")!.replace("Ações do contrato de ", ""));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-07T15:00:00Z"));
  n = 0;
  mocks.fail = false;
  mocks.tables = {
    contracts: [
      k({ end_date: "2027-01-20" }), // vigente, termina em 44 dias
      k({ end_date: "2026-12-20", students: { name: null, full_name: "Bia Termina Antes" } }), // vigente, termina em 13 dias
      k({ discount: 100, final_amount: 0, students: { name: null, full_name: "Caio Bolsista" } }), // vigente com bolsa
      k({ start_date: "2027-01-01", end_date: "2027-12-31", renewed_from_id: "k001", final_amount: 1100, monthly_amount: 1100 }), // agendado
      k({ status: "suspended" }),
      k({ status: "cancelled", end_date: "2026-06-30" }),
      k({ status: "cancelled", end_date: "2026-09-30", students: { name: null, full_name: "Davi Cancelado Depois" } }),
    ],
  };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Contratos no padrão", () => {
  it("cabeçalho com Hoje, chips com contagem e Vigentes por padrão, do que termina primeiro", async () => {
    renderAt();
    expect(await screen.findByText("Hoje: 07/12/2026")).toBeTruthy();
    await waitFor(() => expect(names()).toHaveLength(3));
    const group = screen.getByRole("group", { name: "Situação do contrato" });
    const chips = within(group).getAllByRole("button").map((b) => b.textContent!.replace(/\s+/g, " ").trim());
    expect(chips.slice(0, 6)).toEqual(["Vigentes (3)", "Agendados (1)", "Suspensos (1)", "Cancelados (2)", "Encerrados (0)", "Bolsa 100% (1)"]);
    expect(within(group).getByRole("button", { name: /^Vigentes/ }).getAttribute("aria-pressed")).toBe("true");
    expect(names()[0]).toBe("Bia Termina Antes");
    expect(screen.getByText("termina em 13 dias")).toBeTruthy();
    expect(screen.getAllByText("Bolsa 100%").length).toBeGreaterThan(0);
  });

  it("link antigo ou status desconhecido abre em Vigentes; Cancelados ordena do fim mais recente", async () => {
    renderAt("/contratos?status=active");
    await waitFor(() => expect(names()).toHaveLength(3));
    cleanup();
    renderAt("/contratos?status=cancelados");
    await waitFor(() => expect(names()).toHaveLength(2));
    expect(names()[0]).toBe("Davi Cancelado Depois");
  });

  it("Agendados mostra a legenda com renovação; Encerrados vazio tem mensagem própria", async () => {
    renderAt("/contratos?status=agendados");
    expect(await screen.findByText("começa em 25 dias · renovação")).toBeTruthy();
    cleanup();
    renderAt("/contratos?status=encerrados");
    expect(await screen.findByText("Nenhum contrato encerrado.")).toBeTruthy();
  });

  it("busca opera sobre o conjunto inteiro (não só a página) e mudar filtro volta à página 1", async () => {
    mocks.tables.contracts.push(...Array.from({ length: 40 }, (_, i) => k({ students: { name: null, full_name: i === 39 ? "Zeca Última Página" : `Extra ${i}` }, end_date: "2027-06-30" })));
    renderAt("/contratos?pagina=2");
    await waitFor(() => expect(names().length).toBeGreaterThan(0));
    const user = userEvent.setup();
    await user.type(screen.getByRole("textbox", { name: "Buscar aluno" }), "Zeca");
    await waitFor(() => expect(names()).toEqual(["Zeca Última Página"]));
    expect(screen.getByTestId("where").textContent).not.toContain("pagina");
  });

  it("filtro de fim até 30 dias", async () => {
    renderAt("/contratos?fim=30");
    // vigentes com fim de 07/12 a 06/01: 20/12 e 31/12 (o de 20/01 fica de fora)
    await waitFor(() => expect(names()).toEqual(["Bia Termina Antes", "Caio Bolsista"]));
  });

  it("faixa de Rematrícula com a definição do painel anterior e 'faltam N dias'", async () => {
    renderAt();
    const strip = await screen.findByTestId("renewal-strip");
    // na janela de 90 dias: os 3 vigentes (fim até 07/03/2027); 1 já renovado (o agendado aponta para ele)
    expect(strip.textContent).toContain("1 de 3 contratos já renovados");
    expect(strip.textContent).toContain("2 contratos sem renovação · faltam 13 dias para o primeiro terminar");
    expect(within(strip).getByRole("progressbar").getAttribute("aria-valuenow")).toBe("33");
    expect(within(strip).getByRole("link", { name: "Abrir rematrícula" }).getAttribute("href")).toBe("/rematricula");
  });

  it("cartão clicável aplica o chip", async () => {
    renderAt();
    await waitFor(() => expect(names()).toHaveLength(3));
    await userEvent.setup().click(screen.getByText("Agendados", { selector: "span, p, div" }).closest("button")!);
    await waitFor(() => expect(screen.getByTestId("where").textContent).toContain("status=agendados"));
  });

  it("menu do contrato cancelado só tem Editar", async () => {
    renderAt("/contratos?status=cancelados");
    await waitFor(() => expect(names()).toHaveLength(2));
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Ações do contrato de Davi Cancelado Depois" }));
    const items = (await screen.findAllByRole("menuitem")).map((m) => m.textContent);
    expect(items).toEqual(["Editar"]);
  });

  it("erro de carga: 'Não carregou' com tentar de novo, sem zeros nem tabela", async () => {
    mocks.fail = true;
    renderAt();
    expect(await screen.findByText(/Não carregou a lista de contratos/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Tentar de novo" })).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Situação do contrato" })).toBeNull();
    expect(screen.queryByText("0")).toBeNull();
    mocks.fail = false;
    await userEvent.setup().click(screen.getByRole("button", { name: "Tentar de novo" }));
    await waitFor(() => expect(names()).toHaveLength(3));
  });
});
