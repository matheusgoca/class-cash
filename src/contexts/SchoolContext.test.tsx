// @vitest-environment jsdom
// Logo depois de entrar, o "sem escola" do estado deslogado não pode valer para a conta nova. Dados fictícios.
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, waitFor } from "@testing-library/react";

const mocks = vi.hoisted(() => ({ auth: { user: null as unknown, loading: false } }));
vi.mock("./AuthContext", () => ({ useAuth: () => mocks.auth }));
vi.mock("./MasterAdminContext", () => ({ useMasterAdmin: () => ({ isMasterAdmin: false, viewingSchoolId: null }) }));
vi.mock("@/integrations/supabase/client", () => {
  const q = {
    select: () => q,
    eq: () => q,
    // consulta que não responde durante o teste
    maybeSingle: () => new Promise(() => {}),
  };
  return { supabase: { from: () => q } };
});

import { SchoolProvider, useSchool } from "./SchoolContext";

afterEach(cleanup);

describe("SchoolProvider", () => {
  it("ao entrar, o status vai direto de sem escola (deslogado) para carregando", async () => {
    const seen: string[] = [];
    const Probe = () => {
      const { schoolStatus } = useSchool();
      seen.push(`${mocks.auth.user ? "logado" : "fora"}:${schoolStatus}`);
      return null;
    };
    const tree = () => <SchoolProvider><Probe /></SchoolProvider>;
    const view = render(tree());
    await waitFor(() => expect(seen).toContain("fora:not_found"));
    mocks.auth.user = { id: "u1" };
    view.rerender(tree());
    expect(seen).not.toContain("logado:not_found");
    expect(seen).toContain("logado:loading");
  });
});
