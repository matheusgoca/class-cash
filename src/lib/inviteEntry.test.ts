import { describe, it, expect, vi } from "vitest";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));

import { claimInvite, needsPassword, passwordPayload } from "./inviteEntry";

describe("senha pendente", () => {
  it("só com a marca explícita; contas antigas não são interrompidas", () => {
    expect(needsPassword({ user_metadata: { password_pending: true } })).toBe(true);
    expect(needsPassword({ user_metadata: { password_pending: false } })).toBe(false);
    expect(needsPassword({ user_metadata: {} })).toBe(false);
    expect(needsPassword(null)).toBe(false);
  });
  it("definir a senha limpa a marca na mesma chamada", () => {
    expect(passwordPayload("segredo1")).toEqual({ password: "segredo1", data: { password_pending: false } });
  });
});

describe("claimInvite", () => {
  it("devolve o status da RPC", async () => {
    rpc.mockResolvedValue({ data: { status: "linked" }, error: null });
    expect(await claimInvite()).toBe("linked");
    expect(rpc).toHaveBeenCalledWith("claim_my_invite");
  });
  it("erro ou resposta desconhecida é falha, nunca 'sem convite'", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "x" } });
    await expect(claimInvite()).rejects.toBeTruthy();
    rpc.mockResolvedValue({ data: { status: "outro" }, error: null });
    await expect(claimInvite()).rejects.toBeTruthy();
  });
});
