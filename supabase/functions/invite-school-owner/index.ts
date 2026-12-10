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
  logRequest("invite-school-owner", req, ALLOWED_ORIGINS);
  const corsHeaders = buildCorsHeaders(req);
  // Toda resposta passa por reply: CORS correto e o status devolvido fica no log.
  const reply = makeReply("invite-school-owner", corsHeaders);
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const { email: rawEmail, school_name, segments, plan, resend } = await req.json();
    const email = typeof rawEmail === "string" ? normalizeEmail(rawEmail) : "";

    if (!email || !school_name || !Array.isArray(segments) || segments.length === 0) {
      return reply({ error: "email, school_name e segments são obrigatórios" }, 400);
    }

    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { autoRefreshToken: false, persistSession: false } },
    );

    // Validate caller is master admin
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return reply({ error: "Não autorizado" }, 401);
    }

    const token = authHeader.replace("Bearer ", "");
    const { data: { user }, error: authError } = await supabaseAdmin.auth.getUser(token);
    if (authError || !user) {
      return reply({ error: "Não autorizado" }, 401);
    }

    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("is_master_admin")
      .eq("user_id", user.id)
      .single();

    if (!profile?.is_master_admin) {
      return reply({ error: "Apenas master admin pode convidar donos de escola" }, 403);
    }
    if (needsSecondFactor({ callerIsMaster: true, schoolRequires2fa: false, callerAal: jwtAal(token) })) {
      return reply({ error: "mfa_required", message: SECOND_FACTOR_MESSAGE }, 403);
    }

    const scope: InviteScope = { kind: "owner" };
    const account = await findAccount(supabaseAdmin, email);
    const pending = await pendingInvites(supabaseAdmin, email);
    const decision = decideSend({ account, pending, scope, resend: resend === true });
    if (decision.action === "refuse") {
      // Recusa não toca no convite pendente.
      return reply({ error: decision.code, message: decision.message }, 409);
    }
    const existing = pending.find((i) => sameScope(i, scope));
    // No reenvio valem os dados do convite pendente, não os do pedido.
    const school = {
      pending_school_name: existing?.pending_school_name ?? school_name,
      pending_school_segments: existing?.pending_school_segments ?? segments,
      pending_school_plan: existing?.pending_school_plan ?? plan ?? "starter",
    };

    const sent = await sendThenRecord({
      send: () => sendInviteEmail({
        fn: "invite-school-owner",
        action: decision.action,
        email,
        accountId: account?.id ?? null,
        // O Onboarding usa estes dados para criar a escola no primeiro acesso.
        data: { school_name: school.pending_school_name, ...school },
      }),
      record: async () => {
        const { error } = existing
          ? await supabaseAdmin.from("invitations")
              .update({ email, invited_by: user.id, created_at: new Date().toISOString() })
              .eq("id", existing.id)
          : await supabaseAdmin.from("invitations")
              .insert({ email, role: "owner", school_id: null, invited_by: user.id, status: "pending", ...school });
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
    console.error("invite-school-owner error:", err);
    return reply({ error: err.message ?? "Erro interno" }, 500);
  }
});
