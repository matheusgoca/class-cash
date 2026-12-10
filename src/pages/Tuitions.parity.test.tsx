// @vitest-environment jsdom
// Garantia do PR: os cartões do mês em Mensalidades dão os mesmos valores que Relatórios com o filtro de datas no mesmo
// mês, e Previsto = Pagas + A vencer + Em atraso fecha mesmo com multa, desconto, bolsa, cancelada e renegociação.
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const mocks = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, unknown>[]> }));
vi.mock("@/hooks/use-media-query", () => ({ useMediaQuery: () => false, NARROW_QUERY: "narrow" }));
vi.mock("@/contexts/SchoolContext", () => ({ useSchool: () => ({ schoolId: "school-1" }) }));
vi.mock("@/integrations/supabase/client", async () => {
  const { createFakePostgrest } = await vi.importActual<typeof import("@/lib/fakePostgrest")>("@/lib/fakePostgrest");
  return { supabase: { from: (t: string) => createFakePostgrest(mocks.tables).client.from(t) } };
});

import Reports from "./Reports";
import Tuitions from "./Tuitions";

// Relógio fixo: 10/05/2026 em São Paulo. Dados fictícios.
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(new Date("2026-05-10T15:00:00Z"));
afterEach(cleanup);

const S = "school-1";
let n = 0;
const t = (due: string, o: Record<string, unknown>) => ({
  id: `t${n++}`, school_id: S, student_id: "s1", contract_id: "c1", description: "", payment_method: null, paid_date: null,
  final_amount: null, amount: 0, status: "pending", due_date: due, discount_applied: 0, penalty_amount: 0,
  renegotiation_id: null, renegotiations: null, students: { full_name: "Ana" }, contracts: null, ...o,
});
mocks.tables = {
  students: [{ id: "s1", school_id: S, full_name: "Ana" }],
  contracts: [],
  classes: [],
  expenses: [],
  service_charges: [],
  tuitions: [
    t("2026-05-02", { status: "paid", amount: 1000, final_amount: 1020.37, penalty_amount: 20.37, paid_date: "2026-05-08" }),
    t("2026-05-03", { status: "paid", amount: 500, final_amount: 480, discount_applied: 20, paid_date: "2026-05-01" }),
    t("2026-05-01", { amount: 300.15, penalty_amount: 9 }),
    t("2026-05-28", { amount: 200.25 }),
    t("2026-05-20", { status: "paid", amount: 0, final_amount: 0, payment_method: "bolsa" }),
    t("2026-05-20", { status: "cancelled", amount: 999 }),
    t("2026-05-20", { status: "cancelled", amount: 999, renegotiation_id: "r1" }),
    t("2026-04-20", { amount: 777 }),
    t("2026-06-20", { amount: 888 }),
  ],
};

const money = (text: string) => {
  const m = /R\$\s*([\d.]+,\d{2})/.exec(text.replace(/\s/g, " "));
  if (!m) throw new Error(`sem valor em: ${text}`);
  return Number(m[1].replace(/\./g, "").replace(",", "."));
};
const cardText = (label: string) =>
  screen.getByText((_, el) => el?.textContent === label && /^(SPAN|P)$/.test(el.tagName)).closest("button, [class*=rounded]")!.textContent!;

describe("paridade com Relatórios e fechamento do mês", () => {
  it("Previsto, Pagas, A vencer e Em atraso batem com Total, Pagos, Pendentes e Atrasados do mesmo mês", async () => {
    // O mês do filtro global é o de vencimento: a aba Mensalidades dos Relatórios só baixa maio.
    const reports = render(<MemoryRouter initialEntries={["/relatorios?aba=mensalidades&mes=2026-05"]}><Reports /></MemoryRouter>);
    await waitFor(() => expect(screen.getByTestId("tuitions-count").textContent).toBe("7 mensalidades"));
    // Valor final da lista (a mesma coluna do arquivo exportado), por situação; a cancelada fica fora, como no Total.
    const rows = [...reports.container.querySelectorAll("tbody tr")].map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent ?? ""));
    const sum = (pred: (status: string) => boolean) => rows.filter((r) => pred(r[5])).reduce((acc, r) => acc + money(r[4]), 0);
    const before = {
      forecast: sum((st) => st !== "Cancelada"),
      paid: sum((st) => st === "Paga"), // a bolsa 100% vale R$ 0 e não altera a soma
      upcoming: sum((st) => st === "Pendente"),
      overdue: sum((st) => st === "Atrasada"),
    };
    cleanup();

    render(<MemoryRouter initialEntries={["/mensalidades?mes=2026-05"]}><Tuitions /></MemoryRouter>);
    await screen.findByRole("tab", { name: /Em atraso \(/ });
    const after = {
      forecast: money(cardText("Previsto")),
      paid: money(cardText("Pagas")),
      upcoming: money(cardText("A vencer")),
      overdue: money(cardText("Em atraso (vencidas no mês)")),
    };
    expect(after).toEqual(before);
    expect(after).toEqual({ forecast: 2000.77, paid: 1500.37, upcoming: 200.25, overdue: 300.15 });
    expect(after.paid + after.upcoming + after.overdue).toBeCloseTo(after.forecast, 2);
  });
});
