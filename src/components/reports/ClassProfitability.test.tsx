// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render as rtlRender, screen, cleanup, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactElement } from "react";

const render = (ui: ReactElement) => rtlRender(<MemoryRouter>{ui}</MemoryRouter>);
import type { FakeCall } from "@/lib/fakePostgrest";

const mocks = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, unknown>[]>, calls: [] as FakeCall[] }));

vi.mock("@/contexts/SchoolContext", () => ({ useSchool: () => ({ schoolId: "school-1" }) }));
vi.mock("@/integrations/supabase/client", async () => {
  const { createFakePostgrest } = await vi.importActual<typeof import("@/lib/fakePostgrest")>("@/lib/fakePostgrest");
  return {
    supabase: {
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
