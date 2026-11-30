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

describe("ClassHealthCards: estrutura do card (mockup aprovado)", () => {
  it("borda, cabeçalho, bloco principal, alunos ativos e etiquetas", async () => {
    seed();
    renderCards();
    const card = await cardOf();
    const c = within(card);

    expect(c.getByTestId("status-border").className).toMatch(/h-\[5px\] bg-warning/);
    // cabeçalho: nome, selo e professores; nada mais
    expect(card.querySelector(".pb-3")!.textContent).toBe("1º AnoAtençãoSem professor");

    // bloco principal
    expect(c.getByText("Recebido no mês")).toBeTruthy();
    expect(c.getByTestId("received-value").textContent!.replace(/\s/g, " ")).toBe("R$ 650");
    expect(c.getByTestId("bar-received").style.width).toBe("25%");
    expect(c.getByTestId("bar-to-receive").style.width).toBe("0%");
    expect(c.getByText(/do potencial da turma/).textContent!.replace(/\s+/g, " ")).toBe("25% do potencial da turma (R$ 2.400,00)");
    const legend = c.getByTestId("bar-legend").textContent!;
    expect(legend).toMatch(/Recebido/);
    expect(legend).toMatch(/A receber R\$\s*0,00/);
    expect(legend).toMatch(/Vagas R\$\s*1\.800,00/);

    // linha de alunos ativos
    expect(c.getByTestId("active-students-row").textContent).toBe("Alunos ativos2/4");

    // etiquetas: ocupação 50% (Atenção) e 1 aluno sem contrato (neutra)
    expect(c.getByTestId("chip-occupancy").textContent).toBe("Ocupação baixa · 50%");
    expect(c.getByTestId("chip-without-contract").textContent).toBe("1 aluno sem contrato ativo");
    expect(c.getByTestId("chip-without-contract").dataset.tone).toBe("neutral");
    expect(c.queryByTestId("chip-delinquency")).toBeNull();
    expect(c.queryByTestId("chip-ok")).toBeNull();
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
    expect(card.querySelector("svg")).toBeNull(); // nem ícones (o aviso de inadimplência virou etiqueta)
  });

  it("valor principal sem centavos", async () => {
    seed();
    mocks.data.tuitions_paid = [
      { amount: 600, final_amount: 599.6, status: "paid", due_date: "2026-11-05", paid_date: "2026-11-05", contracts: { class_id: "A" } },
    ];
    mocks.data.service_charges = [];
    renderCards();
    expect((await screen.findByTestId("received-value")).textContent!.replace(/\s/g, " ")).toBe("R$ 600");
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
    expect(chip.className).toMatch(/bg-warning-light/);
  });

  it("abaixo de 40%: cor de Crítico", async () => {
    seedClass({ capacity: 10, active: 3 });
    renderCards();
    const chip = within(await cardOf()).getByTestId("chip-occupancy");
    expect(chip.textContent).toBe("Ocupação baixa · 30%");
    expect(chip.dataset.tone).toBe("critical");
    expect(chip.className).toMatch(/bg-destructive\/10/);
  });
});

describe("etiqueta de inadimplência (12 meses)", () => {
  it.each([
    [95, 5],
    [88, 12],
  ])("ausente com pagas %s e vencidas %s", async (paid, overdue) => {
    seedClass({ capacity: 10, active: 9, paid, overdue });
    renderCards();
    expect(within(await cardOf()).queryByTestId("chip-delinquency")).toBeNull();
  });

  it("presente com 24,7%, cor de Atenção", async () => {
    seedClass({ capacity: 10, active: 9, paid: 75.3, overdue: 24.7 });
    renderCards();
    const chip = within(await cardOf()).getByTestId("chip-delinquency");
    expect(chip.textContent).toBe("Inadimplência 24,7% · 3 meses");
    expect(chip.dataset.tone).toBe("warning");
  });

  it("30% ou mais: cor de Crítico", async () => {
    seedClass({ capacity: 10, active: 9, paid: 60, overdue: 40 });
    renderCards();
    const chip = within(await cardOf()).getByTestId("chip-delinquency");
    expect(chip.textContent).toBe("Inadimplência 40% · 3 meses");
    expect(chip.dataset.tone).toBe("critical");
    expect(chip.className).toMatch(/bg-destructive\/10/);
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
    expect(chip.className).toMatch(/bg-success-light/);
    expect(c.getAllByTestId(/^chip-/)).toHaveLength(1);
  });

  it("não aparece quando há aluno sem contrato", async () => {
    seedClass({ capacity: 10, active: 9 });
    mocks.data.contracts = (mocks.data.contracts as unknown[]).slice(1);
    renderCards();
    const c = within(await cardOf());
    expect(c.queryByTestId("chip-ok")).toBeNull();
    expect(c.getByTestId("chip-without-contract").textContent).toBe("1 aluno sem contrato ativo");
  });
});

describe("texto abaixo da barra: X = recebido (limitado ao contratado) ÷ potencial, Y = potencial", () => {
  const potentialText = () => screen.getByText(/do potencial da turma/).textContent!.replace(/\s+/g, " ");

  it("recebido < contratado: X é o recebido, não o contratado", async () => {
    seed();
    mocks.data.tuitions_paid = [
      { amount: 430, final_amount: 430, status: "paid", due_date: "2026-11-05", paid_date: "2026-11-05", contracts: { class_id: "A" } },
    ];
    renderCards();
    await cardOf();
    expect(potentialText()).toBe("20% do potencial da turma (R$ 2.400,00)");
    expect(screen.getByTestId("bar-received").style.width).toBe("20%");
  });

  it("sem contrato: X = 0% e Y pela mensalidade base", async () => {
    seed();
    mocks.data.contracts = [];
    renderCards();
    await cardOf();
    expect(potentialText()).toBe("0% do potencial da turma (R$ 3.200,00)");
  });

  it("potencial 0: 0% de R$ 0,00, sem NaN", async () => {
    seed();
    mocks.data.contracts = [];
    mocks.data.classes = [{ id: "A", name: "1º Ano", color: "#111111", max_capacity: 4, monthly_fee: 0, class_teachers: [] }];
    renderCards();
    await cardOf();
    expect(potentialText()).toBe("0% do potencial da turma (R$ 0,00)");
    expect(document.body.textContent).not.toMatch(/NaN/);
  });
});

describe("modal de detalhes (teclado)", () => {
  it("Enter abre; mostra os detalhes; Esc fecha e devolve o foco ao card", async () => {
    seed();
    const user = userEvent.setup();
    renderCards();
    const card = await cardOf();
    expect(card.getAttribute("tabindex")).toBe("0");
    expect(card.getAttribute("role")).toBe("button");

    card.focus();
    expect(document.activeElement).toBe(card);
    await user.keyboard("{Enter}");

    const dialog = await screen.findByRole("dialog");
    const d = within(dialog);
    expect(d.getByRole("heading", { name: "1º Ano" })).toBeTruthy();
    const details = d.getByTestId("class-details").textContent!.replace(/\s+/g, " ");
    expect(details).toContain("Alunos ativos e ocupação2/4 · 50%");
    expect(details).toContain("Receita contratadaR$ 600,00");
    expect(details).toContain("Recebida no mêsR$ 650,00");
    expect(details).toContain("Potencial da turma (turma cheia)R$ 2.400,00");
    expect(details).toContain("Potencial das vagas ociosasR$ 1.200,0050% do potencial");
    expect(details).toContain("Inadimplência (3 meses)0,0%");
    expect(d.getByRole("link", { name: "Ver relatório da turma" }).getAttribute("href")).toBe("/relatorios?turma=A");

    const close = d.getByRole("button", { name: "Fechar" });
    expect(close.className).toMatch(/h-11 w-11/); // 44 px
    expect(d.queryByText("Close")).toBeNull(); // sem o fechar padrão
    expect(dialog.contains(document.activeElement)).toBe(true); // foco dentro do modal

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(card);
  });

  it("Espaço também abre; o foco fica preso no modal (Tab não sai)", async () => {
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
    await user.click(within(dialog).getByRole("button", { name: "Fechar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("clique no card abre o modal", async () => {
    seed();
    const user = userEvent.setup();
    renderCards();
    await user.click(await cardOf());
    expect(await screen.findByRole("dialog")).toBeTruthy();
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
    expect(c.getByTestId("bar-legend").textContent).not.toMatch(/Vagas/);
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

