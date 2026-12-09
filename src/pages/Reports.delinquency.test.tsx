// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const mocks = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, unknown>[]> }));

vi.mock("@/contexts/SchoolContext", () => ({ useSchool: () => ({ schoolId: "school-1" }) }));
vi.mock("@/integrations/supabase/client", async () => {
  const { createFakePostgrest } = await vi.importActual<typeof import("@/lib/fakePostgrest")>("@/lib/fakePostgrest");
  return { supabase: { from: (t: string) => createFakePostgrest(mocks.tables).client.from(t) } };
});

import Reports from "./Reports";
import { currentMonthSaoPaulo } from "@/lib/dateUtils";
import { shiftMonth } from "@/lib/dashboardMonth";

// Relógio fixo (só o Date): o mês vem de São Paulo pelas funções do app, então o teste vale em qualquer fuso da máquina.
// No test:dates vale a data dele (FAKE_NOW); fora dele, um meio de mês qualquer.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(process.env.FAKE_NOW ?? "2026-11-15T15:00:00Z"));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const S = "school-1";
let n = 0;
const tu = (o: Record<string, unknown>) => ({
  id: `t${String(n++).padStart(6, "0")}`, school_id: S, student_id: "s1", description: "", payment_method: null, paid_date: null, final_amount: null, renegotiation_id: null,
  students: { full_name: "Aluno" }, contracts: { class_id: "A", classes: { name: "1º Ano" } }, ...o,
});
const plain = (el: Element | null) => (el?.textContent ?? "").replace(/\s/g, " ");
const card = (label: string) => screen.getByText(label).closest("[class*=rounded]")!;

describe("Relatórios, aba Inadimplência (definição única, 3 meses até o mês do filtro)", () => {
  it("mais de 1.000 mensalidades; fora da janela, canceladas e bolsa não contam", async () => {
    n = 0;
    const current = currentMonthSaoPaulo();
    const m1 = shiftMonth(current, -1); // dentro da janela, já vencido
    const old = shiftMonth(current, -4); // fora da janela
    mocks.tables = {
      classes: [{ id: "A", school_id: S, name: "1º Ano" }],
      tuitions: [
        ...Array.from({ length: 1200 }, () => tu({ amount: 10, final_amount: 10, status: "paid", due_date: `${m1}-05`, paid_date: `${m1}-05` })),
        ...Array.from({ length: 300 }, () => tu({ amount: 10, status: "overdue", due_date: `${m1}-05` })),
        ...Array.from({ length: 400 }, () => tu({ amount: 10, status: "overdue", due_date: `${old}-05` })),
        tu({ amount: 5000, status: "cancelled", due_date: `${m1}-05` }),
        tu({ amount: 5000, final_amount: 0, status: "overdue", due_date: `${m1}-05`, payment_method: "bolsa" }),
      ],
    };
    render(<MemoryRouter initialEntries={["/relatorios?aba=inadimplencia"]}><Reports /></MemoryRouter>);
    // 300 × 10 ÷ (1.200 × 10 + 300 × 10) = 20%
    await waitFor(() => expect(plain(card("Inadimplência 3 meses"))).toContain("20,0%"), { timeout: 5000 });
    // todo o vencido em aberto, de qualquer mês, sem cancelada e sem valor de bolsa: 700 × R$ 10, de um aluno só
    expect(plain(card("Em atraso hoje"))).toContain("R$ 7.000,00");
    expect(plain(card("Em atraso hoje"))).toContain("1 aluno");
  });

  it("sem nada vencido: 'Sem histórico', nunca 0%", async () => {
    n = 0;
    mocks.tables = { classes: [{ id: "A", school_id: S, name: "1º Ano" }], tuitions: [] };
    render(<MemoryRouter initialEntries={["/relatorios?aba=inadimplencia"]}><Reports /></MemoryRouter>);
    await waitFor(() => expect(plain(card("Inadimplência 3 meses"))).toContain("Sem histórico de cobrança"));
    expect(plain(card("Inadimplência 3 meses"))).not.toContain("0%");
  });
});
