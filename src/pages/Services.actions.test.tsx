// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

// Ações da PR 7b (editar, cancelar, estornar, cancelar assinatura) com escola fictícia. Relógio fixo: 07/12/2026.
// O rpc falso aplica a mudança nas tabelas sintéticas, como a RPC faria, para conferir a tela depois.
const mocks = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  calls: [] as { fn: string; args: Record<string, unknown> }[],
  zero: false,
  rpcError: null as null | { message: string },
}));
// Fluxos com menu + diálogo levam ~3-4 s; com a máquina carregada passavam dos 5 s padrão (mesmo ajuste de Renewal.test).
vi.setConfig({ testTimeout: 15_000 });
vi.mock("@/contexts/SchoolContext", () => ({ useSchool: () => ({ schoolId: "school-1" }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/components/services/AddServiceChargeDialog", () => ({ AddServiceChargeDialog: () => null }));
vi.mock("@/integrations/supabase/client", async () => {
  const { createFakePostgrest } = await vi.importActual<typeof import("@/lib/fakePostgrest")>("@/lib/fakePostgrest");
  const charges = () => mocks.tables.service_charges as Record<string, unknown>[];
  const rpc = async (fn: string, args: Record<string, unknown>) => {
    mocks.calls.push({ fn, args });
    if (mocks.rpcError) return { data: null, error: mocks.rpcError };
    const n = mocks.zero ? 0 : 1;
    const c = charges().find((x) => x.id === args.p_charge_id);
    if (fn === "update_service_charge" && c && n) Object.assign(c, { amount: args.p_amount, due_date: args.p_due_date, description: args.p_description ?? c.description });
    if (fn === "cancel_service_charge" && c && n) c.status = "cancelled";
    if (fn === "reverse_service_charge_payment" && c && n) Object.assign(c, { status: "pending", paid_date: null, payment_method: null });
    if (fn === "cancel_student_service") {
      const target = charges().filter((x) => x.student_service_id === args.p_student_service_id && x.status !== "paid" && (x.due_date as string) >= "2026-12-07");
      const total = target.reduce((s, x) => s + Number(x.amount), 0);
      if (args.p_dry_run) return { data: { dry_run: true, charges: target.length, total }, error: null };
      if (n) {
        target.forEach((x) => (x.status = "cancelled"));
        (mocks.tables.student_services as Record<string, unknown>[]).forEach((s) => s.id === args.p_student_service_id && (s.active = false));
      }
      return { data: { dry_run: false, subscription: n, charges: target.length, total }, error: null };
    }
    const key = { update_service_charge: "updated", cancel_service_charge: "cancelled", reverse_service_charge_payment: "reversed" }[fn]!;
    return { data: { [key]: n }, error: null };
  };
  return { supabase: { from: (t: string) => createFakePostgrest(mocks.tables).client.from(t), rpc } };
});

import Services from "./Services";

const S = "school-1";
const ch = (id: string, o: Record<string, unknown>) => ({
  id, school_id: S, description: "Serviço", amount: 100, status: "pending", due_date: "2026-12-20", paid_date: null, payment_method: null,
  student_id: id, service_id: "uni", student_service_id: null, students: { full_name: `Aluno ${id}` }, school_services: { name: "Uniforme" }, ...o,
});
const norm = (t: string | null | undefined) => (t ?? "").replace(/\s/g, " ");
const card = (label: string) => norm(screen.getAllByText(label).map((el) => el.closest("button")).find((b) => b && /R\$|—/.test(b.textContent ?? ""))?.textContent);
const openMenu = async (user: ReturnType<typeof userEvent.setup>, name: string) => {
  await user.click(screen.getByRole("button", { name: `Mais ações: Uniforme de ${name}` }));
  return (await screen.findAllByRole("menuitem")).map((m) => m.textContent);
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-07T15:00:00Z"));
  mocks.calls = [];
  mocks.zero = false;
  mocks.rpcError = null;
  mocks.tables = {
    service_charges: [
      ch("A", {}), // a vencer, avulsa
      ch("B", { due_date: "2026-12-03" }), // atrasada
      ch("C", { status: "paid", due_date: "2026-12-02", paid_date: "2026-12-02", payment_method: "pix", amount: 300 }),
      ch("D", { student_service_id: "sub-1", due_date: "2026-12-15", amount: 80 }), // da assinatura, futura
      ch("E", { student_service_id: "sub-1", due_date: "2026-12-07", amount: 80 }), // da assinatura, vence hoje
      ch("F", { status: "cancelled" }),
    ],
    student_services: [{ id: "sub-1", school_id: S, active: true }],
    school_services: [{ id: "uni", school_id: S, name: "Uniforme", price: 100, active: true, type: "mensal", default_installments: null }],
  };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
const renderPage = () => render(<MemoryRouter initialEntries={["/servicos"]}><Services /></MemoryRouter>);

describe("Serviços: ações da cobrança (PR 7b)", () => {
  it("menu com as ações válidas para cada estado; cancelada sem ações", async () => {
    renderPage();
    await screen.findByText("Aluno A");
    const user = userEvent.setup();
    expect(await openMenu(user, "Aluno A")).toEqual(["Editar", "Cancelar cobrança"]);
    await user.keyboard("{Escape}");
    expect(await openMenu(user, "Aluno D")).toEqual(["Editar", "Cancelar cobrança", "Cancelar assinatura"]);
    await user.keyboard("{Escape}");
    expect(await openMenu(user, "Aluno C")).toEqual(["Estornar"]);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("button", { name: "Mais ações: Uniforme de Aluno F" })).toBeNull();
  });

  it("editar: o menu fecha, o diálogo abre e grava pela RPC; a lista atualiza", async () => {
    renderPage();
    await screen.findByText("Aluno A");
    const user = userEvent.setup();
    await openMenu(user, "Aluno A");
    await user.click(screen.getByRole("menuitem", { name: "Editar" }));
    const dialog = await screen.findByTestId("dialog-edit");
    await waitFor(() => expect(screen.queryAllByRole("menuitem")).toHaveLength(0));
    const amount = within(dialog).getByLabelText("Valor") as HTMLInputElement;
    expect(document.activeElement).toBe(amount);
    await user.clear(amount);
    await user.type(amount, "15000");
    await user.click(within(dialog).getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(screen.queryByTestId("dialog-edit")).toBeNull());
    expect(mocks.calls.at(-1)).toMatchObject({ fn: "update_service_charge", args: { p_charge_id: "A", p_amount: 150 } });
    await waitFor(() => expect(norm(screen.getByText("Aluno A").closest("tr")!.textContent)).toContain("R$ 150,00"));
  });

  it("zero linhas alteradas é erro dentro do diálogo, que continua aberto", async () => {
    mocks.zero = true;
    renderPage();
    await screen.findByText("Aluno A");
    const user = userEvent.setup();
    await openMenu(user, "Aluno A");
    await user.click(screen.getByRole("menuitem", { name: "Cancelar cobrança" }));
    const dialog = await screen.findByTestId("dialog-cancel");
    await user.click(within(dialog).getByRole("button", { name: "Cancelar cobrança" }));
    expect((await within(dialog).findByTestId("dialog-error")).textContent).toMatch(/Nenhuma cobrança foi alterada/);
    expect(screen.getByTestId("dialog-cancel")).toBeTruthy();
  });

  it("erro da RPC em português dentro do diálogo", async () => {
    mocks.rpcError = { message: "SVC_ALREADY_PAID" };
    renderPage();
    await screen.findByText("Aluno A");
    const user = userEvent.setup();
    await openMenu(user, "Aluno A");
    await user.click(screen.getByRole("menuitem", { name: "Cancelar cobrança" }));
    const dialog = await screen.findByTestId("dialog-cancel");
    await user.click(within(dialog).getByRole("button", { name: "Cancelar cobrança" }));
    expect((await within(dialog).findByTestId("dialog-error")).textContent).toBe("Esta cobrança já está paga. Para desfazer o pagamento, use Estornar.");
  });

  it("repetir a operação: a RPC recusa com SVC_NOTHING_CHANGED e o diálogo mostra em português", async () => {
    mocks.rpcError = { message: "SVC_NOTHING_CHANGED" };
    renderPage();
    await screen.findByText("Aluno C");
    const user = userEvent.setup();
    await openMenu(user, "Aluno C");
    await user.click(screen.getByRole("menuitem", { name: "Estornar" }));
    const dialog = await screen.findByTestId("dialog-reverse");
    await user.click(within(dialog).getByRole("button", { name: "Estornar" }));
    expect((await within(dialog).findByTestId("dialog-error")).textContent).toMatch(/^Nada foi alterado/);
  });

  it("cancelar: sai do Em aberto e a identidade Em aberto = A vencer + Vencidas continua fechando", async () => {
    renderPage();
    await screen.findByText("Aluno A");
    expect(card("Em aberto")).toBe("Em abertoR$ 360,004 cobranças · R$ 260,00 a vencer");
    const user = userEvent.setup();
    await openMenu(user, "Aluno A");
    await user.click(screen.getByRole("menuitem", { name: "Cancelar cobrança" }));
    await user.click(within(await screen.findByTestId("dialog-cancel")).getByRole("button", { name: "Cancelar cobrança" }));
    await waitFor(() => expect(card("Em aberto")).toBe("Em abertoR$ 260,003 cobranças · R$ 160,00 a vencer"));
    expect(card("Vencidas")).toContain("R$ 100,00"); // 260 = 160 a vencer + 100 vencida
    expect(within(screen.getByText("Aluno A").closest("tr")!).getByText("Cancelada")).toBeTruthy();
  });

  it("estornar: o valor sai do Recebido do mês e a cobrança volta a ser classificada pelo vencimento", async () => {
    renderPage();
    await screen.findByText("Aluno C");
    expect(card("Recebido no mês")).toContain("R$ 300,00");
    const user = userEvent.setup();
    await openMenu(user, "Aluno C");
    await user.click(screen.getByRole("menuitem", { name: "Estornar" }));
    const dialog = await screen.findByTestId("dialog-reverse");
    expect(dialog.textContent).toContain("O valor sai do Recebido do mês");
    await user.click(within(dialog).getByRole("button", { name: "Estornar" }));
    await waitFor(() => expect(card("Recebido no mês")).toContain("R$ 0,00"));
    expect(within(screen.getByText("Aluno C").closest("tr")!).getByText("Atrasada")).toBeTruthy();
  });

  it("cancelar assinatura: mostra antes a contagem e o total; cancela só as de hoje em diante", async () => {
    renderPage();
    await screen.findByText("Aluno D");
    const user = userEvent.setup();
    await openMenu(user, "Aluno D");
    await user.click(screen.getByRole("menuitem", { name: "Cancelar assinatura" }));
    const dialog = await screen.findByTestId("dialog-cancel-subscription");
    await waitFor(() => expect(norm(within(dialog).getByTestId("subscription-preview").textContent)).toContain("2 cobranças não pagas, de hoje em diante, serão canceladas (total de R$ 160,00)"));
    await user.click(within(dialog).getByRole("button", { name: "Cancelar assinatura" }));
    await waitFor(() => expect(screen.queryByTestId("dialog-cancel-subscription")).toBeNull());
    expect(mocks.calls.filter((c) => c.fn === "cancel_student_service").map((c) => c.args.p_dry_run)).toEqual([true, false]);
    await waitFor(() => expect(within(screen.getByText("Aluno D").closest("tr")!).getByText("Cancelada")).toBeTruthy());
  });
});

describe("Catálogo: excluir serviço em uso", () => {
  it("conta o uso antes e bloqueia com mensagem clara", async () => {
    render(<MemoryRouter initialEntries={["/servicos?aba=catalogo"]}><Services /></MemoryRouter>);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Remover o serviço Uniforme" }));
    await waitFor(() => expect(screen.getByTestId("service-delete-text").textContent).toContain("em uso por 6 cobranças"));
    expect(screen.queryByRole("button", { name: "Remover" })).toBeNull();
  });
});
