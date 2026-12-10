// @vitest-environment jsdom
// Mesmo mês, mesmo número: cartão do Dashboard, card/modal de turma, Turmas e Relatórios (cartão e tabela).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const mocks = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, unknown>[]> }));
vi.setConfig({ testTimeout: 20_000 });
vi.mock("@/contexts/SchoolContext", () => ({ useSchool: () => ({ schoolId: "school-1", school: { plan: "pro" } }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/integrations/supabase/client", async () => {
  const { createFakePostgrest } = await vi.importActual<typeof import("@/lib/fakePostgrest")>("@/lib/fakePostgrest");
  const { fakePayrollRpc } = await vi.importActual<typeof import("@/lib/fakePayroll")>("@/lib/fakePayroll");
  return {
    supabase: {
      from: (t: string) => createFakePostgrest(mocks.tables).client.from(t),
      rpc: async (name: string, args: { p_from?: string; p_to?: string }) =>
        name === "get_active_teachers_salary_sum" ? { data: 0, error: null } : fakePayrollRpc(0)(name, args),
    },
  };
});

import { FinancialMetrics } from "@/components/dashboard/FinancialMetrics";
import { ClassHealthCards } from "@/components/dashboard/ClassHealthCards";
import Classes from "./Classes";
import Reports from "./Reports";
import { currentMonthSaoPaulo } from "@/lib/dateUtils";
import { shiftMonth } from "@/lib/dashboardMonth";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(process.env.FAKE_NOW ?? "2026-12-10T15:00:00Z"));
  seed();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const S = "school-1";
let n = 0;
const tu = (classId: string, month: string, status: "paid" | "overdue") => ({
  id: `t${n++}`, school_id: S, student_id: `s-${classId}`, amount: 100, final_amount: status === "paid" ? 100 : null, status,
  due_date: `${month}-01`, paid_date: status === "paid" ? `${month}-01` : null, payment_method: null, renegotiation_id: null, description: "",
  students: { full_name: "Aluno Exemplo" }, contracts: { class_id: classId, classes: { name: `Turma ${classId}` } },
});

// Turma A: 1 paga em cada um dos 4 meses fechados anteriores; atrasada no mês -1, no mês -4 e no mês em andamento.
// Turma B: só tem atraso no mês em andamento (fica sem histórico).
function seed() {
  n = 0;
  const cur = currentMonthSaoPaulo();
  const m = (back: number) => shiftMonth(cur, -back);
  mocks.tables = {
    classes: ["A", "B"].map((id) => ({ id, school_id: S, name: `Turma ${id}`, color: "#336699", max_capacity: 1, monthly_fee: 100, class_teachers: [] })),
    students: [{ id: "s-A", school_id: S, status: "active" }, { id: "s-B", school_id: S, status: "active" }],
    enrollments: [{ student_id: "s-A", class_id: "A" }, { student_id: "s-B", class_id: "B" }],
    contracts: [],
    teachers_directory: [],
    expenses: [],
    service_charges: [],
    tuitions: [
      tu("A", m(1), "paid"), tu("A", m(2), "paid"), tu("A", m(3), "paid"), tu("A", m(4), "paid"),
      tu("A", m(1), "overdue"), tu("A", m(4), "overdue"), tu("A", cur, "overdue"),
      tu("B", cur, "overdue"),
    ],
  };
}

const plain = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s/g, " ");
const row = (name: string) => plain(screen.getByText(name).closest("tr"));
const kpi = () => plain(screen.getByText("Inadimplência 3 meses", { selector: "p, span, h3" }).closest("[class*=rounded]"));

async function dashboardCard(month: string) {
  render(<FinancialMetrics selectedMonth={month} />);
  const value = plain(await screen.findByTestId("delinquency-rate"));
  const card = plain(screen.getByTestId("delinquency-card"));
  cleanup();
  return { value, card };
}
async function classModal(month: string, id: string) {
  render(<MemoryRouter><ClassHealthCards selectedMonth={month} openClassId={id} /></MemoryRouter>);
  const text = plain(await screen.findByTestId("class-details"));
  cleanup();
  return text;
}
async function reports(month: string) {
  render(<MemoryRouter initialEntries={[`/relatorios?aba=inadimplencia&mes=${month}`]}><Reports /></MemoryRouter>);
  await waitFor(() => expect(kpi()).toContain("%"), { timeout: 8000 });
  const out = { kpi: kpi(), a: row("Turma A"), b: row("Turma B") };
  cleanup();
  return out;
}

describe("identidade da inadimplência de 3 meses", () => {
  it("mês em andamento: 25% em todas as telas, sem o atraso do próprio mês; turma sem base nunca mostra 0%", async () => {
    const cur = currentMonthSaoPaulo();
    const card = await dashboardCard(cur);
    expect(card.value).toBe("25,0%"); // 100 não pago ÷ 400 vencidos nos 3 meses fechados
    expect(card.card).toContain("Mês em andamento fora da taxa. Atraso de hoje em Em atraso.");

    expect(await classModal(cur, "A")).toMatch(/Inadimplência \(3 meses[^)]*\)25,0%/);
    expect(await classModal(cur, "B")).toMatch(/Inadimplência \(3 meses[^)]*\)Sem histórico de cobrança/);

    render(<MemoryRouter><Classes /></MemoryRouter>);
    await screen.findByText("Turma A");
    expect(row("Turma A")).toContain("25,0%");
    expect(row("Turma B")).toContain("Sem histórico de cobrança");
    cleanup();

    const r = await reports(cur);
    expect(r.kpi).toContain("25,0%");
    expect(r.a).toContain("25,0%");
    expect(r.b).toContain("Sem histórico");
    expect(r.b).not.toContain("0,0%");
  });

  it("mês fechado: a janela termina nele, com o mesmo número nas telas que escolhem o mês", async () => {
    const month = shiftMonth(currentMonthSaoPaulo(), -2); // meses -4, -3 e -2: 100 não pago ÷ 400
    const card = await dashboardCard(month);
    expect(card.value).toBe("25,0%");
    expect(card.card).not.toContain("Mês em andamento");
    expect(await classModal(month, "A")).toMatch(/Inadimplência \(3 meses[^)]*\)25,0%/);
    const r = await reports(month);
    expect(r.kpi).toContain("25,0%");
    expect(r.a).toContain("25,0%");
  });

  it("escola sem nada vencido na janela: 'Sem histórico de cobrança' no cartão, nunca 0%", async () => {
    const cur = currentMonthSaoPaulo();
    mocks.tables.tuitions = [tu("A", cur, "overdue")];
    const card = await dashboardCard(cur);
    expect(card.value).toBe("Sem histórico de cobrança");
    expect(card.card).not.toContain("0%");
  });
});
