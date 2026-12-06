// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import type { FakeCall } from "@/lib/fakePostgrest";

// KPIs do Dashboard com mais de 1.000 mensalidades: o servidor falso corta cada resposta em 1.000 linhas, como o Supabase.
const mocks = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, unknown>[]>, calls: [] as FakeCall[] }));

vi.mock("@/contexts/SchoolContext", () => ({ useSchool: () => ({ schoolId: "school-1" }) }));
vi.mock("@/integrations/supabase/client", async () => {
  const { createFakePostgrest } = await vi.importActual<typeof import("@/lib/fakePostgrest")>("@/lib/fakePostgrest");
  const { fakePayrollRpc } = await vi.importActual<typeof import("@/lib/fakePayroll")>("@/lib/fakePayroll");
  return {
    supabase: {
      from: (t: string) => {
        const fake = createFakePostgrest(mocks.tables);
        const q = fake.client.from(t);
        mocks.calls.push(fake.calls[0]);
        return q;
      },
      rpc: fakePayrollRpc(0),
    },
  };
});

import { FinancialMetrics } from "./FinancialMetrics";

afterEach(() => {
  cleanup();
  mocks.calls.length = 0;
});

// Relógio fixo no meio do mês: com o relógio real, no dia 1º o vencimento day(1) ainda não "venceu" (vencido = antes de
// hoje em São Paulo) e a taxa virava "Sem histórico de cobrança" (quebrou em 01/12/2026). Só o Date é falso.
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(new Date("2026-11-20T15:00:00Z"));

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
  it("Recebido no mês e Inadimplência do mês contam todas as linhas do mês", async () => {
    seed();
    render(<FinancialMetrics selectedMonth={M} onMonthChange={() => {}} />);
    expect(await screen.findByText("Recebido no mês")).toBeTruthy();
    // 1.800 × 10 (com o corte antigo seriam no máximo 1.000 linhas, misturadas com as de outros anos)
    expect(screen.getAllByText(/^R\$\s18\.000,00$/).length).toBeGreaterThan(0);
    // 450 × 10 ÷ (1.800 × 10 + 450 × 10) = 20%
    expect(screen.getByTestId("monthly-delinquency").textContent).toBe("20,0%");
  });

  it("busca só a janela M−2..M no servidor (vencimento ou pagamento) e pagina", async () => {
    seed();
    render(<FinancialMetrics selectedMonth={M} onMonthChange={() => {}} />);
    await screen.findByText("Recebido no mês");
    const pages = mocks.calls.filter((c) => c.table === "tuitions" && c.range);
    expect(pages.length).toBeGreaterThanOrEqual(3); // 1.000 + 1.000 + 250
    for (const p of pages) {
      const or = p.filters.find(([op]) => op === "or");
      expect(String(or?.[2])).toMatch(/due_date\.gte\..*paid_date\.gte\./);
    }
    // contagem de professores sem baixar linhas; alunos vêm paginados (a base da escola precisa de ativos e inativos)
    const teachers = mocks.calls.find((c) => c.table === "teachers_directory")!;
    expect(teachers.head).toBe(true);
    expect(mocks.calls.some((c) => c.table === "students" && c.range)).toBe(true);
  });

  it("mês sem nada vencido (futuro): Inadimplência do Mês mostra 'Sem histórico de cobrança', não 0%", async () => {
    seed();
    const next = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    const N = `${next.getFullYear()}-${pad(next.getMonth() + 1)}`;
    mocks.tables.tuitions.push(tuition({ amount: 50, status: "pending", due_date: `${N}-10`, paid_date: null }));
    render(<FinancialMetrics selectedMonth={N} onMonthChange={() => {}} />);
    expect((await screen.findByTestId("monthly-delinquency")).textContent).toBe("Sem histórico de cobrança");
    expect(screen.getByText("Nenhuma mensalidade vencida no mês")).toBeTruthy();
  });

  it("canceladas e bolsa 100% do mês não mudam a taxa", async () => {
    seed();
    mocks.tables.tuitions.push(
      tuition({ amount: 9999, status: "cancelled", due_date: day(1), paid_date: null }),
      // bolsa marcada pela forma de pagamento, mesmo que a linha viesse com valor: fora da conta
      tuition({ amount: 9999, final_amount: null, status: "overdue", due_date: day(1), paid_date: null, payment_method: "bolsa" }),
    );
    render(<FinancialMetrics selectedMonth={M} onMonthChange={() => {}} />);
    expect((await screen.findByTestId("monthly-delinquency")).textContent).toBe("20,0%");
  });

  it("comparação com o mês anterior não leva mais o rótulo 'salário atual' (a folha é a de cada mês)", async () => {
    seed();
    const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const P = `${prev.getFullYear()}-${pad(prev.getMonth() + 1)}`;
    const before = new Date(now.getFullYear(), now.getMonth() - 2, 1);
    const B = `${before.getFullYear()}-${pad(before.getMonth() + 1)}`;
    mocks.tables.tuitions.push(
      tuition({ amount: 100, final_amount: 100, status: "paid", due_date: `${P}-05`, paid_date: `${P}-05` }),
      tuition({ amount: 50, final_amount: 50, status: "paid", due_date: `${B}-05`, paid_date: `${B}-05` }),
    );
    // mês fechado: o destaque compara com o mês anterior; salário é o de cada mês, sem aviso de "salário atual"
    render(<FinancialMetrics selectedMonth={P} onMonthChange={() => {}} />);
    expect(await screen.findAllByText(/vs \S+$/)).toBeTruthy();
    expect(screen.queryByText(/salário atual/)).toBeNull();
  });
});
