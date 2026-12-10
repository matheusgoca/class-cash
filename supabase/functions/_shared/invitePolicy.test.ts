import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { acceptedAtSignIn } from "./invitePolicy";

describe("aceite do convite na tela de senha", () => {
  it("convite de equipe é aceito ali; convite de dono fica pendente até a escola ser criada", () => {
    expect(acceptedAtSignIn("admin")).toBe(true);
    expect(acceptedAtSignIn("financial")).toBe(true);
    expect(acceptedAtSignIn("owner")).toBe(false);
  });

  it("accept-invite usa a regra antes de gravar perfil, papel ou aceite", () => {
    const source = readFileSync(path.resolve(process.cwd(), "supabase/functions/accept-invite/index.ts"), "utf-8");
    const guard = source.indexOf("!acceptedAtSignIn(invite.role)");
    expect(guard).toBeGreaterThan(0);
    for (const write of ['.from("profiles")', '.from("user_roles")', '.update({ status: "accepted" })']) {
      expect(source.indexOf(write)).toBeGreaterThan(guard);
    }
  });
});
