import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { logRequest, makeReply } from "../_shared/inviteGuard.ts";
import { decideSend, normalizeEmail, sameScope, sendThenRecord, type InviteScope } from "../_shared/inviteFlow.ts";
import { findAccount, pendingInvites } from "../_shared/inviteStore.ts";
import { sendInviteEmail } from "../_shared/inviteSend.ts";
import { jwtAal, needsSecondFactor, SECOND_FACTOR_MESSAGE } from "../_shared/secondFactor.ts";

// Só a origem real do app — nunca "*". Cada função já valida o Bearer token
// internamente, mas CORS aberto facilita phishing/cópia do endpoint por site
// de terceiro.
const ALLOWED_ORIGINS = [
  "https://class-cash-tan.vercel.app",
  "https://app.classcash.com.br",
  "http://localhost:8080",
  "http://localhost:8081",
];

function buildCorsHeaders(req: Request) {
  const origin = req.headers.get("origin");
  return {
    "Access-Control-Allow-Origin": origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Vary": "Origin",
  };
}

serve(async (req) => {
  // Primeira coisa: registra a chegada (método e origem; sem e-mail, sem token).
  logRequest("invite-user", req, ALLOWED_ORIGINS);
  const corsHeaders = buildCorsHeaders(req);
  // Toda resposta passa por reply: CORS correto e o status devolvido fica no log.
  const reply = makeReply("invite-user", corsHeaders);
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const { email: rawEmail, role, school_id, resend } = await req.json();
    const email = typeof rawEmail === "string" ? normalizeEmail(rawEmail) : "";

    if (!email || !role || !school_id) {
      return reply({ error: "email, role e school_id são obrigatórios" }, 400);
    }
    if (!["admin", "financial"].includes(role)) {
      return reply({ error: "Role inválida" }, 400);
    }

    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    // Valida que quem chama é admin ou owner da escola
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return reply({ error: "Não autorizado" }, 401);
    }

    // Usa o admin client para verificar o JWT do usuário — evita criar segundo client com anon key
    const token = authHeader.replace("Bearer ", "");
    const { data: { user }, error: authError } = await supabaseAdmin.auth.getUser(token);
    if (authError || !user) {
      return reply({ error: "Não autorizado" }, 401);
    }

    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("school_id, is_master_admin")
      .eq("user_id", user.id)
      .single();

    // Owner da escola: schools.owner_user_id == user.id (NÃO profile.school_id ==
    // school_id — isso dava match pra qualquer membro da escola, não só o owner)
    const { data: targetSchool } = await supabaseAdmin
      .from("schools")
      .select("owner_user_id, name, require_2fa")
      .eq("id", school_id)
      .single();

    // Membro admin: user_roles.role == 'admin' e profile.school_id == school_id
    const { data: roleRow } = await supabaseAdmin
      .from("user_roles")
      .select("role")
      .eq("user_id", user.id)
      .eq("role", "admin")
      .maybeSingle();

    const isMasterAdmin = !!profile?.is_master_admin;
    const isOwner = targetSchool?.owner_user_id === user.id;
    const isAdmin = !!roleRow && profile?.school_id === school_id;

    if (!isMasterAdmin && !isOwner && !isAdmin) {
      return reply({ error: "Apenas admins podem convidar membros" }, 403);
    }
    if (needsSecondFactor({ callerIsMaster: isMasterAdmin, schoolRequires2fa: !!targetSchool?.require_2fa, callerAal: jwtAal(token) })) {
      return reply({ error: "mfa_required", message: SECOND_FACTOR_MESSAGE }, 403);
    }

    const scope: InviteScope = { kind: "staff", schoolId: school_id };
    const account = await findAccount(supabaseAdmin, email);
    const pending = await pendingInvites(supabaseAdmin, email);
    const plan = decideSend({ account, pending, scope, resend: resend === true });
    if (plan.action === "refuse") {
      // Recusa não toca no convite pendente.
      return reply({ error: plan.code, message: plan.message }, 409);
    }
    const existing = pending.find((i) => sameScope(i, scope));

    const sent = await sendThenRecord({
      send: () => sendInviteEmail({
        fn: "invite-user",
        action: plan.action,
        email,
        accountId: account?.id ?? null,
        // Só o nome da escola (usado pelo template do convite); nada de dados pessoais.
        data: { school_name: targetSchool?.name ?? "" },
      }),
      // Reenvio mantém o papel do convite e renova a data, de onde contam os 30 dias.
      record: async () => {
        const { error } = existing
          ? await supabaseAdmin.from("invitations")
              .update({ email, invited_by: user.id, created_at: new Date().toISOString() })
              .eq("id", existing.id)
          : await supabaseAdmin.from("invitations")
              .insert({ email, role, school_id, invited_by: user.id, status: "pending" });
        if (error) throw error;
      },
      mark: async (userId) => {
        const { error } = await supabaseAdmin.auth.admin.updateUserById(userId, { user_metadata: { password_pending: true } });
        if (error) throw error;
      },
    });
    if (!sent.ok) return reply(sent.body, sent.status);

    return reply({ success: true });

  } catch (err: any) {
    console.error("invite-user error:", err);
    return reply({ error: err.message ?? "Erro interno" }, 500);
  }
});
