// @vitest-environment jsdom
// Rematrícula no padrão (PR 8): cartões, barra, chips, prazo, seleção e lote. Escola fictícia; relógio fixo 07/12/2026.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import type { RenewalData } from "@/lib/renewalData";
import type { RenewalContract } from "@/lib/renewal";

const mocks = vi.hoisted(() => ({ fetch: vi.fn(), batch: { open: false, sources: [] as { id: string }[] } }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/lib/renewalData", () => ({ fetchRenewalData: mocks.fetch }));
vi.mock("@/lib/renewalApi", () => ({ setRenewalDecision: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn() } }));
vi.mock("@/contexts/SchoolContext", () => ({ useSchool: () => ({ schoolId: "s1" }) }));
// O diálogo de lote não muda nesta PR: aqui só conferimos com quais contratos ele abre.
vi.mock("@/components/renewal/BatchRenewalDialog", () => ({
  BatchRenewalDialog: ({ open, sources }: { open: boolean; sources: { id: string }[] }) => {
    mocks.batch = { open, sources };
    return open ? <div data-testid="batch-dialog">{`lote com ${sources.length}`}</div> : null;
  },
}));

import Renewal from "./Renewal";

vi.setConfig({ testTimeout: 15_000 });

let n = 0;
const contract = (o: Partial<RenewalContract> = {}): RenewalContract => {
  n += 1;
  return {
    id: `k${String(n).padStart(3, "0")}`, student_id: `st${n}`, student_name: `Aluno ${String(n).padStart(3, "0")}`, class_id: "t1", class_name: "Turma 1",
    start_date: "2026-01-01", end_date: "2026-12-31", monthly_amount: 1000, discount: 0, final_amount: 1000, due_day: 5, period: "integral", ...o,
  };
};
const decide = (cs: RenewalContract[], status: "contacted" | "will_renew" | "will_not_renew") =>
  Object.fromEntries(cs.map((c) => [c.id, { contract_id: c.id, status, reason: status === "will_not_renew" ? ("price" as const) : null, note: null }]));

function scenario() {
  n = 0;
  const renewed = [contract({ final_amount: 1500 }), contract({ final_amount: 500 })];
  const willRenew = Array.from({ length: 33 }, () => contract({ final_amount: 100 })); // passa de uma página (30)
  const contacted = [contract({ final_amount: 700, class_id: "t2", class_name: "Turma 2" })];
  const willNot = [contract({ final_amount: 400 })];
  const none = [contract({ end_date: "2027-01-20", final_amount: 0, discount: 100 }), contract({ end_date: "2027-01-10", final_amount: 300 })];
  const data: RenewalData = {
    contracts: [...renewed, ...willRenew, ...contacted, ...willNot, ...none],
    renewedIds: new Set(renewed.map((c) => c.id)),
    decisions: { ...decide(willRenew, "will_renew"), ...decide(contacted, "contacted"), ...decide(willNot, "will_not_renew") },
    classes: [{ id: "t1", name: "Turma 1", max_capacity: null }, { id: "t2", name: "Turma 2", max_capacity: null }],
    activeByClass: {},
    services: [],
  };
  return { data, renewed, willRenew, contacted, willNot, none };
}

function Where() {
  return <output data-testid="where">{useLocation().search}</output>;
}
const renderAt = (url = "/rematricula") =>
  render(<MemoryRouter initialEntries={[url]}><Renewal /><Where /></MemoryRouter>);
const norm = (t: string | null | undefined) => (t ?? "").replace(/\s/g, " ");
const card = (label: string) => norm(screen.getAllByText(label).map((el) => el.closest("button")).find((b) => b && /R\$/.test(b.textContent ?? ""))?.textContent);
const ready = () => screen.findByRole("button", { name: /^Todos \(\d+\)$/ });
const chipTexts = () => within(screen.getByRole("group", { name: "Estado da rematrícula" })).getAllByRole("button").map((b) => norm(b.textContent));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-07T15:00:00Z"));
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => {};
  Element.prototype.scrollIntoView ??= () => {};
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
  mocks.fetch.mockResolvedValue(scenario().data);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe("Rematrícula no padrão (PR 8)", () => {
  it("cartões em R$/mês com contagem e %; chips e barra com o mesmo conjunto; cinco estados = Todos", async () => {
    renderAt();
    await ready();
    // 2 renovados (R$ 2.000), 33 vão renovar (R$ 3.300), 1 contatado (R$ 700), 1 não vai (R$ 400), 2 sem resposta (R$ 300; um é bolsa)
    expect(card("Renovado")).toBe("RenovadoR$ 2.000/mês2 contratos · 5% da janela");
    expect(card("Vai renovar")).toBe("Vai renovarR$ 3.300/mês33 contratos · 85% da janela");
    expect(card("Em conversa")).toBe("Em conversaR$ 700/mês1 contatado · 3% da janela · 2 sem resposta (R$ 300)");
    expect(card("Em risco")).toBe("Em riscoR$ 400/mês1 não vai renovar · 2% da janela");
    expect(chipTexts()).toEqual(["Todos (39)", "Sem resposta (2)", "Contatado (1)", "Vai renovar (33)", "Renovado (2)", "Não vai renovar (1)"]);
    const bar = screen.getByRole("img", { name: /Decisão das famílias/ });
    expect(bar.getAttribute("aria-label")).toBe(
      "Decisão das famílias na janela, 39 contratos: Renovado 2 (5%), Vai renovar 33 (85%), Contatado 1 (3%), Não vai renovar 1 (2%), Sem resposta 2 (5%)",
    );
    const widths = [...bar.querySelectorAll("span")].map((s) => parseFloat((s as HTMLElement).style.width));
    expect(Math.round(widths.reduce((a, b) => a + b, 0))).toBe(100);
  });

  it("a turma muda cartões, chips e barra juntos; a busca não muda os cartões", async () => {
    renderAt("/rematricula?turma=t2");
    await screen.findByText("Aluno 036");
    expect(chipTexts()[0]).toBe("Todos (1)");
    expect(card("Em conversa")).toContain("R$ 700/mês");
    expect(card("Vai renovar")).toContain("R$ 0/mês");
    cleanup();
    renderAt("/rematricula?search=001");
    await screen.findByText("Aluno 001"); // na busca
    expect(chipTexts()[0]).toBe("Todos (39)");
    expect(screen.queryByText("Aluno 002")).toBeNull();
  });

  it("chip de prazo: término mais próximo entre os não decididos, em vermelho até 30 dias", async () => {
    renderAt();
    await ready();
    const chip = screen.getByText("Faltam 24 dias para 31/12");
    expect(chip.getAttribute("data-tone")).toBe("perigo");
  });

  it("contrato já vencido e sem renovação: 'N contratos já venceram' em vermelho", async () => {
    const s = scenario();
    s.data.contracts.push({ ...contract({ end_date: "2026-12-06" }) });
    mocks.fetch.mockResolvedValue(s.data);
    renderAt();
    await ready();
    expect(screen.getByText("1 contrato já venceu").getAttribute("data-tone")).toBe("perigo");
    expect(screen.getByText("há 1 dia")).toBeTruthy();
  });

  it("ordem padrão: ação primeiro (término mais próximo, maior valor), depois Renovado e Não vai renovar", async () => {
    renderAt("/rematricula?pagina=2");
    await screen.findAllByRole("row");
    const names = screen.getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell")[1].textContent);
    // página 2: o resto dos 36 que pedem ação (término 31/12 antes dos de janeiro) e então os decididos
    expect(names.slice(-5)).toEqual(["Aluno 039", "Aluno 038", "Aluno 001", "Aluno 002", "Aluno 037"]);
  });

  it("clicar no cartão aplica o chip pela URL e volta à página 1; Limpar filtros só com filtro", async () => {
    renderAt("/rematricula?pagina=2");
    await screen.findAllByRole("row");
    expect(screen.queryByRole("button", { name: "Limpar filtros" })).toBeNull();
    const user = userEvent.setup();
    await user.click(screen.getAllByText("Em risco").map((el) => el.closest("button")).find(Boolean)!);
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("?estado=nao-vai-renovar"));
    expect(screen.getByRole("button", { name: "Limpar filtros" })).toBeTruthy();
    expect(screen.getAllByRole("row")).toHaveLength(2);
  });

  it("'Renovar todos que vão renovar' abre o lote com TODOS os Vai renovar (não só a página)", async () => {
    renderAt();
    await ready();
    await userEvent.setup().click(screen.getByRole("button", { name: "Renovar todos que vão renovar" }));
    expect((await screen.findByTestId("batch-dialog")).textContent).toBe("lote com 33");
    expect(mocks.batch.sources.map((c) => c.id).sort()).toEqual(scenario().willRenew.map((c) => c.id).sort());
  });

  it("sem nenhum Vai renovar: o botão fica desabilitado e explica", async () => {
    const s = scenario();
    s.data.decisions = decide(s.contacted, "contacted");
    mocks.fetch.mockResolvedValue(s.data);
    renderAt();
    await ready();
    const btn = screen.getByRole("button", { name: "Renovar todos que vão renovar" }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(screen.getByText('Nenhum contrato em "Vai renovar" nesta janela.')).toBeTruthy();
    expect(screen.queryByTestId("batch-bar")).toBeNull(); // sem seleção, sem barra de lote
  });

  it("abre sem seleção; selecionados fora da lista atual aparecem no aviso; N do botão = N do lote; Limpar filtros mantém a seleção", async () => {
    renderAt();
    await ready();
    expect(screen.queryByTestId("batch-bar")).toBeNull();
    const user = userEvent.setup();
    await user.click(screen.getByRole("checkbox", { name: "Selecionar Aluno 036" })); // contatado, página 1
    expect(within(screen.getByTestId("batch-bar")).getByText("1 selecionado")).toBeTruthy();
    // troca de chip: Aluno 036 sai da lista, continua selecionado
    await user.click(screen.getByRole("button", { name: "Vai renovar (33)" }));
    await waitFor(() => expect(norm(screen.getByTestId("batch-bar").textContent)).toContain("1 selecionado (1 fora da lista atual)"));
    // "Selecionar todos que vão renovar": todos os 33 da janela, não só os 30 da página
    await user.click(within(screen.getByTestId("batch-bar")).getByRole("button", { name: "Selecionar todos que vão renovar" }));
    expect(norm(screen.getByTestId("batch-bar").textContent)).toContain("33 selecionados (3 fora da lista atual)");
    await user.click(within(screen.getByTestId("batch-bar")).getByRole("button", { name: "Renovar selecionados (33)" }));
    expect((await screen.findByTestId("batch-dialog")).textContent).toBe("lote com 33");
    expect(mocks.batch.sources).toHaveLength(33);
    // Limpar filtros não limpa a seleção
    await user.click(screen.getByRole("button", { name: "Limpar filtros" }));
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe(""));
    expect(norm(screen.getByTestId("batch-bar").textContent)).toMatch(/^33 selecionados/);
    await user.click(within(screen.getByTestId("batch-bar")).getByRole("button", { name: "Limpar seleção" }));
    expect(screen.queryByTestId("batch-bar")).toBeNull();
  });

  it("seleção preservada entre páginas: a de outra página conta como fora da lista", async () => {
    renderAt();
    await ready();
    const user = userEvent.setup();
    await user.click(screen.getByRole("checkbox", { name: "Selecionar Aluno 036" }));
    await user.click(screen.getByRole("button", { name: "Próxima página" }));
    await waitFor(() => expect(screen.getByTestId("where").textContent).toContain("pagina=2"));
    expect(norm(screen.getByTestId("batch-bar").textContent)).toContain("1 selecionado (1 fora da lista atual)");
    expect(within(screen.getByTestId("batch-bar")).getByRole("button", { name: "Renovar selecionados (1)" })).toBeTruthy();
  });

  it("erro de carga: 'Não carregou' nos cartões e um único Tentar de novo, sem zeros", async () => {
    mocks.fetch.mockRejectedValueOnce(new Error("rede"));
    renderAt();
    expect(await screen.findByText(/Não carregou a rematrícula/)).toBeTruthy();
    expect(screen.getAllByText("Não carregou")).toHaveLength(4);
    expect(screen.queryByText(/R\$ 0/)).toBeNull();
    expect(screen.queryByRole("group", { name: "Estado da rematrícula" })).toBeNull();
    expect(screen.getAllByRole("button", { name: "Tentar de novo" })).toHaveLength(1);
  });
});
