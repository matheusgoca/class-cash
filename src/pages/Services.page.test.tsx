// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";

// Tela Serviços com escola fictícia. Relógio fixo: 07/12/2026 em São Paulo (dezembro em andamento).
const mocks = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, unknown>[]>, fail: false }));
vi.mock("@/contexts/SchoolContext", () => ({ useSchool: () => ({ schoolId: "school-1" }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/components/services/AddServiceChargeDialog", () => ({ AddServiceChargeDialog: () => null }));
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

import Services from "./Services";

const S = "school-1";
let n = 0;
const ch = (o: Record<string, unknown>) => ({
  id: `c${String(n++).padStart(3, "0")}`, school_id: S, description: null, amount: 100, status: "pending", due_date: "2026-12-10", paid_date: null,
  payment_method: null, student_id: `s${n}`, service_id: "uni", students: { full_name: `Aluno ${n}` }, school_services: { name: "Uniforme" }, ...o,
});
function Where() {
  return <output data-testid="where">{useLocation().search}</output>;
}
const renderAt = (url = "/servicos") =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Services />
      <Where />
    </MemoryRouter>,
  );
const norm = (t: string | null | undefined) => (t ?? "").replace(/\s/g, " ");
const card = (label: string) => norm(screen.getAllByText(label).map((el) => el.closest("button")).find((b) => b && /R\$|—/.test(b.textContent ?? ""))?.textContent);
const accentOf = (label: string) => screen.getAllByText(label).map((el) => el.closest("button")).find(Boolean)!.className;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-07T15:00:00Z"));
  n = 0;
  mocks.fail = false;
  mocks.tables = {
    service_charges: [
      ch({ due_date: "2026-12-02", status: "paid", paid_date: "2026-12-02", amount: 300, students: { full_name: "Ana Paga" } }),
      ch({ due_date: "2026-12-03", amount: 50, service_id: "pas", school_services: { name: "Passeio" }, students: { full_name: "Bia Atrasada" } }),
      ch({ due_date: "2026-12-20", amount: 40, student_id: "dup", students: { full_name: "Caio Avencer" } }),
      ch({ due_date: "2026-12-22", amount: 60, student_id: "dup", students: { full_name: "Caio Avencer" } }),
      ch({ due_date: "2026-11-10", status: "paid", paid_date: "2026-11-10", amount: 200 }),
      ch({ due_date: "2026-12-15", status: "cancelled", amount: 9999, students: { full_name: "Davi Cancelado" } }),
    ],
    school_services: [
      { id: "uni", school_id: S, name: "Uniforme", default_amount: 100, active: true, created_at: "2026-01-01" },
      { id: "pas", school_id: S, name: "Passeio", default_amount: 50, active: true, created_at: "2026-01-01" },
    ],
  };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Serviços no padrão", () => {
  it("mês em andamento: Em aberto = A vencer + Vencidas; Recebido sem % ('mês em andamento'); Vencidas em vermelho", async () => {
    renderAt();
    expect(await screen.findByText("Em andamento · dia 7 de 31")).toBeTruthy();
    await waitFor(() => expect(card("Em aberto")).toContain("R$ 150,00"));
    expect(card("Em aberto")).toBe("Em abertoR$ 150,003 cobranças · R$ 100,00 a vencer");
    expect(card("Recebido no mês")).toBe("Recebido no mêsR$ 300,001 cobrança paga no mêsmês em andamento");
    expect(card("Vencidas")).toBe("VencidasR$ 50,001 cobrança");
    expect(accentOf("Vencidas")).toContain("border-t-status-atraso");
    expect(card("Serviço com mais receita")).toBe("Serviço com mais receitaUniformeR$ 400,00 cobrados · R$ 100,00 em aberto · 2 alunos");
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("mês fechado: comparação neutra com o mês anterior; Vencidas zero em verde-claro", async () => {
    renderAt("/servicos?mes=2026-11");
    expect(await screen.findByText("Encerrado")).toBeTruthy();
    await waitFor(() => expect(card("Recebido no mês")).toContain("R$ 200,00"));
    // serviço 100% pago no mês encerrado continua na faixa, com R$ 0 em aberto
    expect(norm(screen.getByTestId("service-strip").textContent)).toContain("UniformeR$ 0,00 · 0 em aberto");
    expect(card("Serviço com mais receita")).toBe("Serviço com mais receitaUniformeR$ 200,00 cobrados · R$ 0,00 em aberto · 1 aluno");
    expect(card("Recebido no mês")).toContain("Sem base de comparação");
    expect(accentOf("Vencidas")).toContain("border-t-status-a-vencer");
  });

  it("chips com contagem, status pela função única, Receber só em não paga, cancelada em Todas sem ação (PR 7b)", async () => {
    renderAt();
    await screen.findByText("Bia Atrasada");
    const group = screen.getByRole("group", { name: "Situação" });
    expect(within(group).getAllByRole("button").map((b) => b.textContent!.replace(/\s+/g, " ").trim()).slice(0, 4))
      .toEqual(["Todas (5)", "Em aberto (3)", "Atrasadas (1)", "Pagas (1)"]);
    expect(screen.getByRole("button", { name: "Receber Passeio de Bia Atrasada" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Receber .* de Ana Paga/ })).toBeNull();
    expect(screen.getByText("paga em 02/12")).toBeTruthy();
    expect(screen.getByText("há 4 dias")).toBeTruthy();
    // cancelada aparece em Todas, com selo neutro e sem nenhuma ação
    const row = screen.getByText("Davi Cancelado").closest("tr") as HTMLElement;
    expect(within(row).getByText("Cancelada").closest("[data-tone]")?.getAttribute("data-tone")).toBe("neutro");
    expect(within(row).queryAllByRole("button")).toHaveLength(0);
  });

  it("cartão aplica o filtro pela URL; faixa por serviço filtra por serviço", async () => {
    renderAt();
    await screen.findByText("Bia Atrasada");
    const user = userEvent.setup();
    await user.click(screen.getAllByText("Vencidas").map((el) => el.closest("button")).find(Boolean)!);
    await waitFor(() => expect(screen.getByTestId("where").textContent).toContain("status=atrasadas"));
    const strip = screen.getByTestId("service-strip");
    expect(norm(strip.textContent)).toContain("UniformeR$ 100,00 · 2 em aberto");
    await user.click(within(strip).getByRole("button", { name: /Passeio/ }));
    await waitFor(() => expect(screen.getByTestId("where").textContent).toContain("servico=pas"));
  });

  it("abas Cobranças e Catálogo com contagem, na URL", async () => {
    renderAt();
    await screen.findByText("Bia Atrasada");
    expect(screen.getByRole("tab", { name: "Cobranças (5)" })).toBeTruthy();
    await userEvent.setup().click(screen.getByRole("tab", { name: "Catálogo (2)" }));
    await waitFor(() => expect(screen.getByTestId("where").textContent).toContain("aba=catalogo"));
  });

  it("erro de carga: 'Não carregou' com tentar de novo, sem zeros", async () => {
    mocks.fail = true;
    renderAt();
    expect(await screen.findByText(/Não carregou as cobranças/)).toBeTruthy();
    expect(screen.queryByText("R$ 0,00")).toBeNull();
    expect(screen.queryByRole("group", { name: "Situação" })).toBeNull();
    mocks.fail = false;
    await userEvent.setup().click(screen.getByRole("button", { name: "Tentar de novo" }));
    await screen.findByText("Bia Atrasada");
  });

  it("vazio: texto claro e botão de nova cobrança", async () => {
    mocks.tables.service_charges = [];
    renderAt();
    expect(await screen.findByText("Nenhuma cobrança de serviço lançada ainda.")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Nova cobrança" }).length).toBe(2);
  });

  it("busca muda a URL e volta à página 1", async () => {
    renderAt("/servicos?pagina=2");
    await screen.findAllByRole("row");
    await userEvent.setup().type(screen.getByRole("textbox", { name: "Buscar aluno ou serviço" }), "Bia");
    await waitFor(() => expect(screen.getByTestId("where").textContent).toContain("search=Bia"));
    expect(screen.getByTestId("where").textContent).not.toContain("pagina");
  });
});
