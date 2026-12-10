// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";

// Valores do mês com escola fictícia. Relógio fixo em 03/05/2026 (São Paulo): maio em andamento, abril fechado.
const mocks = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, unknown>[]>, payroll: 1000 as number | Record<string, number>, activeSum: 1000 }));
vi.mock("@/contexts/SchoolContext", () => ({ useSchool: () => ({ schoolId: "school-1" }) }));
vi.mock("@/integrations/supabase/client", async () => {
  const { createFakePostgrest } = await vi.importActual<typeof import("@/lib/fakePostgrest")>("@/lib/fakePostgrest");
  const { fakePayrollRpc } = await vi.importActual<typeof import("@/lib/fakePayroll")>("@/lib/fakePayroll");
  return {
    supabase: {
      from: (t: string) => createFakePostgrest(mocks.tables).client.from(t),
      rpc: async (name: string, args: { p_from?: string; p_to?: string }) =>
        name === "get_active_teachers_salary_sum"
          ? { data: mocks.activeSum, error: null } // folha dos ativos de hoje (RPC antiga, um número)
          : fakePayrollRpc(mocks.payroll)(name, args), // folha de cada mês
    },
  };
});

import { FinancialMetrics } from "./FinancialMetrics";

vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(new Date("2026-05-03T15:00:00Z"));
afterEach(() => {
  cleanup();
  mocks.payroll = 1000;
  mocks.activeSum = 1000;
});

const S = { school_id: "school-1" };
let n = 0;
const t = (o: Record<string, unknown>) => ({ id: `t${n++}`, ...S, final_amount: null, payment_method: null, paid_date: null, ...o });

function seed() {
  n = 0;
  mocks.tables = {
    students: [
      { id: "s1", ...S, status: "active" },
      { id: "s2", ...S, status: "active" },
      { id: "s3", ...S, status: "inactive" },
    ],
    contracts: [{ id: "k1", ...S, student_id: "s1", status: "active", start_date: "2026-02-01", end_date: "2026-12-31", final_amount: 500 }],
    classes: [
      { id: "c1", ...S, max_capacity: 20 },
      { id: "c2", ...S, max_capacity: null },
    ],
    teachers_directory: [{ id: "p1", ...S, status: "active" }],
    tuitions: [
      t({ student_id: "s1", amount: 500, status: "paid", due_date: "2026-04-10", paid_date: "2026-04-10" }),
      t({ student_id: "s2", amount: 500, status: "overdue", due_date: "2026-04-10" }),
      t({ student_id: "s1", amount: 500, status: "paid", due_date: "2026-05-01", paid_date: "2026-05-01" }),
      t({ student_id: "s2", amount: 500, status: "overdue", due_date: "2026-05-01" }),
      t({ student_id: "s1", amount: 500, status: "pending", due_date: "2026-05-10" }),
    ],
    service_charges: [
      { id: "v1", ...S, amount: 100, status: "paid", due_date: "2026-04-05", paid_date: "2026-04-05" },
      { id: "v2", ...S, amount: 100, status: "pending", due_date: "2026-05-20", paid_date: null },
    ],
    expenses: [
      { id: "e1", ...S, amount: 300, status: "paid", due_date: "2026-04-15", paid_date: "2026-04-15" },
      { id: "e2", ...S, amount: 200, status: "pending", due_date: "2026-05-25", paid_date: null },
    ],
  };
}

const money = (s: string) => s.replace(/\s/g, " ");

describe("Valores do mês — mês em andamento", () => {
  it("destaque com resultado previsto, 'até agora', % do previsto e inadimplência de 3 meses", async () => {
    seed();
    render(<FinancialMetrics selectedMonth="2026-05" />);
    expect(await screen.findByText("Resultado previsto do mês")).toBeTruthy();
    // previsto 1.600 (1.500 mensalidades + 100 serviço) − 1.000 salário − max(200 lançadas, 300 de abril)
    expect(money(screen.getByTestId("highlight-value").textContent!)).toBe("R$ 300,00");
    expect(screen.getByText(/Até agora:/).textContent).toMatch(/−?-?R\$\s?500,00/);
    expect(screen.getByText("(salários entram desde o dia 1)")).toBeTruthy();
    expect(screen.getByText("31% do previsto")).toBeTruthy();
    expect(screen.getByText("Inadimplência 3 meses")).toBeTruthy();
    expect(screen.getByTestId("delinquency-rate").textContent).toBe("50,0%");
    const card = money(screen.getByTestId("delinquency-card").textContent!);
    expect(card).toContain("R$ 500,00 não pago de R$ 1.000,00 vencido");
    expect(card).toContain("Período: fev–abr");
    expect(card).toContain("Mês em andamento fora da taxa. Atraso de hoje em Em atraso.");
    expect(screen.queryByText("Inadimplência do mês")).toBeNull();
    expect(screen.queryByText(/Em 3 meses:/)).toBeNull();
    expect(money(screen.getByTestId("expenses-month").textContent!)).toBe("R$ 1.200,00");
  });

  it("tabela com 'até agora', 'previsto no mês' e o mês anterior fechado", async () => {
    seed();
    render(<FinancialMetrics selectedMonth="2026-05" />);
    const table = await screen.findByTestId("summary-table");
    const headers = within(table).getAllByRole("columnheader").map((h) => h.textContent);
    expect(headers).toEqual(["Linha", "Até agora", "Previsto no mês", "Abril fechado"]);
    const rowHeaders = within(table).getAllByRole("rowheader").map((h) => h.textContent);
    expect(rowHeaders).toEqual(["Mensalidades recebidas", "Serviços recebidos", "Total recebido", "Salários", "Outras despesas", "Resultado"]);
    const result = within(table).getByRole("row", { name: /^Resultado/ });
    const cells = within(result).getAllByRole("cell").map((c) => money(c.textContent!));
    // até agora: 500 − 1.000; previsto: igual ao destaque; abril: 600 − 1.000 − 300
    expect(cells[1]).toBe("R$ 300,00");
    expect(cells[0]).toMatch(/500,00/);
    expect(cells[2]).toMatch(/700,00/);
    // sem nota de "salário atual": cada coluna tem a folha do próprio mês
    expect(within(table).queryByText("salário atual")).toBeNull();
  });
});

describe("Valores do mês — mês fechado", () => {
  it("saldo com variação vs mês anterior e tabela com variação", async () => {
    seed();
    render(<FinancialMetrics selectedMonth="2026-04" />);
    expect(await screen.findByText("Saldo do mês")).toBeTruthy();
    // abril: 600 recebido − 1.000 − 300; março: −1.000 → +30%
    expect(screen.getByTestId("highlight-value").textContent).toMatch(/700,00/);
    expect(screen.getAllByText((_, el) => el?.tagName === "P" && /^\+30,0%\s+vs março$/.test(el.textContent ?? "")).length).toBeGreaterThan(0);
    expect(screen.getByTestId("delinquency-rate").textContent).toBe("50,0%");
    expect(screen.getByTestId("delinquency-card").textContent).not.toContain("Mês em andamento");
    const table = screen.getByTestId("summary-table");
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Linha", "Abril", "Março", "Variação"]);
  });

  it("variação em texto com sinal: receita em alta em verde, despesa em alta em vermelho", async () => {
    seed();
    render(<FinancialMetrics selectedMonth="2026-04" />);
    const table = await screen.findByTestId("summary-table");
    const received = within(table).getByRole("row", { name: /^Total recebido/ });
    const up = within(received).getAllByRole("cell").at(-1)!.querySelector("span")!;
    expect(up.textContent).toBe("sem base de comparação"); // março sem recebido
    const expenses = within(table).getByRole("row", { name: /^Outras despesas/ });
    expect(within(expenses).getAllByRole("cell").at(-1)!.textContent).toBe("sem base de comparação");
    const result = within(table).getByRole("row", { name: /^Resultado/ });
    const span = within(result).getAllByRole("cell").at(-1)!.querySelector("span")!;
    expect(span.textContent).toBe("+30,0%");
    expect(span.className).toContain("text-green-800");
  });
});

describe("Folha mês a mês (professor inativo desde)", () => {
  it("cada coluna usa a folha do próprio mês: abril com o professor que saiu, maio sem ele", async () => {
    seed();
    mocks.payroll = { "2026-04": 3000, "2026-05": 1000 };
    render(<FinancialMetrics selectedMonth="2026-05" />);
    const table = await screen.findByTestId("summary-table");
    const salaries = within(table).getByRole("row", { name: /^Salários/ });
    const cells = within(salaries).getAllByRole("cell").map((c) => money(c.textContent!));
    expect(cells).toEqual(["R$ 1.000,00", "R$ 1.000,00", "R$ 3.000,00"]); // até agora, previsto, abril fechado
  });

  it("a 'Base da escola' mostra a folha dos ATIVOS de hoje: 1 ativo e 1 inativado no mês, o card só mostra o ativo", async () => {
    seed();
    // A folha do mês (3.000 + 1.000) inclui quem saiu em maio; a base de hoje não.
    mocks.payroll = { "2026-04": 4000, "2026-05": 4000 };
    mocks.activeSum = 1000;
    render(<FinancialMetrics selectedMonth="2026-05" />);
    const base = await screen.findByTestId("school-base");
    const text = money(base.textContent!);
    expect(text).toContain("Professores1Folha dos ativos R$ 1.000,00");
    expect(text).not.toContain("R$ 4.000,00");
    // O bloco do mês continua com a folha do mês (inclui quem saiu em maio).
    const table = await screen.findByTestId("summary-table");
    const salaries = within(table).getByRole("row", { name: /^Salários/ });
    expect(money(salaries.textContent!)).toContain("R$ 4.000,00");
  });

  it("a folha dos ativos não muda com o mês do seletor", async () => {
    seed();
    mocks.payroll = { "2026-03": 9000, "2026-04": 3000, "2026-05": 4000 };
    mocks.activeSum = 1000;
    render(<FinancialMetrics selectedMonth="2026-04" />);
    const base = await screen.findByTestId("school-base");
    expect(money(base.textContent!)).toContain("Folha dos ativos R$ 1.000,00");
  });
});

describe("Base da escola", () => {
  it("ativos e inativos, contratos e alunos sem contrato, professores com folha, turmas e capacidade", async () => {
    seed();
    render(<FinancialMetrics selectedMonth="2026-05" />);
    const base = await screen.findByTestId("school-base");
    const text = money(base.textContent!);
    expect(text).toContain("Alunos ativos21 inativo");
    expect(text).toContain("Contratos ativos11 aluno ativo sem contrato ativo");
    expect(text).toContain("Professores1Folha dos ativos R$ 1.000,00");
    expect(text).toContain("Turmas2Capacidade total 20 · 1 sem capacidade");
  });
});
