// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

// A escola nasce só no servidor: a tela chama a RPC e não grava nada direto. Dados fictícios.
const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
  updateUser: vi.fn(),
  toast: vi.fn(),
  refetch: vi.fn(),
  user: { id: "u1", email: "dono@example.invalid", user_metadata: {} as Record<string, unknown> },
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: mocks.rpc, from: mocks.from, auth: { updateUser: mocks.updateUser } },
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: mocks.user }) }));
vi.mock("@/contexts/SchoolContext", () => ({ useSchool: () => ({ refetch: mocks.refetch, schoolStatus: "not_found" }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: mocks.toast }) }));

import Onboarding from "./Onboarding";

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
});
beforeEach(() => {
  vi.clearAllMocks();
  mocks.user.user_metadata = {};
  mocks.rpc.mockResolvedValue({ data: "escola-1", error: null });
});
afterEach(cleanup);

const open = () => render(<MemoryRouter><Onboarding /></MemoryRouter>);

async function submitForm() {
  const user = userEvent.setup();
  open();
  await user.type(screen.getByPlaceholderText("Ex: Colégio São Paulo"), "Escola Fictícia");
  await user.click(screen.getByRole("button", { name: /Infantil/ }));
  await user.click(screen.getByRole("button", { name: "Entrar no painel" }));
}

describe("Onboarding: criação de escola pela RPC", () => {
  it("envia só nome e segmentos (sem plano nem dono) e não grava nada direto", async () => {
    await submitForm();
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledTimes(1));
    const [name, args] = mocks.rpc.mock.calls[0];
    expect(name).toBe("create_school_from_invite");
    expect(Object.keys(args).sort()).toEqual(["p_name", "p_segments"]);
    expect(args.p_name).toBe("Escola Fictícia");
    expect(args.p_segments).toHaveLength(1);
    expect(mocks.from).not.toHaveBeenCalled();
    await waitFor(() => expect(mocks.refetch).toHaveBeenCalled());
  });

  it("sem convite de dono: mensagem em português e a tela não segue como se tivesse criado", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "SCHOOL_NO_OWNER_INVITE" } });
    await submitForm();
    await waitFor(() => expect(mocks.toast).toHaveBeenCalled());
    expect(mocks.toast.mock.calls[0][0].description).toContain("Não há um convite de dono de escola pendente");
    expect(mocks.refetch).not.toHaveBeenCalled();
  });

  it("criação automática do convite de dono também usa a RPC, ignorando o plano do metadado", async () => {
    mocks.user.user_metadata = { pending_school_name: "Escola do Convite", pending_school_segments: ["fundamental"], pending_school_plan: "enterprise" };
    open();
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledTimes(1));
    expect(mocks.rpc.mock.calls[0][1]).toEqual({ p_name: "Escola do Convite", p_segments: ["fundamental_1", "fundamental_2"] });
    await waitFor(() => expect(mocks.updateUser).toHaveBeenCalled());
    expect(mocks.from).not.toHaveBeenCalled();
  });
});
