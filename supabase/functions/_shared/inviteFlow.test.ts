import { describe, it, expect, vi } from "vitest";
import { decideSend, normalizeEmail, sendThenRecord, sendErrorReply, type PendingInvite } from "./inviteFlow";

// Dados fictícios.
const staff: PendingInvite = { id: "i1", email: "p@example.invalid", role: "financial", school_id: "A" };
const owner: PendingInvite = { id: "i2", email: "p@example.invalid", role: "owner", school_id: null };
const A = { kind: "staff", schoolId: "A" } as const;
const OWNER = { kind: "owner" } as const;
const conta = (over: Partial<{ confirmed: boolean; linked: boolean }> = {}) => ({ id: "u1", confirmed: false, linked: false, ...over });

describe("normalizeEmail", () => {
  it("tira espaços e maiúsculas", () => {
    expect(normalizeEmail("  Pessoa@Example.INVALID ")).toBe("pessoa@example.invalid");
  });
});

describe("decideSend", () => {
  it("conta inexistente: convite", () => {
    expect(decideSend({ account: null, pending: [], scope: A, resend: false })).toEqual({ action: "invite" });
  });
  it("reenvio para quem nunca abriu o link: convite", () => {
    expect(decideSend({ account: conta(), pending: [staff], scope: A, resend: true })).toEqual({ action: "invite" });
    expect(decideSend({ account: conta(), pending: [owner], scope: OWNER, resend: true })).toEqual({ action: "invite" });
  });
  it("reenvio para quem abriu o link e não concluiu: redefinição de senha", () => {
    expect(decideSend({ account: conta({ confirmed: true }), pending: [staff], scope: A, resend: true })).toEqual({ action: "recovery" });
  });
  it("conta que já está numa escola: recusa, mesmo no reenvio", () => {
    expect(decideSend({ account: conta({ confirmed: true, linked: true }), pending: [staff], scope: A, resend: true }))
      .toMatchObject({ action: "refuse", code: "already_member" });
  });
  it("conta com senha, sem escola e sem convite pendente: recusa sem citar opção que não existe", () => {
    const r = decideSend({ account: conta({ confirmed: true }), pending: [], scope: A, resend: false });
    expect(r).toMatchObject({ action: "refuse", code: "user_exists" });
    expect((r as { message: string }).message).not.toMatch(/membro existente/i);
  });
  it("convidar de novo com convite pendente: manda usar Reenviar", () => {
    const r = decideSend({ account: conta(), pending: [staff], scope: A, resend: false });
    expect(r).toMatchObject({ action: "refuse", code: "invite_pending" });
    expect((r as { message: string }).message).toMatch(/Reenviar/);
  });
  it("convite pendente em outro cadastro: não cria um segundo", () => {
    expect(decideSend({ account: conta(), pending: [owner], scope: A, resend: false }))
      .toMatchObject({ action: "refuse", code: "invite_elsewhere" });
  });
  it("reenvio de convite que não existe mais: recusa", () => {
    expect(decideSend({ account: conta(), pending: [], scope: A, resend: true }))
      .toMatchObject({ action: "refuse", code: "invite_not_found" });
  });
});

describe("sendThenRecord", () => {
  it("envio com falha: nada é gravado nem marcado", async () => {
    const record = vi.fn(), mark = vi.fn();
    const r = await sendThenRecord({ send: async () => ({ ok: false, status: 504, body: { error: "x" } }), record, mark });
    expect(r).toEqual({ ok: false, status: 504, body: { error: "x" } });
    expect(record).not.toHaveBeenCalled();
    expect(mark).not.toHaveBeenCalled();
  });
  it("envio com sucesso: grava depois de enviar e marca a senha pendente", async () => {
    const ordem: string[] = [];
    const r = await sendThenRecord({
      send: async () => { ordem.push("send"); return { ok: true, userId: "u1" }; },
      record: async () => { ordem.push("record"); },
      mark: async (id) => { ordem.push("mark:" + id); },
    });
    expect(r.ok).toBe(true);
    expect(ordem).toEqual(["send", "record", "mark:u1"]);
  });
  it("falha ao marcar não desfaz o convite", async () => {
    const r = await sendThenRecord({
      send: async () => ({ ok: true, userId: "u1" }),
      record: async () => {},
      mark: async () => { throw new Error("falhou"); },
    });
    expect(r.ok).toBe(true);
  });
});

describe("sendErrorReply", () => {
  it("limite de e-mails vira mensagem em português", () => {
    expect(sendErrorReply({ status: 429, message: "rate limit" })).toMatchObject({ status: 429, body: { error: "rate_limit" } });
  });
  it("outros erros mantêm o status", () => {
    expect(sendErrorReply({ status: 422, message: "x" }).status).toBe(422);
  });
});
