// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const mocks = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, unknown>[]> }));
vi.mock("@/contexts/SchoolContext", () => ({ useSchool: () => ({ schoolId: "school-1" }) }));
vi.mock("@/integrations/supabase/client", async () => {
  const { createFakePostgrest } = await vi.importActual<typeof import("@/lib/fakePostgrest")>("@/lib/fakePostgrest");
  return { supabase: { from: (t: string) => createFakePostgrest(mocks.tables).client.from(t) } };
});
import { BillingStrip } from "./BillingStrip";

// Relógio fixo: 10/05/2026 em São Paulo. Escola fictícia.
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(new Date("2026-05-10T15:00:00Z"));
afterEach(cleanup);

let n = 0;
const t = (o: Record<string, unknown>) => ({ id: `t${String(n++).padStart(6, "0")}`, school_id: "school-1", amount: 100, final_amount: null, paid_date: null, payment_method: null, ...o });

describe("Faixa de cobrança", () => {
  it("quatro totais e o botão para o quadro de cobrança (Mensalidades), com mais de 1.000 linhas", async () => {
    n = 0;
    mocks.tables = {
      tuitions: [
        ...Array.from({ length: 1200 }, () => t({ status: "overdue", due_date: "2026-04-05" })),
        t({ status: "pending", due_date: "2026-05-10" }),
        t({ status: "pending", due_date: "2026-05-15", amount: 300 }),
        t({ status: "pending", due_date: "2026-06-10" }), // fora dos 7 dias
        t({ status: "paid", due_date: "2026-05-05", paid_date: "2026-05-06", final_amount: 102 }),
        t({ status: "paid", due_date: "2026-04-05", paid_date: "2026-04-06" }), // paga em abril
        { ...t({ status: "overdue", due_date: "2026-04-05" }), school_id: "outra" }, // outra escola
      ],
    };
    render(
      <MemoryRouter>
        <BillingStrip selectedMonth="2026-05" />
      </MemoryRouter>,
    );
    expect((await screen.findByTestId("billing-overdue")).textContent).toBe("1200 mensalidades");
    expect(screen.getByText(/120\.000,00/)).toBeTruthy();
    expect(screen.getByTestId("billing-today").textContent).toBe("1 mensalidade");
    expect(screen.getByTestId("billing-next").textContent).toBe("1 mensalidade");
    expect(screen.getByText(/300,00/)).toBeTruthy();
    expect(screen.getByTestId("billing-paid").textContent).toBe("1 mensalidade");
    expect(screen.getByText("Pagas em maio")).toBeTruthy();
    const link = screen.getByRole("link", { name: "Abrir quadro de cobrança" });
    expect(link.getAttribute("href")).toBe("/mensalidades?aba=atraso");
  });
});
