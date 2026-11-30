// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import type { FakeCall } from "@/lib/fakePostgrest";

// KPIs do Dashboard com mais de 1.000 mensalidades: o servidor falso corta cada resposta em 1.000 linhas, como o Supabase.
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
      rpc: () => Promise.resolve({ data: 0, error: null }),
    },
  };
});

import { FinancialMetrics } from "./FinancialMetrics";

afterEach(() => {
  cleanup();
  mocks.calls.length = 0;
});

const pad = (n: number) => String(n).padStart(2, "0");
const now = new Date();
const M = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
const day = (d: number) => `${M}-${pad(d)}`;
let seq = 0;
const tuition = (o: Record<string, unknown>) => ({ id: `t${String(seq++).padStart(6, "0")}`, school_id: "school-1", payment_method: null, ...o });

function seed() {
  seq = 0;
  mocks.tables = {
    students: [{ id: "s1", school_id: "school-1", status: "active" }],
    teachers_directory: [],
    expenses: [],
    service_charges: [],
    contracts: [],
    tuitions: [
      // 1.800 pagas no mês (vencimento e pagamento em M)
      ...Array.from({ length: 1800 }, () => tuition({ amount: 10, final_amount: 10, status: "paid", due_date: day(1), paid_date: day(1) })),
      // 450 vencidas com vencimento em M
      ...Array.from({ length: 450 }, () => tuition({ amount: 10, final_amount: null, status: "overdue", due_date: day(1), paid_date: null })),
      // 900 de outros anos: fora da janela, não podem entrar nem pesar na consulta
      ...Array.from({ length: 900 }, () => tuition({ amount: 999, final_amount: 999, status: "paid", due_date: "2019-03-05", paid_date: "2019-03-05" })),
    ],
  };
}

describe("FinancialMetrics com mais de 1.000 mensalidades", () => {
  it("Receita Recebida e Inadimplência do Mês contam todas as linhas do mês", async () => {
    seed();
    render(<FinancialMetrics selectedMonth={M} onMonthChange={() => {}} />);
    expect(await screen.findByText("Receita Recebida no Mês")).toBeTruthy();
    // 1.800 × 10 (com o corte antigo seriam no máximo 1.000 linhas, misturadas com as de outros anos)
    expect(screen.getAllByText(/^R\$\s18\.000,00$/).length).toBeGreaterThan(0);
    // 450 × 10 ÷ (1.800 × 10 + 450 × 10) = 20%
    expect(screen.getByText("20.0%")).toBeTruthy();
  });

  it("busca só a janela M−1..M no servidor (vencimento ou pagamento) e pagina", async () => {
    seed();
    render(<FinancialMetrics selectedMonth={M} onMonthChange={() => {}} />);
    await screen.findByText("Receita Recebida no Mês");
    const pages = mocks.calls.filter((c) => c.table === "tuitions" && c.range);
    expect(pages.length).toBeGreaterThanOrEqual(3); // 1.000 + 1.000 + 250
    for (const p of pages) {
      const or = p.filters.find(([op]) => op === "or");
      expect(String(or?.[2])).toMatch(/due_date\.gte\..*paid_date\.gte\./);
    }
    // contagem de alunos sem baixar linhas
    const students = mocks.calls.find((c) => c.table === "students")!;
    expect(students.head).toBe(true);
  });
});
