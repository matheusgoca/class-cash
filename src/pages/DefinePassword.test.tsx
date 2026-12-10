// @vitest-environment jsdom
// Quem tem a senha pendente define a própria senha antes de seguir. Dados fictícios.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";

const mocks = vi.hoisted(() => ({
  updateUser: vi.fn(),
  signOut: vi.fn(),
  goTo: vi.fn(),
  auth: { user: { id: "u1", user_metadata: { password_pending: true } } as unknown, loading: false },
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { updateUser: mocks.updateUser }, rpc: vi.fn() } }));
vi.mock("@/lib/navigation", () => ({ goTo: mocks.goTo }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ ...mocks.auth, signOut: mocks.signOut }) }));

import DefinePassword from "./DefinePassword";

const open = () =>
  render(
    <MemoryRouter initialEntries={["/definir-senha"]}>
      <Routes>
        <Route path="/definir-senha" element={<DefinePassword />} />
        <Route path="/auth" element={<p>tela de entrada</p>} />
      </Routes>
    </MemoryRouter>,
  );
const fill = (a: string, b: string) => {
  fireEvent.change(screen.getByLabelText("Nova senha"), { target: { value: a } });
  fireEvent.change(screen.getByLabelText("Confirmar senha"), { target: { value: b } });
  fireEvent.click(screen.getByRole("button", { name: "Salvar senha" }));
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.user = { id: "u1", user_metadata: { password_pending: true } };
  mocks.updateUser.mockResolvedValue({ error: null });
});
afterEach(cleanup);

describe("DefinePassword", () => {
  it("grava a senha, limpa a marca e vai para o início", async () => {
    open();
    fill("segredo1", "segredo1");
    await waitFor(() => expect(mocks.goTo).toHaveBeenCalledWith("/"));
    expect(mocks.updateUser).toHaveBeenCalledWith({ password: "segredo1", data: { password_pending: false } });
  });

  it("senhas diferentes: avisa e não grava", async () => {
    open();
    fill("segredo1", "segredo2");
    expect(await screen.findByText("As senhas não coincidem.")).toBeTruthy();
    expect(mocks.updateUser).not.toHaveBeenCalled();
  });

  it("falha ao gravar: mostra o erro e não segue", async () => {
    mocks.updateUser.mockResolvedValue({ error: { message: "falhou" } });
    open();
    fill("segredo1", "segredo1");
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(mocks.goTo).not.toHaveBeenCalled();
  });

  it("tem Sair, e sem sessão volta para a entrada", () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: "Sair" }));
    expect(mocks.signOut).toHaveBeenCalled();
    cleanup();
    mocks.auth.user = null;
    open();
    expect(screen.getByText("tela de entrada")).toBeTruthy();
  });
});
