// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render as rtlRender, screen, cleanup, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactElement } from "react";

const render = (ui: ReactElement) => rtlRender(<MemoryRouter>{ui}</MemoryRouter>);
import type { FakeCall } from "@/lib/fakePostgrest";

const mocks = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, unknown>[]>, calls: [] as FakeCall[], payroll: 0, narrow: false }));
vi.mock("@/hooks/use-media-query", () => ({ useMediaQuery: () => mocks.narrow, NARROW_QUERY: "narrow" }));

vi.mock("@/contexts/SchoolContext", () => ({ useSchool: () => ({ schoolId: "school-1" }) }));
vi.mock("@/integrations/supabase/client", async () => {
  const { createFakePostgrest } = await vi.importActual<typeof import("@/lib/fakePostgrest")>("@/lib/fakePostgrest");
  return {
    supabase: {
      // Folha do mês pedido (p_from..p_to): get_payroll_by_month devolve uma linha por mês.
      rpc: async (name: string, args: { p_school_id: string; p_from: string; p_to: string }) =>
        name === "get_payroll_by_month" && args.p_school_id === "school-1"
          ? { data: [{ month: args.p_from, payroll: mocks.payroll }], error: null }
          : { data: null, error: { message: "rpc desconhecida" } },
      from: (t: string) => {
        const fake = createFakePostgrest(mocks.tables);
        const q = fake.client.from(t);
        mocks.calls.push(fake.calls[0]);
        return q;
      },
    },
  };
});

import { ClassProfitability } from "./ClassProfitability";

afterEach(() => {
  cleanup();
  mocks.calls.length = 0;
  mocks.payroll = 0;
  mocks.narrow = false;
});

const S = "school-1";
function seed() {
  mocks.tables = {
    classes: [{ id: "A", school_id: S, name: "1º Ano", level: "Fundamental", class_teachers: [] }],
    students: [
      { id: "s1", school_id: S, status: "active" },
      { id: "s2", school_id: S, status: "active" },
      { id: "s3", school_id: S, status: "inactive" },
    ],
    enrollments: ["s1", "s2", "s3"].map((id, i) => ({ id: `e${i}`, student_id: id, class_id: "A" })),
    tuitions: [
      { id: "t1", school_id: S, amount: 500, final_amount: 500, status: "paid", paid_date: "2026-10-10", contracts: { class_id: "A" } },
      { id: "t2", school_id: S, amount: 700, final_amount: 700, status: "paid", paid_date: "2026-11-10", contracts: { class_id: "A" } },
    ],
    // despesa rateada por aluno: tudo cai na única turma, mas a contagem usada é só de ativos
    expenses: [],
    service_charges: [],
  };
}

const rowText = () => within(screen.getByTestId("profitability-row-A")).getAllByRole("cell").map((c) => c.textContent);

describe("Rentabilidade por Turma (fase 2b)", () => {
  it("segue o mês do seletor", async () => {
    seed();
    render(<ClassProfitability selectedMonth="2026-10" />);
    await screen.findByTestId("profitability-row-A");
    expect(rowText()[3]!.replace(/\s/g, " ")).toBe("R$ 500,00");
    cleanup();
    render(<ClassProfitability selectedMonth="2026-11" />);
    await screen.findByTestId("profitability-row-A");
    expect(rowText()[3]!.replace(/\s/g, " ")).toBe("R$ 700,00");
    const paid = mocks.calls.filter((c) => c.table === "tuitions").pop()!;
    expect(paid.filters).toEqual(expect.arrayContaining([["gte", "paid_date", "2026-11-01"], ["lte", "paid_date", "2026-11-30"]]));
  });

  it("conta só alunos ativos", async () => {
    seed();
    render(<ClassProfitability selectedMonth="2026-11" />);
    await screen.findByTestId("profitability-row-A");
    expect(rowText()[2]).toBe("2");
  });
});

describe("Rentabilidade: salários sem turma", () => {
  const link = (teacherId: string, salary: number, status: string, inactive_since: string | null = null) =>
    ({ teacher_id: teacherId, weekly_hours: null, teachers: { salary, status, inactive_since } });
  const text = (el: HTMLElement) => el.textContent!.replace(/\s/g, " ");
  const open = async () => {
    render(<ClassProfitability selectedMonth="2026-11" />);
    await screen.findByTestId("profitability-row-A");
  };

  it.each([false, true])("mostra a folha não alocada e soma no custo total (tela estreita: %s)", async (narrow) => {
    seed();
    mocks.narrow = narrow;
    mocks.tables.classes[0].class_teachers = [link("p1", 1000, "active"), link("p2", 800, "inactive")];
    mocks.payroll = 1250; // p1 (vinculado) + 250 de professor ativo sem turma
    await open();
    expect(rowText()[4]).toContain("1.000,00");
    expect(rowText()[4]).not.toContain("1.800,00");
    const line = screen.getByTestId("unassigned-salaries");
    expect(text(line)).toContain("Salários sem turma");
    expect(text(line)).toContain("Professores ativos que ainda não estão vinculados a uma turma.");
    expect(text(line)).toContain("R$ 250,00");
    expect(text(screen.getByTestId("total-cost"))).toBe("R$ 1.250,00");
  });

  // D6: o professor inativado no meio do mês pesa no custo daquele mês e some do mês seguinte.
  it.each([
    ["2026-11", "1.800,00", 1800], // p2 inativado em 20/11: entra em novembro
    ["2026-12", "1.000,00", 1000], // e não entra em dezembro
  ])("mês %s: custo de salário da turma %s (inativado no meio do mês)", async (month, texto, folha) => {
    seed();
    mocks.tables.classes[0].class_teachers = [link("p1", 1000, "active"), link("p2", 800, "inactive", "2026-11-20")];
    mocks.payroll = folha; // a folha do mês, pela mesma regra, no servidor
    render(<ClassProfitability selectedMonth={month} />);
    await screen.findByTestId("profitability-row-A");
    expect(rowText()[4]).toContain(texto);
    expect(screen.queryByTestId("unassigned-salaries")).toBeNull(); // turma + sem turma fecham com a folha do mês
  });

  it("inativado no dia 1 do mês não entra naquele mês (a folha do mês, 1.000, fecha sem sobra)", async () => {
    seed();
    mocks.tables.classes[0].class_teachers = [link("p1", 1000, "active"), link("p2", 800, "inactive", "2026-11-01")];
    mocks.payroll = 1000;
    await open();
    expect(rowText()[4]).toContain("1.000,00");
    expect(screen.queryByTestId("unassigned-salaries")).toBeNull();
  });

  it("não mostra a linha quando o valor é zero", async () => {
    seed();
    mocks.tables.classes[0].class_teachers = [link("p1", 1000, "active")];
    mocks.payroll = 1000;
    await open();
    expect(screen.queryByTestId("unassigned-salaries")).toBeNull();
  });

  it.each([false, true])("Salários sem turma vem antes de Custos gerais (tela estreita: %s)", async (narrow) => {
    seed();
    mocks.narrow = narrow;
    mocks.payroll = 900;
    mocks.tables.expenses = [
      { id: "x1", school_id: S, amount: 300, class_id: null, status: "paid", paid_date: "2026-11-05", expense_categories: { allocation_method: "school" } },
    ];
    await open();
    const salaries = screen.getByTestId("unassigned-salaries");
    const general = screen.getByTestId("unallocated-costs");
    expect(salaries.compareDocumentPosition(general) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(text(general)).toContain("Custos gerais da escola (não rateados)");
    expect(text(general)).toContain("R$ 300,00");
    // No celular as duas linhas saem da tabela, que rola na horizontal.
    expect(general.closest("table") === null).toBe(narrow);
    if (!narrow) {
      const columns = screen.getAllByRole("columnheader").length;
      const covered = Array.from(general.querySelectorAll("td")).reduce((s, td) => s + td.colSpan, 0);
      expect(covered).toBe(columns);
    }
  });

  it("margem em pt-BR, com vírgula", async () => {
    seed();
    mocks.tables.classes[0].class_teachers = [link("p1", 235, "active")];
    mocks.payroll = 235;
    await open();
    expect(rowText()[6]).toBe("66,4%");
  });

  it("sem nenhum professor vinculado, a folha inteira aparece", async () => {
    seed();
    mocks.payroll = 4321.5;
    await open();
    expect(text(screen.getByTestId("unassigned-salaries"))).toContain("R$ 4.321,50");
    expect(text(screen.getByTestId("total-cost"))).toBe("R$ 4.321,50");
  });
});
