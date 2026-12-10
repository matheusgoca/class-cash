// @vitest-environment jsdom
// Reenviar nunca apaga o convite pela tela: quem renova é a função, depois de o envio dar certo. Dados fictícios.
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";

const mocks = vi.hoisted(() => ({ toast: vi.fn(), deleted: vi.fn() }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: mocks.toast }) }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("@/contexts/SchoolContext", () => ({ useSchool: () => ({ schoolId: "s1", school: { name: "Escola Teste" } }) }));
vi.mock("@/components/settings/MfaRecoveryButton", () => ({ MfaRecoveryButton: () => null }));
vi.mock("@/integrations/supabase/client", () => {
  const invite = { id: "i1", email: "convidada@exemplo.com", role: "financial", status: "pending", created_at: "2026-01-01T12:00:00Z" };
  const chain = (table: string): unknown =>
    new Proxy(function () {}, {
      get: (_t, p) => {
        if (p === "then") return (res: (v: unknown) => void) => res({ data: table === "invitations" ? [invite] : [], error: null });
        if (p === "delete") return () => { mocks.deleted(); return chain(table); };
        return () => chain(table);
      },
    });
  return {
    supabase: {
      from: (table: string) => chain(table),
      auth: { getSession: async () => ({ data: { session: { access_token: "tok" } } }) },
    },
  };
});

import Team from "./Team";

beforeEach(() => vi.clearAllMocks());
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("Team: reenviar convite", () => {
  it("falha no envio: mostra o motivo, não apaga nada e o convite continua na lista", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: "rate_limit", message: "Muitos e-mails em pouco tempo." }), { status: 429 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<Team />);
    fireEvent.click(await screen.findByRole("button", { name: /Reenviar/ }));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalled());
    expect(mocks.toast.mock.calls[0][0]).toMatchObject({ title: "Erro ao reenviar", description: "Muitos e-mails em pouco tempo." });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ resend: true, email: "convidada@exemplo.com", school_id: "s1" });
    expect(mocks.deleted).not.toHaveBeenCalled();
    expect(screen.getByText("convidada@exemplo.com")).toBeTruthy();
  });

  it("o painel master também não apaga o convite antes de reenviar", () => {
    const src = readFileSync(resolve(__dirname, "MasterAdmin.tsx"), "utf-8");
    expect(src).not.toMatch(/invitations['"]\)\s*\.delete\(/);
    expect(src).toMatch(/resend:\s*true/);
  });
});
