// @vitest-environment jsdom
// Atraso antigo: mesmo estado e mesmo selo no Dashboard, Turmas e Relatórios; coluna nova no fim dos arquivos; falha de
// consulta nunca mostra a saúde sem o teto.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import type { ExportTable } from "@/lib/exportFile";

const mocks = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  failOpenOverdue: false,
  exported: [] as ExportTable[],
}));
vi.setConfig({ testTimeout: 20_000 });
vi.mock("@/contexts/SchoolContext", () => ({ useSchool: () => ({ schoolId: "school-1", school: { plan: "pro" } }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/lib/exportFile", async (original) => ({
  ...(await original<typeof import("@/lib/exportFile")>()),
  downloadCsv: (_: string, table: ExportTable) => mocks.exported.push(table),
}));
vi.mock("@/integrations/supabase/client", async () => {
  const { createFakePostgrest } = await vi.importActual<typeof import("@/lib/fakePostgrest")>("@/lib/fakePostgrest");
  const { fakePayrollRpc } = await vi.importActual<typeof import("@/lib/fakePayroll")>("@/lib/fakePayroll");
  // Derruba só a consulta das vencidas em aberto (a única com status diferente de "paid").
  const breakable = (query: object) => {
    let broken = false;
    const proxy: unknown = new Proxy(query, {
      get(target, prop) {
        const value = Reflect.get(target, prop);
        if (typeof value !== "function") return value;
        return (...args: unknown[]) => {
          if (prop === "neq" && args[0] === "status" && args[1] === "paid") broken = true;
          if (prop === "then" && broken && mocks.failOpenOverdue) {
            return Promise.resolve({ data: null, error: { message: "rede" } }).then(...(args as []));
          }
          const result = value.apply(target, args);
          return result === target ? proxy : result;
        };
      },
    });
    return proxy;
  };
  return {
    supabase: {
      from: (t: string) => {
        const q = createFakePostgrest(mocks.tables).client.from(t);
        return t === "tuitions" ? breakable(q as object) : q;
      },
      rpc: fakePayrollRpc(0),
    },
  };
});

import { ClassHealthCards } from "@/components/dashboard/ClassHealthCards";
import Classes from "./Classes";
import Reports from "./Reports";
import { addDaysToDateStr, currentMonthSaoPaulo, todaySaoPaulo } from "@/lib/dateUtils";
import { shiftMonth } from "@/lib/dashboardMonth";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(process.env.FAKE_NOW ?? "2026-12-10T15:00:00Z"));
  mocks.failOpenOverdue = false;
  mocks.exported.length = 0;
  seed();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const S = "school-1";
let n = 0;
const tu = (classId: string, student: string, due: string, status: string, extra: Record<string, unknown> = {}) => ({
  id: `t${String(n++).padStart(5, "0")}`, school_id: S, student_id: student, amount: 100, final_amount: status === "paid" ? 100 : null, status,
  due_date: due, paid_date: status === "paid" ? due : null, payment_method: null, renegotiation_id: null, description: "",
  students: { full_name: `Aluno ${student}` }, contracts: { class_id: classId, classes: { name: `Turma ${classId}` } }, ...extra,
});

// A: 100% de ocupação e taxa baixa (seria Excelente), 1 aluno com 2 parcelas antigas → Atenção, 1 aluno.
// B: ocupação 2% (Crítico), 2 alunos antigos → continua Crítico, 2 alunos.
// C: sem capacidade e sem cobrança na janela (Sem dados), 1 aluno antigo → Atenção.
// D: atraso de exatamente 90 dias, mais cancelada e bolsa antigas → sem selo, Excelente.
function seed() {
  n = 0;
  const today = todaySaoPaulo();
  const ago = (days: number) => addDaysToDateStr(today, -days);
  const last = `${shiftMonth(currentMonthSaoPaulo(), -1)}-01`;
  const paid = (c: string) => Array.from({ length: 99 }, (_, i) => tu(c, `p-${c}-${i}`, last, "paid"));
  const klass = (id: string, max: number | null) => ({ id, school_id: S, name: `Turma ${id}`, color: "#336699", max_capacity: max, monthly_fee: 100, class_teachers: [] });
  const students = [["A", "a1"], ["B", "b1"], ["B", "b2"], ["C", "c1"], ["D", "d1"]];
  mocks.tables = {
    classes: [klass("A", 1), klass("B", 100), klass("C", null), klass("D", 1)],
    students: students.map(([, id]) => ({ id, school_id: S, status: "active" })),
    enrollments: students.map(([class_id, student_id]) => ({ student_id, class_id })),
    contracts: [], teachers_directory: [], expenses: [], service_charges: [],
    tuitions: [
      ...paid("A"), ...paid("B"), ...paid("D"),
      tu("A", "a1", ago(91), "overdue"), tu("A", "a1", ago(150), "overdue"),
      tu("B", "b1", ago(91), "overdue"), tu("B", "b2", ago(200), "overdue"),
      tu("C", "c1", ago(300), "overdue"),
      tu("D", "d1", ago(90), "overdue"),
      tu("D", "d1", ago(200), "cancelled"),
      tu("D", "d1", ago(200), "overdue", { payment_method: "bolsa" }),
    ],
  };
}

const EXPECTED: Record<string, [string, string | null]> = {
  "Turma A": ["Atenção", "Atraso antigo: 1 aluno"],
  "Turma B": ["Crítico", "Atraso antigo: 2 alunos"],
  "Turma C": ["Atenção", "Atraso antigo: 1 aluno"],
  "Turma D": ["Excelente", null],
};

const plain = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s/g, " ");
const sealOf = (el: HTMLElement) => within(el).queryByTestId("old-overdue-badge")?.textContent ?? null;
const tableRow = (name: string) => screen.getByText(name, { selector: "td *" }).closest("tr")!;

async function dashboard(month: string) {
  render(<MemoryRouter><ClassHealthCards selectedMonth={month} /></MemoryRouter>);
  await screen.findAllByTestId("class-health-card");
}
const dashboardCard = (name: string) => screen.getAllByTestId("class-health-card").find((c) => within(c).getByTestId("card-title").textContent === name)!;
const reportsAt = (tab: string, month = currentMonthSaoPaulo()) =>
  render(<MemoryRouter initialEntries={[`/relatorios?aba=${tab}&mes=${month}`]}><Reports /></MemoryRouter>);

describe("atraso antigo: identidade entre as telas", () => {
  it("Dashboard: estado, primeira etiqueta do card e linha no detalhe", async () => {
    const user = userEvent.setup();
    await dashboard(currentMonthSaoPaulo());
    for (const [name, [status, seal]] of Object.entries(EXPECTED)) {
      const card = dashboardCard(name);
      expect(within(card).getByTestId("status-badge").textContent, name).toBe(status);
      const first = within(card).getByTestId("alert-chips").firstElementChild!;
      if (seal) expect(first.textContent, name).toBe(seal);
      else expect(within(card).queryByTestId("chip-old-overdue"), name).toBeNull();
    }
    await user.click(dashboardCard("Turma C"));
    const details = plain(await screen.findByTestId("class-details"));
    expect(details).toContain("Sem histórico de cobrança");
    expect(plain(screen.getByTestId("details-old-overdue"))).toBe("Atraso antigo: 1 aluno com mensalidade vencida há mais de 90 dias. Situação de hoje, qualquer que seja o mês escolhido.");
  });

  it("Dashboard em mês passado: o selo é o de hoje", async () => {
    await dashboard(shiftMonth(currentMonthSaoPaulo(), -8));
    expect(within(dashboardCard("Turma A")).getByTestId("status-badge").textContent).toBe("Atenção");
    expect(plain(dashboardCard("Turma B"))).toContain("Atraso antigo: 2 alunos");
  });

  it("Turmas: o selo fica abaixo do selo de Saúde", async () => {
    render(<MemoryRouter><Classes /></MemoryRouter>);
    await screen.findByText("Turma A");
    for (const [name, [status, seal]] of Object.entries(EXPECTED)) {
      const row = tableRow(name);
      expect(plain(row), name).toContain(status);
      expect(sealOf(row), name).toBe(seal);
    }
  });

  it("Rentabilidade: mesmo estado e selo, e coluna nova no fim do arquivo", async () => {
    const user = userEvent.setup();
    reportsAt("rentabilidade");
    await screen.findByText("Turma A", { selector: "td *" }, { timeout: 8000 });
    for (const [name, [status, seal]] of Object.entries(EXPECTED)) {
      const row = tableRow(name);
      expect(plain(row), name).toContain(status);
      expect(sealOf(row), name).toBe(seal);
    }
    await user.click(screen.getByRole("button", { name: "Exportar" }));
    await user.click(await screen.findByRole("menuitem", { name: "Exportar CSV" }));
    const table = mocks.exported[0];
    expect(table.columns.at(-1)).toEqual({ header: "Alunos com atraso antigo", kind: "integer" });
    expect(Object.fromEntries(table.rows.slice(0, 4).map((r) => [r[0], r.at(-1)]))).toEqual({ "Turma A": 1, "Turma B": 2, "Turma C": 1, "Turma D": 0 });
    for (const r of table.rows) expect(r).toHaveLength(table.columns.length);
  });

  it("Inadimplência: mesmo selo, teto sobre a situação pela taxa e coluna nova no fim do arquivo", async () => {
    const user = userEvent.setup();
    reportsAt("inadimplencia");
    await waitFor(() => expect(sealOf(tableRow("Turma A"))).toBe("Atraso antigo: 1 aluno"), { timeout: 8000 });
    expect(plain(tableRow("Turma A"))).toContain("Atenção");
    expect(sealOf(tableRow("Turma B"))).toBe("Atraso antigo: 2 alunos");
    expect(plain(tableRow("Turma C"))).toContain("Sem histórico");
    expect(plain(tableRow("Turma C"))).toContain("Atenção");
    expect(sealOf(tableRow("Turma D"))).toBeNull();
    await user.click(screen.getByRole("button", { name: "Exportar" }));
    await user.click(await screen.findByRole("menuitem", { name: "Exportar CSV" }));
    const table = mocks.exported[0];
    expect(table.columns.at(-1)).toEqual({ header: "Alunos com atraso antigo", kind: "integer" });
    expect(Object.fromEntries(table.rows.map((r) => [r[0], r.at(-1)]))).toEqual({ "Turma A": 1, "Turma B": 2, "Turma C": 1, "Turma D": 0 });
  });
});

describe("atraso antigo: falha na consulta nunca mostra a saúde sem o teto", () => {
  beforeEach(() => {
    mocks.failOpenOverdue = true;
  });
  const noHealth = () => expect(document.body.textContent).not.toMatch(/Excelente|Atraso antigo:/);

  it("Dashboard", async () => {
    render(<MemoryRouter><ClassHealthCards selectedMonth={currentMonthSaoPaulo()} /></MemoryRouter>);
    expect(await screen.findByText(/Não carregou a saúde das turmas/)).toBeTruthy();
    expect(screen.queryByTestId("class-health-card")).toBeNull();
    noHealth();
  });

  it("Turmas", async () => {
    render(<MemoryRouter><Classes /></MemoryRouter>);
    expect(await screen.findByText(/Não carregou a lista de turmas/)).toBeTruthy();
    noHealth();
  });

  it.each(["rentabilidade", "inadimplencia"])("Relatórios, aba %s", async (tab) => {
    reportsAt(tab);
    expect(await screen.findByText(/Não carregou o relatório/, undefined, { timeout: 8000 })).toBeTruthy();
    noHealth();
  });
});
