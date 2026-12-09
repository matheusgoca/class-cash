// @vitest-environment jsdom
// Relatórios em abas (PR 10a): filtros globais na URL, turma filtrada = linha sem filtro, parcial no mês em andamento.
import { describe, it, expect, vi, afterEach, beforeEach, beforeAll } from "vitest";
import { render, screen, cleanup, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

const mocks = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, unknown>[]>, failPayroll: false }));

vi.mock("@/hooks/use-media-query", () => ({ useMediaQuery: () => false, NARROW_QUERY: "narrow" }));
vi.mock("@/contexts/SchoolContext", () => ({ useSchool: () => ({ schoolId: "school-1" }) }));
vi.mock("@/integrations/supabase/client", async () => {
  const { createFakePostgrest } = await vi.importActual<typeof import("@/lib/fakePostgrest")>("@/lib/fakePostgrest");
  return {
    supabase: {
      from: (t: string) => createFakePostgrest(mocks.tables).client.from(t),
      rpc: async () =>
        mocks.failPayroll
          ? { data: null, error: new Error("falha") }
          : { data: [{ month: "2026-11-01", payroll: 3000 }, { month: "2026-10-01", payroll: 3000 }], error: null },
    },
  };
});

import Reports from "./Reports";

beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-15T15:00:00Z")); // mês em andamento: novembro de 2026
  mocks.failPayroll = false;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const S = "school-1";
const teacher = (salary: number) => ({ teacher_id: "t", weekly_hours: null, teachers: { salary, status: "active", inactive_since: null } });
const tu = (id: string, classId: string | null, amount: number, status: string, due: string, paid: string | null = null) => ({
  id, school_id: S, student_id: "s1", amount, final_amount: status === "paid" ? amount : null, status, due_date: due, paid_date: paid, description: "", payment_method: null, renegotiation_id: null,
  students: { full_name: "Aluno" }, contracts: classId ? { class_id: classId, classes: { name: `Turma ${classId}` } } : null,
});
const seed = () => {
  mocks.tables = {
    classes: [
      { id: "A", school_id: S, name: "Turma A", max_capacity: 10, class_teachers: [teacher(2000)] },
      { id: "B", school_id: S, name: "Turma B", max_capacity: 10, class_teachers: [teacher(1000)] },
    ],
    students: [{ id: "s1", school_id: S, status: "active" }, { id: "s2", school_id: S, status: "active" }],
    enrollments: [{ student_id: "s1", class_id: "A" }, { student_id: "s2", class_id: "B" }],
    tuitions: [
      tu("t1", "A", 1000, "paid", "2026-11-05", "2026-11-05"), tu("t2", "A", 1000, "pending", "2026-11-25"),
      tu("t3", "B", 500, "paid", "2026-11-05", "2026-11-06"), tu("t4", null, 200, "pending", "2026-11-28"),
      tu("t5", "A", 1000, "paid", "2026-10-05", "2026-10-06"), tu("t6", "B", 500, "overdue", "2026-10-05"),
    ],
    service_charges: [],
    expenses: [],
  };
};
const open = (url: string) => render(<MemoryRouter initialEntries={[url]}><Reports /></MemoryRouter>);
const plain = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s/g, " ");
const rowOf = (name: string) => screen.getAllByText(name).map((e) => e.closest("tr")).find(Boolean) as HTMLElement;

describe("Relatórios em abas", () => {
  it("sem ?aba abre a Rentabilidade, com o estado do mês e o regime Previsto", async () => {
    seed();
    open("/relatorios");
    expect(screen.getByRole("tab", { name: "Rentabilidade", selected: true })).toBeTruthy();
    await waitFor(() => expect(rowOf("Turma A")).toBeTruthy());
    expect(screen.getByText(/Em andamento · dia 15 de 30/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Previsto" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("Receita sem turma")).toBeTruthy();
    expect(screen.getByText(/Folha considerada integral no mês/)).toBeTruthy();
    // Σ turmas + sem turma = total: 1000+1000+500+200 de receita prevista em novembro
    const kpi = screen.getAllByText("Receita prevista").map((e) => e.closest(".rounded-2xl")).find(Boolean);
    expect(plain(kpi)).toContain("R$ 2.700,00");
  });

  it("com ?turma= a turma filtrada tem EXATAMENTE os números da linha dela sem filtro, e as linhas 'sem turma' somem", async () => {
    seed();
    const full = open("/relatorios");
    await waitFor(() => expect(rowOf("Turma A")).toBeTruthy());
    const unfiltered = plain(rowOf("Turma A"));
    full.unmount();

    open("/relatorios?turma=A");
    await waitFor(() => expect(screen.getByTestId("class-chip").textContent).toContain("Turma A"));
    await waitFor(() => expect(rowOf("Turma A")).toBeTruthy());
    expect(plain(rowOf("Turma A"))).toBe(unfiltered);
    expect(screen.queryByText("Turma B")).toBeNull();
    expect(screen.queryByText("Receita sem turma")).toBeNull();
    expect(screen.getByText("Saúde da turma")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Limpar filtros" })).toBeTruthy();
  });

  it("realizado no mês em andamento é parcial (aviso); no mês fechado não", async () => {
    seed();
    const open1 = open("/relatorios?exibir=realizado");
    await waitFor(() => expect(screen.getByTestId("partial-notice")).toBeTruthy());
    open1.unmount();
    cleanup();

    open("/relatorios?mes=2026-10");
    await waitFor(() => expect(rowOf("Turma A")).toBeTruthy());
    // mês fechado: abre no realizado, sem aviso de parcial; o chip diz que é o mês anterior fechado
    expect(screen.getByRole("button", { name: "Realizado" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByTestId("partial-notice")).toBeNull();
    expect(screen.getByText(/Mês anterior fechado: outubro de 2026/)).toBeTruthy();
  });

  it("o intervalo livre (de/até) é só da aba Mensalidades: nas outras abas não aparece nem vaza", async () => {
    seed();
    open("/relatorios?aba=mensalidades&de=2026-11-01&ate=2026-11-10");
    await waitFor(() => expect(screen.getByTestId("custom-range-chip").textContent).toContain("Intervalo personalizado"));
    await waitFor(() => expect(screen.getByText(/Mensalidades \(\d+ registros?\)/)).toBeTruthy());
    cleanup();

    open("/relatorios?de=2026-11-01&ate=2026-11-10");
    await waitFor(() => expect(rowOf("Turma A")).toBeTruthy());
    expect(screen.queryByTestId("custom-range-chip")).toBeNull();
  });

  it("falha de carga: aviso com 'Tentar de novo' no lugar dos números, nunca zeros", async () => {
    seed();
    mocks.failPayroll = true;
    open("/relatorios");
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Não foi possível carregar"));
    expect(screen.getByRole("button", { name: "Tentar de novo" })).toBeTruthy();
    expect(screen.queryByText(/R\$ 0,00/)).toBeNull();
  });

  it("trocar de aba mantém mês e turma", async () => {
    seed();
    const user = userEvent.setup();
    open("/relatorios?turma=A&mes=2026-10");
    await waitFor(() => expect(rowOf("Turma A")).toBeTruthy());
    await user.click(screen.getByRole("tab", { name: "Inadimplência" }));
    await waitFor(() => expect(screen.getByText("Situação da turma")).toBeTruthy());
    expect(screen.getByTestId("class-chip").textContent).toContain("Turma A");
    expect(within(screen.getByRole("tab", { name: "Inadimplência" })).getByText("Inadimplência")).toBeTruthy();
  });
});
