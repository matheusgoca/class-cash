import { describe, it, expect } from "vitest";
import { findAccount, pendingInvites, expirePendingInvites } from "./inviteStore";

// Cliente admin falso, só com o que o módulo usa. Dados fictícios.
function fakeAdmin(opts: {
  users?: { id: string; email: string; email_confirmed_at?: string | null }[];
  profile?: { school_id: string | null; is_master_admin?: boolean } | null;
  owned?: { id: string }[];
  invites?: { id: string; email: string; role: string; school_id: string | null }[];
  failUpdate?: boolean;
}) {
  const updates: { values: unknown; ids: string[] }[] = [];
  const pages: number[] = [];
  const admin = {
    auth: {
      admin: {
        listUsers: async ({ page, perPage }: { page: number; perPage: number }) => {
          pages.push(page);
          return { data: { users: (opts.users ?? []).slice((page - 1) * perPage, page * perPage) }, error: null };
        },
      },
    },
    from: (table: string) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const q: any = {
        values: undefined as unknown,
        select: () => q,
        eq: () => q,
        ilike: () => q,
        limit: () => q,
        update: (v: unknown) => { q.values = v; return q; },
        in: async (_c: string, ids: string[]) => {
          updates.push({ values: q.values, ids });
          return { error: opts.failUpdate ? { message: "falhou" } : null };
        },
        maybeSingle: async () => ({ data: opts.profile ?? null, error: null }),
        then: (res: (v: unknown) => void) =>
          res({ data: table === "schools" ? opts.owned ?? [] : opts.invites ?? [], error: null }),
      };
      return q;
    },
  };
  return { admin: admin as never, updates, pages };
}

describe("findAccount", () => {
  it("procura além da primeira página e ignora maiúsculas", async () => {
    const users = Array.from({ length: 1000 }, (_, i) => ({ id: "x" + i, email: `x${i}@example.invalid` }));
    users.push({ id: "alvo", email: "Pessoa@example.invalid" });
    const { admin, pages } = fakeAdmin({ users });
    expect(await findAccount(admin, "pessoa@example.invalid")).toEqual({ id: "alvo", confirmed: false, linked: false });
    expect(pages).toEqual([1, 2]);
  });
  it("sem conta: null", async () => {
    expect(await findAccount(fakeAdmin({ users: [] }).admin, "n@example.invalid")).toBeNull();
  });
  it("com escola no perfil ou como dono: vinculada", async () => {
    const users = [{ id: "u1", email: "p@example.invalid", email_confirmed_at: "2026-01-01" }];
    expect(await findAccount(fakeAdmin({ users, profile: { school_id: "A" } }).admin, "p@example.invalid")).toMatchObject({ linked: true, confirmed: true });
    expect(await findAccount(fakeAdmin({ users, owned: [{ id: "A" }] }).admin, "p@example.invalid")).toMatchObject({ linked: true });
  });
});

describe("convites pendentes por e-mail", () => {
  const invites = [
    { id: "1", email: " P@Example.invalid", role: "admin", school_id: "A" },
    { id: "2", email: "outra@example.invalid", role: "admin", school_id: "A" },
  ];
  it("compara sem maiúsculas nem espaços", async () => {
    const r = await pendingInvites(fakeAdmin({ invites }).admin, "p@example.invalid");
    expect(r.map((i) => i.id)).toEqual(["1"]);
  });
  it("expira só os desse e-mail", async () => {
    const { admin, updates } = fakeAdmin({ invites });
    await expirePendingInvites(admin, "p@example.invalid");
    expect(updates).toEqual([{ values: { status: "expired" }, ids: ["1"] }]);
  });
  it("falha ao expirar é erro (a remoção não pode seguir)", async () => {
    await expect(expirePendingInvites(fakeAdmin({ invites, failUpdate: true }).admin, "p@example.invalid")).rejects.toBeTruthy();
  });
});
