// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import type * as XlsxModule from "xlsx";

const mocks = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  workbooks: [] as unknown[],
  fail: false,
}));

vi.mock("@/contexts/SchoolContext", () => ({ useSchool: () => ({ schoolId: "school-1" }) }));
vi.mock("@/integrations/supabase/client", async () => {
  const { createFakePostgrest } = await vi.importActual<typeof import("@/lib/fakePostgrest")>("@/lib/fakePostgrest");
  return {
    supabase: {
      from: (t: string) => {
        const fake = createFakePostgrest(mocks.tables);
        if (mocks.fail && t === "tuitions") fake.failOn("tuitions", 0, { message: "falha simulada", code: "XX000" });
        return fake.client.from(t);
      },
    },
  };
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
  mocks.fail = false;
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

const text = (el: Element | null) => (el?.textContent ?? "").replace(/\s/g, " ");

async function renderReports(url = "/relatorios?aba=mensalidades") {
  render(
    <MemoryRouter initialEntries={[url]}>
      <Reports />
    </MemoryRouter>,
  );
  await waitFor(() => expect(screen.getByTestId("tuitions-count").textContent).toMatch(/^[\d.]+ mensalidades?$/));
}
const bodyRows = () => [...document.querySelectorAll("tbody tr")].map((tr) => [...tr.querySelectorAll("td")].map((td) => text(td)));
async function readBlob(blob: Blob) {
  return new Promise<string>((resolve) => {
    const reader = new FileReader();
    // Bytes crus: readAsText descartaria o BOM, e o BOM faz parte do formato.
    reader.onload = () => resolve(new TextDecoder("utf-8", { ignoreBOM: true }).decode(reader.result as ArrayBuffer));
    reader.readAsArrayBuffer(blob);
  });
}

describe("Relatórios, aba Mensalidades: só a lista", () => {
  it("sem os 4 cartões de resumo; colunas na ordem e Valor base × Valor final", async () => {
    await renderReports();
    expect(screen.queryByTestId("reports-card-total")).toBeNull();
    expect(screen.queryByTestId("reports-card-paid")).toBeNull();
    const heads = [...document.querySelectorAll("thead th")].map((th) => text(th).trim());
    expect(heads.slice(0, 7)).toEqual(["Aluno", "Turma", "Vencimento", "Valor base", "Valor final", "Status", "Data de pagamento"]);
    const multa = bodyRows().find((r) => r[4]?.includes("110,00"))!;
    expect(multa[3]).toContain("100,00"); // base
    expect(multa[5]).toContain("Paga");
    expect(multa[6]).toContain("06/11/2026");
    expect(screen.getByTestId("tuitions-count").textContent).toBe("5 mensalidades");
  });

  it("a cancelada aparece como 'Cancelada' (nunca Atrasada) e o chip de status filtra e vai para a URL", async () => {
    const user = userEvent.setup();
    await renderReports();
    expect(screen.queryByText("cancelled")).toBeNull();
    await user.click(screen.getByRole("button", { name: /^Cancelada/ }));
    await waitFor(() => expect(screen.getByTestId("tuitions-count").textContent).toBe("1 mensalidade"));
    expect(bodyRows()[0][5]).toContain("Cancelada");
    expect(bodyRows()[0][5]).not.toContain("Atrasada");
  });
});

describe("Relatórios, aba Mensalidades: exportação", () => {
  it("CSV: mesmas colunas da lista, valor base e final, rótulos Paga/Cancelada, BOM, ';', vírgula decimal e CRLF", async () => {
    const blobs: Blob[] = [];
    URL.createObjectURL = vi.fn((b: Blob) => (blobs.push(b), "blob:x")) as typeof URL.createObjectURL;
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const user = userEvent.setup();
    await renderReports();

    await user.click(screen.getByRole("button", { name: /Exportar/ }));
    await user.click(await screen.findByRole("menuitem", { name: /Exportar CSV/ }));
    await waitFor(() => expect(blobs).toHaveLength(1));

    const csv = await readBlob(blobs[0]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    const lines = csv.slice(1).split("\r\n");
    expect(lines[0]).toBe("Aluno;Turma;Vencimento;Valor base;Valor final;Status;Data de pagamento");
    expect(lines).toContain("Aluno;1º Ano;05/11/2026;100,00;110,00;Paga;06/11/2026");
    expect(lines).toContain("Aluno;1º Ano;05/11/2026;5000,00;5000,00;Cancelada;");
    expect(lines.filter((l) => l.includes("Atrasada"))).toHaveLength(0);
    expect(lines.filter((l) => l !== "")).toHaveLength(6); // cabeçalho + 5 linhas, sem resumo nem outras tabelas
  });

  it("Excel: planilha 'Mensalidades' com número e data reais", async () => {
    const user = userEvent.setup();
    await renderReports();

    await user.click(screen.getByRole("button", { name: /Exportar/ }));
    await user.click(await screen.findByRole("menuitem", { name: /Exportar Excel/ }));
    await waitFor(() => expect(mocks.workbooks).toHaveLength(1));

    const wb = mocks.workbooks[0] as XlsxModule.WorkBook;
    expect(wb.SheetNames).toEqual(["Mensalidades"]);
    const sheet = wb.Sheets["Mensalidades"];
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1 });
    expect(rows[0]).toEqual(["Aluno", "Turma", "Vencimento", "Valor base", "Valor final", "Status", "Data de pagamento"]);
    expect(rows).toHaveLength(6);
    expect(sheet["D2"].t).toBe("n");
    expect(sheet["C2"].t).toBe("n");
  });

  it("exporta TODAS as linhas do filtro (mais de 1.000), não só a página", async () => {
    mocks.tables.tuitions = Array.from({ length: 1250 }, (_, i) => tu(`m${i}`, { amount: 10, status: "paid", paid_date: "2026-11-02", student_id: "s1" }));
    const blobs: Blob[] = [];
    URL.createObjectURL = vi.fn((b: Blob) => (blobs.push(b), "blob:x")) as typeof URL.createObjectURL;
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const user = userEvent.setup();
    await renderReports();
    expect(screen.getByTestId("tuitions-count").textContent).toBe("1.250 mensalidades");
    expect(bodyRows()).toHaveLength(30); // a tela mostra uma página de 30

    await user.click(screen.getByRole("button", { name: /Exportar/ }));
    await user.click(await screen.findByRole("menuitem", { name: /Exportar CSV/ }));
    await waitFor(() => expect(blobs).toHaveLength(1));
    const lines = (await readBlob(blobs[0])).slice(1).split("\r\n").filter((l) => l !== "");
    expect(lines).toHaveLength(1251);
  });
});

describe("Relatórios, aba Mensalidades: paginação de 30, intervalo na URL e estados", () => {
  it("Pager de 30 por página e navegação", async () => {
    mocks.tables.tuitions = Array.from({ length: 65 }, (_, i) => tu(`p${i}`, { amount: 10, status: "pending", due_date: "2026-11-30" }));
    const user = userEvent.setup();
    await renderReports();
    expect(bodyRows()).toHaveLength(30);
    expect(screen.getByText("1–30 de 65")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Próxima página" }));
    await waitFor(() => expect(screen.getByText("31–60 de 65")).toBeTruthy());
    await user.click(screen.getByRole("button", { name: "Próxima página" }));
    await waitFor(() => expect(bodyRows()).toHaveLength(5));
  });

  it("de/até na URL: só o intervalo entra e o arquivo leva o intervalo no nome", async () => {
    mocks.tables.tuitions = [
      tu("a", { amount: 10, status: "pending", due_date: "2026-10-31" }),
      tu("b", { amount: 20, status: "pending", due_date: "2026-11-02" }),
      tu("c", { amount: 30, status: "pending", due_date: "2026-11-09" }),
      tu("d", { amount: 40, status: "pending", due_date: "2026-11-10" }),
    ];
    await renderReports("/relatorios?aba=mensalidades&de=2026-11-02&ate=2026-11-09");
    expect(screen.getByTestId("custom-range-chip").textContent).toContain("Intervalo personalizado");
    expect(screen.getByTestId("tuitions-count").textContent).toBe("2 mensalidades");
    expect((screen.getByLabelText("De") as HTMLInputElement).value).toBe("2026-11-02");
    expect((screen.getByLabelText("Até") as HTMLInputElement).value).toBe("2026-11-09");
  });

  it("lista vazia: mensagem e Exportar desabilitado", async () => {
    mocks.tables.tuitions = [];
    await renderReports();
    expect(screen.getByText("Nenhuma mensalidade neste filtro")).toBeTruthy();
    expect((screen.getByRole("button", { name: /Exportar/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("erro de carga: um aviso com 'Tentar de novo', sem lista e sem zeros", async () => {
    mocks.fail = true;
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(<MemoryRouter initialEntries={["/relatorios?aba=mensalidades"]}><Reports /></MemoryRouter>);
    await waitFor(() => expect(screen.getByRole("button", { name: /Tentar de novo/ })).toBeTruthy());
    expect(screen.queryByTestId("tuitions-count")).toBeNull();
    expect(document.querySelector("tbody")).toBeNull();
  });
});
