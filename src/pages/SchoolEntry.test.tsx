// @vitest-environment jsdom
// Entrada de quem está logado e sem escola: cada resposta do aceite tem a sua tela. Dados fictícios.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  signOut: vi.fn(),
  goTo: vi.fn(),
  school: { schoolStatus: "not_found" as string, refetch: vi.fn() },
  master: { isMasterAdmin: false },
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mocks.rpc } }));
vi.mock("@/lib/navigation", () => ({ goTo: mocks.goTo }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" }, signOut: mocks.signOut }) }));
vi.mock("@/contexts/SchoolContext", () => ({ useSchool: () => mocks.school }));
vi.mock("@/contexts/MasterAdminContext", () => ({ useMasterAdmin: () => mocks.master }));
vi.mock("./Onboarding", () => ({ default: () => <p>formulário de escola</p> }));

import SchoolEntry from "./SchoolEntry";

const answer = (status: string) => mocks.rpc.mockResolvedValue({ data: { status }, error: null });
const open = () =>
  render(
    <MemoryRouter initialEntries={["/onboarding"]}>
      <Routes>
        <Route path="/onboarding" element={<SchoolEntry />} />
        <Route path="/" element={<p>início</p>} />
        <Route path="/master" element={<p>painel master</p>} />
      </Routes>
    </MemoryRouter>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  mocks.school.schoolStatus = "not_found";
  mocks.master.isMasterAdmin = false;
});
afterEach(cleanup);

describe("SchoolEntry", () => {
  it("equipe vinculada: recarrega para o início", async () => {
    answer("linked");
    open();
    await waitFor(() => expect(mocks.goTo).toHaveBeenCalledWith("/"));
    expect(screen.queryByText("formulário de escola")).toBeNull();
  });

  it("dono convidado: mostra a criação de escola", async () => {
    answer("owner");
    open();
    expect(await screen.findByText("formulário de escola")).toBeTruthy();
  });

  it.each(["none", "conflict"])("%s: manda falar com o administrador e oferece Sair", async (status) => {
    answer(status);
    open();
    expect(await screen.findByText(/Fale com o administrador/)).toBeTruthy();
    expect(screen.queryByText("formulário de escola")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Sair" }));
    expect(mocks.signOut).toHaveBeenCalled();
  });

  it("erro no aceite: aparece na tela e 'Tentar de novo' repete", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: "falhou" } });
    open();
    const retry = await screen.findByRole("button", { name: "Tentar de novo" });
    expect(screen.queryByText(/Fale com o administrador/)).toBeNull();
    answer("owner");
    fireEvent.click(retry);
    expect(await screen.findByText("formulário de escola")).toBeTruthy();
    expect(mocks.rpc).toHaveBeenCalledTimes(2);
  });

  it("'member' sem a escola aparecer: recarrega uma vez e depois mostra erro (sem laço)", async () => {
    answer("member");
    open();
    await waitFor(() => expect(mocks.goTo).toHaveBeenCalledTimes(1));
    cleanup();
    open();
    expect(await screen.findByRole("button", { name: "Tentar de novo" })).toBeTruthy();
    expect(mocks.goTo).toHaveBeenCalledTimes(1);
  });

  it("falha ao buscar a escola não vira aceite", async () => {
    mocks.school.schoolStatus = "error";
    open();
    expect(await screen.findByRole("button", { name: "Tentar de novo" })).toBeTruthy();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("quem já tem escola vai para o início e o master para o painel, sem chamar o aceite", async () => {
    mocks.school.schoolStatus = "found";
    open();
    expect(await screen.findByText("início")).toBeTruthy();
    cleanup();
    mocks.school.schoolStatus = "not_found";
    mocks.master.isMasterAdmin = true;
    open();
    expect(await screen.findByText("painel master")).toBeTruthy();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
