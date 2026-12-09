// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import type * as XlsxModule from "xlsx";

const mocks = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  workbooks: [] as unknown[],
}));

vi.mock("@/contexts/SchoolContext", () => ({ useSchool: () => ({ schoolId: "school-1" }) }));
vi.mock("@/integrations/supabase/client", async () => {
  const { createFakePostgrest } = await vi.importActual<typeof import("@/lib/fakePostgrest")>("@/lib/fakePostgrest");
  return { supabase: { from: (t: string) => createFakePostgrest(mocks.tables).client.from(t) } };
});
vi.mock("xlsx", async () => {
  const actual = await vi.importActual<typeof XlsxModule>("xlsx");
  return { ...actual, writeFile: (wb: unknown) => void mocks.workbooks.push(wb) };
});

import * as XLSX from "xlsx";
import Reports from "./Reports";

beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => {};
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
});

const S = "school-1";
const tu = (id: string, o: Record<string, unknown>) => ({
  id, school_id: S, student_id: "s1", contract_id: "c1", description: id, payment_method: null, paid_date: null, final_amount: null,
  due_date: "2026-11-05", renegotiation_id: null, students: { full_name: "Aluno" }, contracts: { class_id: "A", classes: { name: "1º Ano" } }, ...o,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-15T15:00:00Z"));
  mocks.workbooks.length = 0;
  mocks.tables = {
    students: [{ id: "s1", school_id: S, full_name: "Aluno" }],
    contracts: [{ id: "c1", school_id: S, class_id: "A", classes: { name: "1º Ano" } }],
    classes: [{ id: "A", school_id: S, name: "1º Ano" }],
    tuitions: [
      // multa: base 100, pago 110
      tu("multa", { amount: 100, final_amount: 110, status: "paid", paid_date: "2026-11-06" }),
      // pago abaixo do base: base 200, pago 170
      tu("abaixo", { amount: 200, final_amount: 170, status: "paid", paid_date: "2026-11-06" }),
      // bolsa 100%
      tu("bolsa", { amount: 0, final_amount: 0, status: "paid", paid_date: "2026-11-05", payment_method: "bolsa" }),
      tu("pendente", { amount: 300, status: "pending", due_date: "2026-11-30" }),
      tu("cancelada", { amount: 5000, status: "cancelled" }),
    ],
    expenses: [],
    service_charges: [],
  };
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const money = (text: string | null) => (text ?? "").replace(/\s/g, " ");

async function renderReports() {
  render(
    <MemoryRouter initialEntries={["/relatorios?aba=mensalidades"]}>
      <Reports />
    </MemoryRouter>,
  );
  await waitFor(() => expect(screen.getByText("Mensalidades (5 registros)")).toBeTruthy());
}

describe("Relatórios: cartões Total e Pagos pela definição única", () => {
  it("Total exclui cancelada e conta bolsa; Pagos usa o valor final e exclui bolsa", async () => {
    await renderReports();
    const total = money(screen.getByTestId("reports-card-total").textContent);
    expect(total).toBe("Total4R$ 580,00"); // 110 + 170 + 0 + 300
    const paid = money(screen.getByTestId("reports-card-paid").textContent);
    expect(paid).toContain("Pagos2R$ 280,00"); // 110 + 170
    expect(paid).toContain("Bolsa 100%: 1");
  });
});

describe("Relatórios: cancelada em português na tabela, no filtro e na exportação", () => {
  it("a tabela mostra 'Cancelada' e o filtro de status tem essa opção", async () => {
    const user = userEvent.setup();
    await renderReports();
    expect(screen.getByText("Cancelada")).toBeTruthy();
    expect(screen.queryByText("cancelled")).toBeNull();

    const statusTrigger = screen.getByText("Todos os status").closest("button")!;
    await user.click(statusTrigger);
    await user.click(await screen.findByRole("option", { name: "Cancelada" }));
    await waitFor(() => expect(screen.getByText("Mensalidades (1 registro)")).toBeTruthy());
  });

  it("CSV: a cancelada sai como 'Cancelada', nunca 'Atrasado', e fica fora do Total Geral", async () => {
    const blobs: Blob[] = [];
    URL.createObjectURL = vi.fn((b: Blob) => (blobs.push(b), "blob:x")) as typeof URL.createObjectURL;
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const user = userEvent.setup();
    await renderReports();

    await user.click(screen.getByRole("button", { name: /Exportar/ }));
    await user.click(await screen.findByRole("menuitem", { name: /Exportar CSV/ }));
    await waitFor(() => expect(blobs).toHaveLength(1));

    const csv = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.readAsText(blobs[0]);
    });
    const lines = csv.split(/\r?\n/);
    const cancelled = lines.find((l) => l.endsWith(",cancelada"))!;
    expect(cancelled.split(",")[3]).toBe("Cancelada");
    expect(lines).toContain("Total Geral,4 registros,580,,,,");
    expect(lines).toContain("Pagos,2 registros,280,,,,");
  });

  it("Excel: mesma regra de rótulo e de resumo", async () => {
    const user = userEvent.setup();
    await renderReports();

    await user.click(screen.getByRole("button", { name: /Exportar/ }));
    await user.click(await screen.findByRole("menuitem", { name: /Exportar Excel/ }));
    await waitFor(() => expect(mocks.workbooks).toHaveLength(1));

    const wb = mocks.workbooks[0] as XlsxModule.WorkBook;
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets["Mensalidades"], { header: 1 });
    expect(rows.find((r) => r[6] === "cancelada")?.[3]).toBe("Cancelada");
    expect(rows.find((r) => r[0] === "Total Geral")).toEqual(["Total Geral", "4 registros", 580]);
    expect(rows.find((r) => r[0] === "Pagos")).toEqual(["Pagos", "2 registros", 280]);
  });
});
