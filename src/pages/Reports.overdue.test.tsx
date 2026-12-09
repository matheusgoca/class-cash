// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeAll } from "vitest";
import { render, screen, cleanup, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";

const mocks = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, unknown>[]>, fail: false }));

vi.mock("@/hooks/use-media-query", () => ({ useMediaQuery: () => false, NARROW_QUERY: "narrow" }));
vi.mock("@/contexts/SchoolContext", () => ({ useSchool: () => ({ schoolId: "school-1" }) }));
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
beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
});

const S = "school-1";
const tu = (id: string, student: string, name: string, due: string, o: Record<string, unknown> = {}) => ({
  id, school_id: S, student_id: student, description: "", payment_method: null, paid_date: null, final_amount: null, amount: 100, status: "pending", due_date: due, renegotiation_id: null,
  students: { full_name: name }, contracts: { class_id: "A", classes: { name: "1º Ano" } }, ...o,
});
const seed = () => {
  mocks.tables = {
    classes: [{ id: "A", school_id: S, name: "1º Ano" }],
    tuitions: [tu("t1", "s1", "Ana", "2026-04-05"), tu("t2", "s1", "Ana", "2026-03-05"), tu("t3", "s2", "Bia", "2025-01-05", { amount: 900 })],
  };
};
const Where = () => {
  const l = useLocation();
  return <p data-testid="where">{l.pathname + l.search}</p>;
};
const open = () => render(<MemoryRouter initialEntries={["/relatorios?aba=inadimplencia"]}><Reports /><Where /></MemoryRouter>);
const plain = (el: Element | null) => (el?.textContent ?? "").replace(/\s/g, " ");
const card = (label: string) => screen.getByText(label).closest("[class*=rounded]")!;

describe("Relatórios, aba Inadimplência: alunos em atraso", () => {
  it("todo o vencido, de qualquer mês, com maior atraso e quantos alunos", async () => {
    seed();
    open();
    await waitFor(() => expect(plain(card("Em atraso hoje"))).toContain("R$ 1.100,00"));
    expect(plain(card("Em atraso hoje"))).toContain("3 mensalidades · 2 alunos");
    // a mais antiga é a de 05/01/2025 (Bia), 490 dias antes de 10/05/2026
    expect(plain(card("Maior atraso"))).toContain("490 dias");
    expect(plain(card("Maior atraso"))).toContain("Bia · 1º Ano");
  });

  it("'Ver alunos em atraso' abre Mensalidades > Em atraso já filtrada pela turma", async () => {
    seed();
    const user = userEvent.setup();
    open();
    const row = (await screen.findAllByText("1º Ano")).map((e) => e.closest("tr")).find(Boolean)!;
    await user.click(within(row).getByRole("button", { name: /Ver alunos em atraso/ }));
    expect(screen.getByTestId("where").textContent).toBe("/mensalidades?aba=atraso&turma=A");
  });

  it("falha de carga: um aviso com 'Tentar de novo', nunca zeros", async () => {
    seed();
    mocks.fail = true;
    open();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Não foi possível carregar"));
    expect(screen.getByRole("button", { name: "Tentar de novo" })).toBeTruthy();
    expect(screen.queryByText(/R\$ 0,00/)).toBeNull();
    expect(screen.queryByText(/0 alunos/)).toBeNull();
  });
});
