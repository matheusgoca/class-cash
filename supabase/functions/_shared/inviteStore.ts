// Leituras e escritas das funções de convite. Recebe o cliente admin pronto (sem imports de Deno/Supabase).
import { normalizeEmail, type AccountState, type PendingInvite } from "./inviteFlow.ts";

// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = any;

const PER_PAGE = 1000;

/** Conta do e-mail (percorre todas as páginas) e se ela já tem escola. */
export async function findAccount(admin: Admin, email: string): Promise<AccountState | null> {
  for (let page = 1; ; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: PER_PAGE });
    if (error) throw error;
    const users = data?.users ?? [];
    const user = users.find((u: { email?: string }) => u.email && normalizeEmail(u.email) === email);
    if (user) {
      const { data: profile, error: profileError } = await admin
        .from("profiles").select("school_id, is_master_admin").eq("user_id", user.id).maybeSingle();
      if (profileError) throw profileError;
      const { data: owned, error: ownedError } = await admin
        .from("schools").select("id").eq("owner_user_id", user.id).limit(1);
      if (ownedError) throw ownedError;
      return {
        id: user.id,
        confirmed: !!user.email_confirmed_at,
        linked: !!profile?.school_id || !!profile?.is_master_admin || (owned ?? []).length > 0,
      };
    }
    if (users.length < PER_PAGE) return null;
  }
}

export async function pendingInvites(admin: Admin, email: string): Promise<PendingInvite[]> {
  // ilike com curingas escapados reduz a busca; a comparação exata é feita depois.
  const literal = email.replace(/[\\%_]/g, "\\$&");
  const { data, error } = await admin
    .from("invitations")
    .select("id, email, role, school_id, pending_school_name, pending_school_segments, pending_school_plan")
    .eq("status", "pending")
    .ilike("email", `%${literal}%`);
  if (error) throw error;
  return (data ?? []).filter((i: PendingInvite) => normalizeEmail(i.email) === email);
}

export async function expirePendingInvites(admin: Admin, email: string): Promise<void> {
  const ids = (await pendingInvites(admin, email)).map((i) => i.id);
  if (ids.length === 0) return;
  const { error } = await admin.from("invitations").update({ status: "expired" }).in("id", ids);
  if (error) throw error;
}
