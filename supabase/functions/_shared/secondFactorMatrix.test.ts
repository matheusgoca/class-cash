import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from "vitest";
import { callEdgeFunction } from "../../../src/lib/edgeFunctionCall";

// Matriz de segundo fator das funções administrativas: roda o index.ts de verdade, com `serve` e o cliente admin
// simulados, e entrega a resposta ao mesmo callEdgeFunction que as telas usam.

const h = vi.hoisted(() => ({ handlers: [] as ((req: Request) => Promise<Response>)[], client: null as unknown }));
vi.mock("https://deno.land/std@0.168.0/http/server.ts", () => ({
  serve: (fn: (req: Request) => Promise<Response>) => h.handlers.push(fn),
}));
vi.mock("https://esm.sh/@supabase/supabase-js@2", () => ({ createClient: () => h.client }));

type Row = Record<string, unknown>;
const ON = "escola-com-2fa";
const OFF = "escola-sem-2fa";
const effects: string[] = [];

const tables = (): Record<string, Row[]> => ({
  profiles: [
    { user_id: "master", school_id: null, is_master_admin: true, full_name: "Suporte" },
    { user_id: "adminOn", school_id: ON, is_master_admin: false, full_name: "Admin 1" },
    { user_id: "adminOff", school_id: OFF, is_master_admin: false, full_name: "Admin 2" },
    { user_id: "membroOn", school_id: ON, is_master_admin: false, full_name: "Membro 1" },
    { user_id: "membroOff", school_id: OFF, is_master_admin: false, full_name: "Membro 2" },
  ],
  schools: [
    { id: ON, owner_user_id: "donoOn", require_2fa: true, name: "Escola 1" },
    { id: OFF, owner_user_id: "donoOff", require_2fa: false, name: "Escola 2" },
  ],
  user_roles: [
    { user_id: "adminOn", role: "admin" },
    { user_id: "adminOff", role: "admin" },
    { user_id: "membroOn", role: "financial" },
    { user_id: "membroOff", role: "financial" },
  ],
  invitations: [],
  mfa_grace: [],
  audit_logs: [],
});

function fakeClient() {
  const db = tables();
  const from = (table: string) => {
    const filters: ((r: Row) => boolean)[] = [];
    let write: string | null = null;
    const rows = () => (db[table] ?? []).filter((r) => filters.every((f) => f(r)));
    const result = (one: boolean) => {
      if (write) effects.push(`${write}:${table}`);
      const found = rows();
      return Promise.resolve({ data: write ? null : one ? (found[0] ?? null) : found, error: null, count: found.length });
    };
    const q: Record<string, unknown> = {
      select: () => q,
      eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), q),
      neq: (c: string, v: unknown) => (filters.push((r) => r[c] !== v), q),
      in: (c: string, v: unknown[]) => (filters.push((r) => v.includes(r[c])), q),
      ilike: () => q,
      limit: () => q,
      insert: () => ((write = "insert"), q),
      update: () => ((write = "update"), q),
      delete: () => ((write = "delete"), q),
      single: () => result(true),
      maybeSingle: () => result(true),
      then: (ok: (v: unknown) => unknown, fail?: (e: unknown) => unknown) => result(false).then(ok, fail),
    };
    return q;
  };
  const ok = (data: unknown = {}) => Promise.resolve({ data, error: null });
  return {
    from,
    auth: {
      getUser: (token: string) => ok({ user: { id: JSON.parse(atob(token.split(".")[1])).sub } }),
      resetPasswordForEmail: () => (effects.push("email"), ok()),
      admin: {
        listUsers: () => ok({ users: [] }),
        getUserById: (id: string) => ok({ user: { id, email: `${id}@exemplo.invalid` } }),
        deleteUser: () => (effects.push("deleteUser"), ok()),
        updateUserById: () => ok(),
        inviteUserByEmail: () => (effects.push("email"), ok({ user: { id: "novo" } })),
        mfa: {
          listFactors: () => ok({ factors: [{ id: "f1" }] }),
          deleteFactor: () => (effects.push("deleteFactor"), ok()),
        },
      },
    },
  };
}

const token = (sub: string, aal: string) => `x.${btoa(JSON.stringify({ sub, aal }))}.y`;
const handlers: Record<string, (req: Request) => Promise<Response>> = {};

beforeAll(async () => {
  vi.stubGlobal("Deno", { env: { get: () => "valor" } });
  for (const [name, load] of [
    ["reset-user-mfa", () => import("../reset-user-mfa/index.ts")],
    ["remove-user", () => import("../remove-user/index.ts")],
    ["invite-user", () => import("../invite-user/index.ts")],
    ["invite-school-owner", () => import("../invite-school-owner/index.ts")],
  ] as const) {
    await load();
    handlers[name] = h.handlers[h.handlers.length - 1];
  }
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => {
  h.client = fakeClient();
  effects.length = 0;
});

const call = (name: string, who: string, aal: string, payload: object) =>
  callEdgeFunction(name, payload, token(who, aal), {
    baseUrl: "https://funcoes.invalid",
    apiKey: "chave",
    fetchImpl: ((url: string, init: RequestInit) => handlers[name](new Request(url, init))) as unknown as typeof fetch,
  });

const ASK = "Confirme seu segundo fator para continuar";
const PAYLOADS: Record<string, (school: string) => object> = {
  "reset-user-mfa": (s) => ({ user_id: s === ON ? "membroOn" : "membroOff" }),
  "remove-user": (s) => ({ user_id: s === ON ? "membroOn" : "membroOff", school_id: s }),
  "invite-user": (s) => ({ email: "pessoa@exemplo.invalid", role: "financial", school_id: s }),
};

// quem, escola do alvo, aal, status esperado
const MATRIX: [string, string, string, number][] = [
  ["master", ON, "aal1", 403],
  ["master", ON, "aal2", 200],
  ["master", OFF, "aal1", 403],
  ["master", OFF, "aal2", 200],
  ["adminOn", ON, "aal1", 403],
  ["adminOn", ON, "aal2", 200],
  ["adminOff", OFF, "aal1", 200],
  ["adminOff", OFF, "aal2", 200],
];

describe.each(Object.keys(PAYLOADS))("%s: segundo fator", (name) => {
  it.each(MATRIX)("%s em %s com %s → %i", async (who, school, aal, status) => {
    const res = await call(name, who, aal, PAYLOADS[name](school));
    expect(res.status).toBe(status);
    if (status === 200) {
      expect(effects.length).toBeGreaterThan(0);
    } else {
      expect(effects).toEqual([]); // recusado não envia, não apaga e não grava nada
      expect(res.message).toContain(ASK); // o texto que o toast mostra
    }
  });
});

describe("invite-school-owner: segundo fator", () => {
  const payload = { email: "dono@exemplo.invalid", school_name: "Escola nova", segments: ["infantil"] };

  it("master sem o segundo fator não convida", async () => {
    const res = await call("invite-school-owner", "master", "aal1", payload);
    expect(res.status).toBe(403);
    expect(res.message).toContain(ASK);
    expect(effects).toEqual([]);
  });

  it("master com o segundo fator convida", async () => {
    expect((await call("invite-school-owner", "master", "aal2", payload)).status).toBe(200);
    expect(effects).toContain("email");
  });

  it.each(["adminOn", "adminOff"])("%s continua sem poder, com qualquer fator", async (who) => {
    expect((await call("invite-school-owner", who, "aal2", payload)).status).toBe(403);
    expect(effects).toEqual([]);
  });
});

describe("master e o próprio 2FA", () => {
  it.each(["aal1", "aal2"])("não é redefinido pela função (%s)", async (aal) => {
    h.client = fakeClient();
    const res = await call("reset-user-mfa", "master", aal, { user_id: "master" });
    expect(res.status).toBe(403);
    expect(res.message).toContain("painel do Supabase");
    expect(effects).toEqual([]);
  });
});

describe("tela de redefinir 2FA", () => {
  it("lê o campo error: ele precisa trazer o texto, não um código", async () => {
    const res = await call("reset-user-mfa", "master", "aal1", PAYLOADS["reset-user-mfa"](OFF));
    expect(res.data.error).toContain(ASK);
  });
});
