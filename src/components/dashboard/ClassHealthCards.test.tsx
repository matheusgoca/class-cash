// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

type Call = { table: string; filters: [string, string, unknown][] };

const mocks = vi.hoisted(() => ({ calls: [] as Call[], data: {} as Record<string, unknown[]> }));

vi.mock("@/contexts/SchoolContext", () => ({ useSchool: () => ({ schoolId: "school-1" }) }));
// Servidor PostgREST falso (filtros, ordem, range e o corte de 1.000 linhas do Supabase), montado a cada consulta com os
// dados atuais do teste. As mensalidades "pagas no mês" e "da janela de inadimplência" ficam na mesma tabela, como no banco.
vi.mock("@/integrations/supabase/client", async () => {
  const { createFakePostgrest } = await vi.importActual<typeof import("@/lib/fakePostgrest")>("@/lib/fakePostgrest");
  const withSchool = (rows: unknown[] = []) => rows.map((r) => ({ school_id: "school-1", ...(r as object) }));
  const from = (table: string) => {
    const d = mocks.data;
    const fake = createFakePostgrest({
      ...Object.fromEntries(Object.entries(d).map(([k, v]) => [k, withSchool(v)])),
      tuitions: withSchool([...(d.tuitions_paid ?? []), ...(d.tuitions_12m ?? [])]),
    });
    const q = fake.client.from(table);
    mocks.calls.push(fake.calls[0] as unknown as Call);
    return q;
  };
  return { supabase: { from } };
});

import { ClassHealthCards } from "./ClassHealthCards";
import { CHIP_COLORS } from "@/lib/classHealthColors";

// Relógio fixo: os vencimentos dos cenários (05/10/2026) só contam como vencidos com "hoje" depois deles.
// Só o Date é falso (userEvent e o Radix seguem com timers reais).
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(new Date("2026-11-20T15:00:00Z"));

afterEach(() => {
  cleanup();
  mocks.calls.length = 0;
  mocks.data = {};
});

const renderCards = (month = "2026-11") =>
  render(
    <MemoryRouter>
      <ClassHealthCards selectedMonth={month} />
    </MemoryRouter>,
  );

const cardOf = async () => (await screen.findByTestId("class-health-card")) as HTMLElement;

/** Cenário base: 4 vagas, 2 ativos (1 com contrato de 600), 1 inativo; recebido 600 + serviço 50. */
function seed() {
  mocks.data = {
    classes: [{ id: "A", name: "1º Ano", color: "#111111", max_capacity: 4, monthly_fee: 800, class_teachers: [] }],
    students: [
      { id: "s1", status: "active" },
      { id: "s2", status: "active" },
      { id: "s3", status: "inactive" },
    ],
    enrollments: [
      { student_id: "s1", class_id: "A" },
      { student_id: "s2", class_id: "A" },
      { student_id: "s3", class_id: "A" },
    ],
    contracts: [{ student_id: "s1", class_id: "A", status: "active", start_date: "2026-02-01", end_date: "2026-12-31", final_amount: 600 }],
    tuitions_paid: [
      { amount: 600, final_amount: 600, status: "paid", due_date: "2026-10-05", paid_date: "2026-11-03", contracts: { class_id: "A" } },
    ],
    service_charges: [{ amount: 50, student_id: "s1", status: "paid", paid_date: "2026-11-10" }],
    tuitions_12m: [],
    teachers_directory: [],
  };
}

/** Turma com `active` alunos ativos, todos com contrato, sobre `capacity` vagas; inadimplência pelo par pago/vencido. */
function seedClass({ capacity, active, paid = 0, overdue = 0 }: { capacity: number; active: number; paid?: number; overdue?: number }) {
  const ids = Array.from({ length: active }, (_, i) => `s${i}`);
  const tuitions12m = [];
  if (paid) tuitions12m.push({ amount: paid, final_amount: paid, status: "paid", due_date: "2026-10-05", contracts: { class_id: "A" } });
  if (overdue) tuitions12m.push({ amount: overdue, final_amount: null, status: "overdue", due_date: "2026-10-05", contracts: { class_id: "A" } });
  mocks.data = {
    classes: [{ id: "A", name: "1º Ano", color: null, max_capacity: capacity, monthly_fee: 500, class_teachers: [] }],
    students: ids.map((id) => ({ id, status: "active" })),
    enrollments: ids.map((id) => ({ student_id: id, class_id: "A" })),
    contracts: ids.map((id) => ({ student_id: id, class_id: "A", status: "active", start_date: "2026-01-01", end_date: "2026-12-31", final_amount: 500 })),
    tuitions_paid: [],
    service_charges: [],
    tuitions_12m: tuitions12m,
    teachers_directory: [],
  };
}

const norm = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
const chipKinds = (card: HTMLElement) => within(card).getAllByTestId(/^chip-/).map((el) => el.dataset.testid);

describe("ClassHealthCards: estrutura do card (mockup aprovado)", () => {
  it("borda, cabeçalho, bloco principal, legenda, alunos ativos e etiquetas", async () => {
    seed();
    renderCards();
    const card = await cardOf();
    const c = within(card);

    // 1. borda de 5px na cor do status (Atenção)
    const border = c.getByTestId("status-border");
    expect(border.className).toMatch(/h-\[5px\]/);
    expect(border.style.backgroundColor).toBe("rgb(224, 160, 48)"); // #E0A030
    expect(c.getByTestId("status-badge").style.backgroundColor).toBe("rgb(224, 160, 48)");

    // 2. cabeçalho: nome, selo e professores; nada mais (nenhuma etiqueta nem bolinha)
    const header = c.getByTestId("card-header");
    expect(header.textContent).toBe("1º AnoAtençãoSem professor");
    expect(within(header).queryAllByTestId(/^chip-/)).toHaveLength(0);
    expect(header.querySelectorAll(".rounded-full")).toHaveLength(1); // só o selo

    // 3. bloco principal
    expect(c.getByText("Recebido no mês")).toBeTruthy();
    expect(norm(c.getByTestId("received-value").textContent)).toBe("R$ 650");
    expect(c.getByTestId("revenue-bar").className).toMatch(/h-\[10px\]/);
    expect(c.getByTestId("revenue-bar").style.backgroundColor).toBe("rgb(221, 227, 224)"); // #DDE3E0
    expect(c.getByTestId("bar-received").style.backgroundColor).toBe("rgb(47, 107, 95)"); // #2F6B5F
    expect(c.getByTestId("bar-to-receive").style.backgroundColor).toBe("rgb(141, 184, 166)"); // #8DB8A6
    expect(c.getByTestId("bar-received").style.width).toBe("25%");
    expect(c.getByTestId("bar-to-receive").style.width).toBe("0%");
    expect(norm(c.getByTestId("potential-line").textContent)).toBe("25% do potencial da turma (R$ 2.400)");

    // 5. linha de alunos ativos
    expect(c.getByTestId("active-students-row").textContent).toBe("Alunos ativos2/4");

    // 6/7. etiquetas: ocupação 50% (Atenção) e 1 aluno sem contrato (neutra), nessa ordem
    expect(c.getByTestId("chip-occupancy").textContent).toBe("Ocupação baixa · 50%");
    expect(c.getByTestId("chip-without-contract").textContent).toBe("1 aluno sem contrato ativo");
    expect(c.getByTestId("chip-without-contract").dataset.tone).toBe("neutral");
    expect(chipKinds(card)).toEqual(["chip-occupancy", "chip-without-contract"]);
    expect(c.getByTestId("alert-chips").className).toMatch(/mt-auto/);
  });

  it("legenda: 3 colunas iguais, rótulo em cima e valor em R$ sem centavos embaixo; Recebido limitado ao contratado", async () => {
    seed();
    renderCards();
    const c = within(await cardOf());
    const legend = c.getByTestId("bar-legend");
    expect(legend.className).toContain("grid-cols-[repeat(3,minmax(0,1fr))]");
    expect(legend.children).toHaveLength(3);
    const cell = (id: string) => {
      const el = c.getByTestId(id);
      const [label, value] = Array.from(el.children) as HTMLElement[];
      return { el, label: norm(label.textContent), value: norm(value.textContent), valueEl: value, labelEl: label };
    };
    const received = cell("legend-received");
    const toReceive = cell("legend-to-receive");
    const idle = cell("legend-idle");
    expect([received.label, toReceive.label, idle.label]).toEqual(["Recebido", "A receber", "Vagas"]);
    // recebido no mês = 650 (600 de mensalidade + 50 de serviço), contratado 600: o segmento fica em 600
    expect([received.value, toReceive.value, idle.value]).toEqual(["R$ 600", "R$ 0", "R$ 1.800"]);
    expect(received.el.getAttribute("title")).toBe("limitado ao contratado");
    for (const x of [received, toReceive, idle]) {
      expect(x.valueEl.className).toMatch(/font-bold/);
      expect(x.valueEl.className).toMatch(/whitespace-nowrap/);
      expect(x.labelEl.className).toMatch(/whitespace-nowrap/);
    }
  });

  it("Recebido sem tooltip quando não passa do contratado", async () => {
    seed();
    mocks.data.service_charges = [];
    renderCards();
    const el = within(await cardOf()).getByTestId("legend-received");
    expect(el.getAttribute("title")).toBeNull();
    expect(norm(el.textContent)).toBe("RecebidoR$ 600");
  });

  it("professores longos ficam numa linha com reticências e nome completo no title", async () => {
    seed();
    const long = ["Maria Aparecida dos Santos Albuquerque", "José Carlos de Oliveira Figueiredo", "Ana Beatriz Nogueira"];
    mocks.data.classes = [
      { id: "A", name: "1º Ano", color: null, max_capacity: 4, monthly_fee: 800, class_teachers: long.map((_, i) => ({ teacher_id: `t${i}` })) },
    ];
    mocks.data.teachers_directory = long.map((full_name, i) => ({ id: `t${i}`, full_name }));
    renderCards();
    const c = within(await cardOf());
    const t = c.getByTestId("card-teachers");
    expect(t.textContent).toBe(`Prof. ${long.join(", ")}`);
    expect(t.getAttribute("title")).toBe(`Prof. ${long.join(", ")}`);
    expect(t.className).toMatch(/truncate/);
    expect(t.className).toMatch(/whitespace-nowrap/);
    expect(within(c.getByTestId("card-header")).queryAllByTestId(/^chip-/)).toHaveLength(0);
  });

  it("os blocos antigos não aparecem no card", async () => {
    seed();
    renderCards();
    const card = await cardOf();
    const text = card.textContent!;
    expect(text).not.toMatch(/Ocupação da turma/);
    expect(text).not.toMatch(/Receita contratada/);
    expect(text).not.toMatch(/possível/);
    expect(text).not.toMatch(/Recebida no mês/);
    expect(text).not.toMatch(/Inadimplência da turma/);
    expect(text).not.toMatch(/vagas ociosas/i);
    expect(card.querySelector('[role="progressbar"]')).toBeNull(); // a barra de ocupação saiu
    expect(card.querySelectorAll('[role="img"]')).toHaveLength(1); // só a barra de composição
    expect(card.querySelector("svg")).toBeNull(); // nem ícones (o aviso de inadimplência virou etiqueta)
    // nenhuma bolinha colorida ao lado do nome
    expect(within(card).getByTestId("card-title").children).toHaveLength(0);
  });

  it("valor principal sem centavos", async () => {
    seed();
    mocks.data.tuitions_paid = [
      { amount: 600, final_amount: 599.6, status: "paid", due_date: "2026-11-05", paid_date: "2026-11-05", contracts: { class_id: "A" } },
    ];
    mocks.data.service_charges = [];
    renderCards();
    expect(norm((await screen.findByTestId("received-value")).textContent)).toBe("R$ 600");
  });

  it("cores do selo por status", async () => {
    seedClass({ capacity: 10, active: 9, paid: 60, overdue: 40 }); // inadimplência 40% → Crítico
    renderCards();
    const c = within(await cardOf());
    expect(c.getByTestId("status-badge").textContent).toBe("Crítico");
    expect(c.getByTestId("status-border").style.backgroundColor).toBe("rgb(214, 69, 51)"); // borda #D64533 (mockup)
    expect(c.getByTestId("status-badge").style.backgroundColor).toBe("rgb(201, 64, 46)"); // selo #C9402E (contraste AA)
    expect(c.getByTestId("status-badge").style.color).toBe("rgb(255, 255, 255)");
  });

  it("classes das etiquetas usam os mesmos hex de CHIP_COLORS (contraste testado em classHealthColors)", async () => {
    seedClass({ capacity: 20, active: 10, paid: 64, overdue: 36 });
    mocks.data.contracts = (mocks.data.contracts as unknown[]).slice(2);
    renderCards();
    const card = await cardOf();
    for (const [id, tone] of [["chip-delinquency", "critical"], ["chip-occupancy", "warning"], ["chip-without-contract", "neutral"]] as const) {
      const chip = within(card).getByTestId(id);
      const c = CHIP_COLORS[tone];
      expect(chip.className).toContain(`bg-[${c.bg}]`);
      expect(chip.className).toContain(`border-[${c.border}]`);
      expect(chip.querySelector("span")!.className).toContain(`bg-[${c.dot}]`);
    }
  });
});

describe("etiqueta de ocupação baixa", () => {
  it("ausente com 72% (Infantil B)", async () => {
    seedClass({ capacity: 25, active: 18 });
    renderCards();
    const card = await cardOf();
    expect(within(card).getByTestId("active-students-row").textContent).toBe("Alunos ativos18/25");
    expect(within(card).queryByTestId("chip-occupancy")).toBeNull();
  });

  it("presente com 54%, cor de Atenção", async () => {
    seedClass({ capacity: 50, active: 27 });
    renderCards();
    const chip = within(await cardOf()).getByTestId("chip-occupancy");
    expect(chip.textContent).toBe("Ocupação baixa · 54%");
    expect(chip.dataset.tone).toBe("warning");
    expect(chip.className).toMatch(/border-\[#E0A030\]/);
    expect(chip.className).toMatch(/text-\[#14201C\]/);
    expect(chip.querySelector("span")!.className).toMatch(/h-\[7px\] w-\[7px\].*bg-\[#E0A030\]/);
  });

  it("abaixo de 40%: cor de Crítico", async () => {
    seedClass({ capacity: 10, active: 3 });
    renderCards();
    const chip = within(await cardOf()).getByTestId("chip-occupancy");
    expect(chip.textContent).toBe("Ocupação baixa · 30%");
    expect(chip.dataset.tone).toBe("critical");
    expect(chip.className).toMatch(/border-\[#D64533\]/);
  });
});

describe("etiqueta de inadimplência (3 meses)", () => {
  it.each([
    [95, 5],
    [88, 12],
  ])("ausente com pagas %s e vencidas %s", async (paid, overdue) => {
    seedClass({ capacity: 10, active: 9, paid, overdue });
    renderCards();
    const card = await cardOf();
    expect(within(card).queryByTestId("chip-delinquency")).toBeNull();
    expect(within(card).queryByTestId("chip-no-billing")).toBeNull();
  });

  it("presente com 24,7%, cor de Atenção", async () => {
    seedClass({ capacity: 10, active: 9, paid: 75.3, overdue: 24.7 });
    renderCards();
    const chip = within(await cardOf()).getByTestId("chip-delinquency");
    expect(chip.textContent).toBe("Inadimplência 24,7% · 3 meses");
    expect(chip.dataset.tone).toBe("warning");
    expect(chip.className).toMatch(/border-\[#E0A030\]/);
  });

  it("30% ou mais: cor de Crítico", async () => {
    seedClass({ capacity: 10, active: 9, paid: 60, overdue: 40 });
    renderCards();
    const chip = within(await cardOf()).getByTestId("chip-delinquency");
    expect(chip.textContent).toBe("Inadimplência 40% · 3 meses");
    expect(chip.dataset.tone).toBe("critical");
    expect(chip.className).toMatch(/border-\[#D64533\]/);
  });
});

describe("ordem das etiquetas", () => {
  it("três alertas (Médio C): inadimplência crítica, ocupação baixa em Atenção, depois a informativa", async () => {
    seedClass({ capacity: 20, active: 10, paid: 64, overdue: 36 });
    mocks.data.contracts = (mocks.data.contracts as unknown[]).slice(2);
    renderCards();
    const card = await cardOf();
    expect(chipKinds(card)).toEqual(["chip-delinquency", "chip-occupancy", "chip-without-contract"]);
    expect(within(card).getByTestId("chip-delinquency").dataset.tone).toBe("critical");
    expect(within(card).getByTestId("chip-occupancy").dataset.tone).toBe("warning");
    expect(within(card).getByTestId("chip-without-contract").textContent).toBe("2 alunos sem contrato ativo");
  });

  it("ocupação crítica e inadimplência em Atenção: a ocupação vem primeiro", async () => {
    seedClass({ capacity: 10, active: 3, paid: 80, overdue: 20 });
    renderCards();
    expect(chipKinds(await cardOf())).toEqual(["chip-occupancy", "chip-delinquency"]);
  });
});

describe("Sem alertas", () => {
  it("aparece em verde-claro quando nenhuma etiqueta se aplica", async () => {
    seedClass({ capacity: 10, active: 9, paid: 98, overdue: 2 });
    renderCards();
    const c = within(await cardOf());
    const chip = c.getByTestId("chip-ok");
    expect(chip.textContent).toBe("Sem alertas");
    expect(chip.dataset.tone).toBe("ok");
    expect(chip.className).toMatch(/border-\[#5FB871\]/);
    expect(c.getAllByTestId(/^chip-/)).toHaveLength(1);
  });

  it("não aparece quando há aluno sem contrato", async () => {
    seedClass({ capacity: 10, active: 9, paid: 98, overdue: 2 });
    mocks.data.contracts = (mocks.data.contracts as unknown[]).slice(1);
    renderCards();
    const c = within(await cardOf());
    expect(c.queryByTestId("chip-ok")).toBeNull();
    expect(c.getByTestId("chip-without-contract").textContent).toBe("1 aluno sem contrato ativo");
  });
});

describe("texto abaixo da barra: X = recebido (limitado ao contratado) ÷ potencial, Y = potencial", () => {
  const potentialText = () => norm(screen.getByTestId("potential-line").textContent);

  it("recebido < contratado: X é o recebido, não o contratado", async () => {
    seed();
    mocks.data.tuitions_paid = [
      { amount: 430, final_amount: 430, status: "paid", due_date: "2026-11-05", paid_date: "2026-11-05", contracts: { class_id: "A" } },
    ];
    renderCards();
    await cardOf();
    expect(potentialText()).toBe("20% do potencial da turma (R$ 2.400)");
    expect(screen.getByTestId("bar-received").style.width).toBe("20%");
  });

  it("sem contrato: X = 0% e Y pela mensalidade base", async () => {
    seed();
    mocks.data.contracts = [];
    renderCards();
    await cardOf();
    expect(potentialText()).toBe("0% do potencial da turma (R$ 3.200)");
  });

  it("potencial 0: 0% de R$ 0, sem NaN", async () => {
    seed();
    mocks.data.contracts = [];
    mocks.data.classes = [{ id: "A", name: "1º Ano", color: "#111111", max_capacity: 4, monthly_fee: 0, class_teachers: [] }];
    renderCards();
    await cardOf();
    expect(potentialText()).toBe("0% do potencial da turma (R$ 0)");
    expect(document.body.textContent).not.toMatch(/NaN/);
  });
});

describe("modal de detalhes", () => {
  it("o card é um <button> nativo; Enter abre; conteúdo; Esc fecha e devolve o foco ao card", async () => {
    seed();
    const user = userEvent.setup();
    renderCards("2026-11");
    const card = await cardOf();
    expect(card.tagName).toBe("BUTTON");
    expect(card.getAttribute("type")).toBe("button");

    card.focus();
    expect(document.activeElement).toBe(card);
    await user.keyboard("{Enter}");

    const dialog = await screen.findByRole("dialog");
    const d = within(dialog);
    expect(d.getByRole("heading", { name: "1º Ano" })).toBeTruthy();
    expect(d.getByTestId("status-badge").textContent).toBe("Atenção");
    expect(dialog.className).toMatch(/border-t-\[5px\]/);
    expect(dialog.style.borderTopColor).toBe("rgb(224, 160, 48)");
    expect(dialog.className).toMatch(/overflow-y-auto/);
    expect(d.getByText("Sem professor")).toBeTruthy();
    expect(d.getByTestId("details-month").textContent).toBe("Referência: novembro de 2026");
    const details = norm(d.getByTestId("class-details").textContent);
    expect(details).toContain("Alunos ativos2 de 4 · 50%");
    expect(details).toContain("Receita contratadaR$ 600,00");
    expect(details).toContain("Recebida no mêsR$ 650,00");
    expect(details).toContain("Potencial da turma (turma cheia)R$ 2.400,00");
    expect(details).toContain("Potencial das vagas ociosasR$ 1.200,00 · 50%");
    expect(details).toContain("Inadimplência (3 meses)0,0%");
    expect(d.getByTestId("details-without-contract").textContent).toContain("1 aluno sem contrato ativo");
    expect(d.getByRole("link", { name: "Ver relatório da turma" }).getAttribute("href")).toBe("/relatorios?turma=A");

    const close = d.getByRole("button", { name: "Fechar" });
    expect(close.className).toMatch(/h-11 w-11/); // 44 px
    expect(d.queryByText("Close")).toBeNull(); // sem o fechar padrão
    expect(dialog.contains(document.activeElement)).toBe(true); // foco dentro do modal

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(card);
  });

  it("sem nada vencido: o modal mostra 'Sem histórico de cobrança'", async () => {
    seedClass({ capacity: 10, active: 9 });
    const user = userEvent.setup();
    renderCards();
    await user.click(await cardOf());
    const d = within(await screen.findByRole("dialog"));
    expect(norm(d.getByTestId("class-details").textContent)).toContain("Inadimplência (3 meses)Sem histórico de cobrança");
  });

  it("inadimplência no modal = valor da etiqueta; sem alunos sem contrato, a linha some", async () => {
    seedClass({ capacity: 10, active: 9, paid: 75.3, overdue: 24.7 });
    const user = userEvent.setup();
    renderCards();
    await user.click(await cardOf());
    const d = within(await screen.findByRole("dialog"));
    expect(norm(d.getByTestId("class-details").textContent)).toContain("Inadimplência (3 meses)24,7%");
    expect(d.queryByTestId("details-without-contract")).toBeNull();
  });

  it("Espaço também abre; o foco fica preso no modal (Tab não sai); botão Fechar fecha e devolve o foco", async () => {
    seed();
    const user = userEvent.setup();
    renderCards();
    const card = await cardOf();
    card.focus();
    await user.keyboard(" ");
    const dialog = await screen.findByRole("dialog");
    for (let i = 0; i < 5; i++) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    for (let i = 0; i < 5; i++) {
      await user.tab({ shift: true });
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    await user.click(within(dialog).getByRole("button", { name: "Fechar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(card);
  });

  it("clique no card abre; a página ao fundo fica sem scroll; clicar fora fecha e libera o scroll", async () => {
    seed();
    const user = userEvent.setup();
    renderCards();
    await user.click(await cardOf());
    const dialog = await screen.findByRole("dialog");
    expect(document.body.hasAttribute("data-scroll-locked")).toBe(true);
    const overlay = document.querySelector<HTMLElement>('div[data-state="open"].fixed.inset-0')!;
    expect(overlay).toBeTruthy();
    expect(overlay.contains(dialog)).toBe(false);
    await user.click(overlay);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.body.hasAttribute("data-scroll-locked")).toBe(false);
  });

  it("clicar dentro do modal não fecha", async () => {
    seed();
    const user = userEvent.setup();
    renderCards();
    await user.click(await cardOf());
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByTestId("class-details"));
    expect(screen.getByRole("dialog")).toBeTruthy();
  });
});

describe("consultas", () => {
  it("contratos e recebimentos no intervalo do mês escolhido", async () => {
    seed();
    renderCards("2026-02");
    await cardOf();
    const contracts = mocks.calls.find((c) => c.table === "contracts")!;
    expect(contracts.filters).toEqual(
      expect.arrayContaining([
        ["eq", "school_id", "school-1"],
        ["eq", "status", "active"],
        ["lte", "start_date", "2026-02-28"],
        ["gte", "end_date", "2026-02-01"],
      ]),
    );
    const paid = mocks.calls.find((c) => c.table === "tuitions" && c.filters.some(([, col]) => col === "paid_date"))!;
    expect(paid.filters).toEqual(expect.arrayContaining([["gte", "paid_date", "2026-02-01"], ["lte", "paid_date", "2026-02-28"]]));
    const services = mocks.calls.find((c) => c.table === "service_charges")!;
    expect(services.filters).toEqual(expect.arrayContaining([["gte", "paid_date", "2026-02-01"], ["lte", "paid_date", "2026-02-28"]]));
  });
});

describe("fase 2b no card", () => {
  it("sem nada vencido na janela: etiqueta neutra 'Sem histórico de cobrança' e nada de 'Sem alertas'", async () => {
    seedClass({ capacity: 10, active: 9 });
    renderCards();
    const c = within(await cardOf());
    const chip = c.getByTestId("chip-no-billing");
    expect(chip.textContent).toBe("Sem histórico de cobrança");
    expect(chip.dataset.tone).toBe("neutral");
    expect(c.queryByTestId("chip-ok")).toBeNull();
    expect(c.queryByTestId("chip-delinquency")).toBeNull();
  });

  it("turma sem capacidade definida: sem 30 inventado, sem etiqueta de ocupação, barra sobre o contratado", async () => {
    seed();
    mocks.data.classes = [{ id: "A", name: "1º Ano", color: null, max_capacity: null, monthly_fee: 800, class_teachers: [] }];
    renderCards();
    const c = within(await cardOf());
    expect(c.getByTestId("active-students-row").textContent).toBe("Alunos ativos2 · capacidade não definida");
    expect(c.getByTestId("potential-line").textContent).toMatch(/capacidade não definida/);
    expect(c.queryByTestId("chip-occupancy")).toBeNull();
    expect(c.getByTestId("bar-legend").children).toHaveLength(3);
    expect(norm(c.getByTestId("legend-idle").textContent)).toBe("Vagas—");
    expect(c.getByTestId("legend-idle").getAttribute("title")).toBe("capacidade não definida");
  });

  it("inadimplência com mais de 1.000 mensalidades na janela", async () => {
    seedClass({ capacity: 10, active: 9 });
    let i = 0;
    const t = (o: Record<string, unknown>) => ({ id: `x${String(i++).padStart(6, "0")}`, contracts: { class_id: "A" }, ...o });
    mocks.data.tuitions_12m = [
      ...Array.from({ length: 500 }, () => t({ amount: 10, final_amount: null, status: "overdue", due_date: "2026-10-05" })),
      ...Array.from({ length: 1500 }, () => t({ amount: 10, final_amount: 10, status: "paid", due_date: "2026-10-05" })),
    ];
    renderCards();
    const chip = within(await cardOf()).getByTestId("chip-delinquency");
    expect(chip.textContent).toBe("Inadimplência 25% · 3 meses");
    expect(chip.dataset.tone).toBe("warning");
  });
});

