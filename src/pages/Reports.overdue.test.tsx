// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const mocks = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, unknown>[]>, fail: false }));

vi.mock("@/contexts/SchoolContext", () => ({ useSchool: () => ({ schoolId: "school-1" }) }));
vi.mock("@/components/reports/ClassProfitability", () => ({ ClassProfitability: () => null }));
vi.mock("@/integrations/supabase/client", async () => {
  const { createFakePostgrest } = await vi.importActual<typeof import("@/lib/fakePostgrest")>("@/lib/fakePostgrest");
  return {
    supabase: {
      from: (t: string) => {
        const fake = createFakePostgrest(mocks.tables);
        if (mocks.fail && t === "tuitions") fake.failOn("tuitions", 0, new Error("falha"));
        return fake.client.from(t);
      },
    },
  };
});

import Reports from "./Reports";

// Relógio fixo: 10/05/2026 em São Paulo. Dados fictícios.
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(new Date("2026-05-10T15:00:00Z"));
afterEach(() => {
  cleanup();
  mocks.fail = false;
});

const S = "school-1";
const tu = (id: string, student: string, due: string, o: Record<string, unknown> = {}) => ({
  id, school_id: S, student_id: student, contract_id: "c1", description: "", payment_method: null, paid_date: null, final_amount: null, amount: 100, status: "pending", due_date: due, ...o,
});
const seed = () => {
  mocks.tables = {
    students: [{ id: "s1", school_id: S, full_name: "Ana" }, { id: "s2", school_id: S, full_name: "Bia" }],
    contracts: [{ id: "c1", school_id: S, class_id: "A", classes: { name: "1º Ano" } }],
    classes: [{ id: "A", school_id: S, name: "1º Ano" }],
    tuitions: [tu("t1", "s1", "2026-04-05"), tu("t2", "s1", "2026-03-05"), tu("t3", "s2", "2025-01-05", { amount: 900 })],
    expenses: [],
    service_charges: [],
  };
};
const open = () => render(<MemoryRouter><Reports /></MemoryRouter>);
const plain = (el: HTMLElement) => el.textContent!.replace(/\s/g, " ");

describe("Relatórios: resumo de alunos em atraso", () => {
  it("só leitura, todos os meses, com link para a aba Em atraso, sem renegociar", async () => {
    seed();
    open();
    await waitFor(() => expect(plain(screen.getByTestId("overdue-summary"))).toContain("2 alunos"));
    const summary = screen.getByTestId("overdue-summary");
    expect(plain(summary)).toContain("R$ 1.100,00");
    expect(plain(summary)).toContain("todos os meses");
    expect(screen.getByRole("link", { name: "Ver alunos em atraso" }).getAttribute("href")).toBe("/mensalidades?aba=atraso");
    expect(screen.queryByRole("button", { name: /Renegociar|Ver mensalidades/ })).toBeNull();
  });

  it("média de atraso em pt-BR com vírgula", async () => {
    seed();
    open();
    // Janela de 3 meses: abril (1 mês) e março (2 meses) → 1,5
    await waitFor(() => expect(plain(screen.getByTestId("average-delay"))).toBe("1,5 mês"));
  });

  it("falha de carga: o resumo diz 'Não carregou', nunca zero alunos", async () => {
    seed();
    mocks.fail = true;
    open();
    await waitFor(() => expect(plain(screen.getByTestId("overdue-summary"))).toContain("Não carregou"));
    expect(plain(screen.getByTestId("overdue-summary"))).not.toMatch(/0 aluno/);
  });
});
