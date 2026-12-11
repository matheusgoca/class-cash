// @vitest-environment jsdom
// Master sem segundo fator não tem carência: o contexto o leva direto à ativação e nunca pede ao banco para iniciar uma.
// Quem não é master (admin de escola que exige 2FA) continua com a carência de sempre.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";

const h = vi.hoisted(() => ({
  startGrace: vi.fn(),
  master: { isMasterAdmin: true },
  school: { school: { require_2fa: false, owner_user_id: "dono" }, loading: false },
}));

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" }, loading: false }) }));
vi.mock("@/contexts/SchoolContext", () => ({ useSchool: () => h.school }));
vi.mock("@/contexts/MasterAdminContext", () => ({ useMasterAdmin: () => h.master }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      mfa: {
        getAuthenticatorAssuranceLevel: () => Promise.resolve({ data: { currentLevel: "aal1" }, error: null }),
        listFactors: () => Promise.resolve({ data: { totp: [] }, error: null }),
      },
    },
    rpc: (name: string) => h.startGrace(name),
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { role: "admin" }, error: null }) }) }) }),
  },
}));

import { MfaGateProvider, useMfaGate } from "./MfaGateContext";

const Estado = () => {
  const { state } = useMfaGate();
  return <output data-testid="estado">{state}</output>;
};
const monta = () =>
  render(
    <MfaGateProvider>
      <Estado />
    </MfaGateProvider>,
  );

beforeEach(() => {
  h.startGrace.mockReset();
  h.startGrace.mockResolvedValue({ data: "2999-01-01T00:00:00Z", error: null });
});
afterEach(() => cleanup());

describe("MfaGateProvider: carência", () => {
  it("master sem fator vai direto à ativação e não inicia carência", async () => {
    h.master.isMasterAdmin = true;
    h.school.school.require_2fa = false;
    monta();
    await waitFor(() => expect(screen.getByTestId("estado").textContent).toBe("enroll_blocked"));
    expect(h.startGrace).not.toHaveBeenCalled();
  });

  it("admin de escola que exige 2FA, sem fator, inicia a carência e entra em carência", async () => {
    h.master.isMasterAdmin = false;
    h.school.school.require_2fa = true;
    monta();
    await waitFor(() => expect(screen.getByTestId("estado").textContent).toBe("enroll_grace"));
    expect(h.startGrace).toHaveBeenCalledWith("start_mfa_grace");
  });
});
