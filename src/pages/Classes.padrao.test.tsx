// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";

// Turmas no padrão (PR 9c) com escola fictícia. Relógio fixo: 08/12/2026 (São Paulo); a saúde é a de dezembro.
const mocks = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  failTable: "" as string,
}));
vi.setConfig({ testTimeout: 15_000 });
vi.mock("@/contexts/SchoolContext", () => ({ useSchool: () => ({ schoolId: "school-1", school: { plan: "pro" } }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/integrations/supabase/client", async () => {
  const { createFakePostgrest } = await vi.importActual<typeof import("@/lib/fakePostgrest")>("@/lib/fakePostgrest");
  return {
    supabase: {
      from: (t: string) => {
        const fake = createFakePostgrest(mocks.tables);
        if (mocks.failTable === t) fake.failOn(t, 0, { message: "rede" });
        return fake.client.from(t);
      },
    },
  };
});

import Classes from "./Classes";

const S = "school-1";
const teacher = (id: string, name: string) => ({ id, full_name: name, email: null, status: "active" });
const cl = (id: string, name: string, max: number | null, teachers: ReturnType<typeof teacher>[] = []) => ({
  id, school_id: S, name, color: "#336699", max_capacity: max, monthly_fee: 500,
  class_teachers: teachers.map((t) => ({ teacher_id: t.id, weekly_hours: null, teachers: t })),
});
function students(classId: string, n: number) {
  const list = Array.from({ length: n }, (_, i) => ({ id: `${classId}-${i}`, school_id: S, status: "active" }));
  return { list, enrolls: list.map((s) => ({ student_id: s.id, class_id: classId })) };
}

const ANA = teacher("t1", "Ana");
const BIA = teacher("t2", "Bia");

function seed(classes: ReturnType<typeof cl>[], active: Record<string, number>, extra: Record<string, unknown>[] = []) {
  const parts = Object.entries(active).map(([id, n]) => students(id, n));
  mocks.tables = {
    classes,
    students: parts.flatMap((p) => p.list),
    enrollments: parts.flatMap((p) => p.enrolls),
    tuitions: extra,
    teachers_directory: [],
  };
}

function Where() {
  const l = useLocation();
  return <output data-testid="url">{l.search}</output>;
}
const open = (url = "/turmas") => render(<MemoryRouter initialEntries={[url]}><Classes /><Where /></MemoryRouter>);
const url = () => new URLSearchParams(screen.getByTestId("url").textContent ?? "");
const norm = (t: string | null | undefined) => (t ?? "").replace(/\s/g, " ");
const cardText = (label: string) => norm(screen.getAllByText(label, { selector: "span, p" }).find((e) => e.className.includes("text-[13px]"))?.parentElement?.textContent);
const names = () => screen.getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell")[0].textContent);

// A: 90% Excelente · B: 20% Crítico · C: sem capacidade, sem cobrança → Sem dados · D: capacidade 0, inadimplência 20% → Atenção
// E: 70% Bom, dois professores · F: 120% (acima da capacidade, nível Excelente)
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-08T15:00:00Z"));
  mocks.failTable = "";
  seed(
    [cl("a", "Turma A", 10, [ANA]), cl("b", "Turma B", 10), cl("c", "Turma C", null), cl("d", "Turma D", 0), cl("e", "Turma E", 10, [BIA, ANA]), cl("f", "Turma F", 10)],
    { a: 9, b: 2, c: 3, d: 15, e: 7, f: 12 },
    [
      { school_id: S, status: "paid", amount: 80, final_amount: 80, due_date: "2026-11-10", contracts: { class_id: "d" } },
      { school_id: S, status: "pending", amount: 20, final_amount: null, due_date: "2026-11-12", contracts: { class_id: "d" } },
    ],
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Turmas no padrão: cartões", () => {
  it("total, ocupação média só das turmas com capacidade, críticas e sem capacidade", async () => {
    open();
    await screen.findByText("Turma B");
    expect(cardText("Turmas")).toMatch(/6.*turmas cadastradas/);
    expect(cardText("Ocupação média")).toMatch(/75,0%.*4 turmas com capacidade/); // (9+2+7+12) ÷ 40
    expect(cardText("Turmas críticas")).toMatch(/1.*saúde Crítico em Dezembro de 2026/);
    expect(cardText("Sem capacidade definida")).toMatch(/2.*fora da ocupação média/); // C e D
  });

  it("nenhuma turma com capacidade: ocupação média vira traço, não 0%", async () => {
    seed([cl("c", "Turma C", null)], { c: 3 });
    open();
    await screen.findByText("Turma C");
    expect(cardText("Ocupação média")).toMatch(/—.*nenhuma turma com capacidade/);
  });

  it("o subtítulo diz o mês de referência e a janela da inadimplência", async () => {
    open();
    await screen.findByText("Turma B");
    expect(screen.getByText(/referência: Dezembro de 2026 · inadimplência: 3 últimos meses fechados \(set–nov\)/)).toBeTruthy();
  });

  it("o cartão 'Turmas críticas' filtra pelo status e o 'Sem capacidade definida' aplica o filtro à parte", async () => {
    const user = userEvent.setup();
    open();
    await screen.findByText("Turma B");
    await user.click(screen.getByRole("button", { name: /Turmas críticas/ }));
    expect(url().get("situacao")).toBe("critical");
    expect(names()).toEqual(["Turma B"]);
    await user.click(screen.getByRole("button", { name: /Turmas críticas/ }));
    expect(url().get("situacao")).toBeNull();
    await user.click(screen.getAllByRole("button", { name: /Sem capacidade definida/ })[0]);
    expect(url().get("capacidade")).toBe("sem");
    expect(names().sort()).toEqual(["Turma C", "Turma D"]);
  });
});

describe("Turmas no padrão: chips e filtros na URL", () => {
  it("Todas = Críticas + Atenção + Bom + Excelente + Sem dados", async () => {
    open();
    await screen.findByText("Turma B");
    const group = within(screen.getByRole("group", { name: "Saúde da turma" }));
    const count = (label: RegExp) => Number(/\((\d+)\)/.exec(group.getByRole("button", { name: label }).textContent!)![1]);
    const all = count(/^Todas/);
    expect(all).toBe(6);
    expect([count(/^Críticas/), count(/^Atenção/), count(/^Bom/), count(/^Excelente/), count(/^Sem dados/)]).toEqual([1, 1, 1, 2, 1]);
    expect(count(/^Críticas/) + count(/^Atenção/) + count(/^Bom/) + count(/^Excelente/) + count(/^Sem dados/)).toBe(all);
  });

  it("o botão 'Sem capacidade definida' fica fora do grupo de saúde, com a contagem", async () => {
    open();
    await screen.findByText("Turma B");
    const group = within(screen.getByRole("group", { name: "Saúde da turma" }));
    expect(group.queryByRole("button", { name: /Sem capacidade definida/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Sem capacidade definida (2)" })).toBeTruthy();
  });

  it("clicar no chip filtra, grava na URL e o link direto reproduz a tela", async () => {
    const user = userEvent.setup();
    open();
    await screen.findByText("Turma B");
    await user.click(screen.getByRole("button", { name: /^Excelente/ }));
    expect(url().get("situacao")).toBe("excellent");
    expect(names().sort()).toEqual(["Turma A", "Turma F"]);
    cleanup();
    open("/turmas?situacao=warning");
    await screen.findByText("Turma D");
    expect(names()).toEqual(["Turma D"]);
  });

  it("filtros se combinam; 'Limpar filtros' limpa os três", async () => {
    const user = userEvent.setup();
    open("/turmas?situacao=warning&capacidade=sem&search=turma");
    await screen.findByText("Turma D");
    expect(names()).toEqual(["Turma D"]);
    await user.click(screen.getByRole("button", { name: "Limpar filtros" }));
    expect(screen.getByTestId("url").textContent).toBe("");
    expect(names()).toHaveLength(6);
  });

  it("busca pelo nome do professor e mensagem sem resultado", async () => {
    const user = userEvent.setup();
    open();
    await screen.findByText("Turma B");
    await user.type(screen.getByRole("textbox", { name: "Buscar turma" }), "bia");
    expect(names()).toEqual(["Turma E"]);
    await user.clear(screen.getByRole("textbox", { name: "Buscar turma" }));
    await user.type(screen.getByRole("textbox", { name: "Buscar turma" }), "zzz");
    expect(await screen.findByText("Nenhuma turma com esses filtros.")).toBeTruthy();
  });

  it("valor desconhecido na URL cai em Todas", async () => {
    open("/turmas?situacao=lixo");
    await screen.findByText("Turma B");
    expect(names()).toHaveLength(6);
  });
});

describe("Turmas no padrão: tabela", () => {
  it("ordem padrão da mais crítica para a melhor; selos com o vocabulário do Dashboard", async () => {
    open();
    await screen.findByText("Turma B");
    expect(names()).toEqual(["Turma B", "Turma D", "Turma E", "Turma A", "Turma F", "Turma C"]);
    const badges = screen.getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell")[4].textContent);
    expect(badges).toEqual(["Crítico", "Atenção", "Bom", "Excelente", "Excelente", "Sem dados"]);
  });

  it("capacidade vazia ou zero mostra 'Sem capacidade', nunca '15/—'", async () => {
    open();
    await screen.findByText("Turma B");
    expect(screen.getAllByTestId("sem-capacidade")).toHaveLength(2);
    expect(document.body.textContent).not.toMatch(/\d+\s*\/\s*—/);
    expect(screen.getAllByTestId("ocupacao")).toHaveLength(4);
  });

  it("acima da capacidade: aviso na coluna Alunos/vagas, com o selo de saúde igual ao do Dashboard", async () => {
    open();
    await screen.findByText("Turma F");
    const linha = screen.getAllByRole("row").find((r) => within(r).queryByText("Turma F"))!;
    expect(within(linha).getByTestId("acima-da-capacidade")).toBeTruthy();
    expect(within(linha).getByText("12/10")).toBeTruthy();
    expect(within(linha).getByText("Excelente")).toBeTruthy();
  });

  it("turma sem professor e turma com vários professores", async () => {
    open();
    await screen.findByText("Turma B");
    const linha = (nome: string) => screen.getAllByRole("row").find((r) => within(r).queryByText(nome))!;
    expect(within(linha("Turma B")).getByTestId("sem-professor")).toBeTruthy();
    expect(within(linha("Turma E")).getByTestId("professores").textContent).toBe("AnaBia");
  });

  it("inadimplência de 3 meses é a do Dashboard: 20% na turma D; sem cobrança vencida, 'Sem histórico de cobrança'", async () => {
    open();
    await screen.findByText("Turma B");
    const linha = (nome: string) => screen.getAllByRole("row").find((r) => within(r).queryByText(nome))!;
    expect(within(linha("Turma D")).getByTestId("inadimplencia").textContent).toBe("20,0%");
    expect(within(linha("Turma A")).getByTestId("inadimplencia").textContent).toBe("Sem histórico de cobrança");
  });

  it("cada linha tem 'Ver saúde' para o Dashboard na turma", async () => {
    open();
    await screen.findByText("Turma B");
    expect(screen.getByRole("link", { name: "Ver saúde: Turma B" }).getAttribute("href")).toBe("/?turma=b");
  });

  it("Pager de 30 por página", async () => {
    const many = Array.from({ length: 35 }, (_, i) => cl(`m${i}`, `Turma ${String(i + 1).padStart(2, "0")}`, 10));
    seed(many, {});
    open();
    await screen.findByText("Turma 01");
    expect(names()).toHaveLength(30);
    expect(screen.getByText("1–30 de 35")).toBeTruthy();
  });
});

describe("Turmas no padrão: estados", () => {
  it("sem turmas: mensagem e botão 'Nova turma'", async () => {
    seed([], {});
    open();
    expect(await screen.findByText("Nenhuma turma cadastrada")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Nova turma" }).length).toBeGreaterThanOrEqual(1);
    expect(cardText("Turmas")).toMatch(/0.*turmas cadastradas/);
  });

  it("falha de carga: um aviso com 'Tentar de novo' e os indicadores em 'Não carregou', nunca zeros", async () => {
    mocks.failTable = "classes";
    vi.spyOn(console, "error").mockImplementation(() => {});
    const user = userEvent.setup();
    open();
    expect(await screen.findByText(/Não carregou a lista de turmas/)).toBeTruthy();
    expect(screen.getAllByText("Não carregou").length).toBe(4);
    expect(screen.queryByRole("table")).toBeNull();
    mocks.failTable = "";
    await user.click(screen.getByRole("button", { name: /Tentar de novo/ }));
    await screen.findByText("Turma B");
    expect(screen.queryByText("Não carregou")).toBeNull();
  });

  it("falha na busca da inadimplência também derruba a carga (nada de saúde falsa)", async () => {
    mocks.failTable = "tuitions";
    vi.spyOn(console, "error").mockImplementation(() => {});
    open();
    expect(await screen.findByText(/Não carregou a lista de turmas/)).toBeTruthy();
  });

  it("carregando: esqueleto, sem tabela de dados nem números", async () => {
    open();
    expect(screen.queryByText("Turma B")).toBeNull();
    await waitFor(() => expect(screen.getByText("Turma B")).toBeTruthy());
  });
});
