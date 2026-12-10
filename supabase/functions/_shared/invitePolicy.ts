// supabase/functions/_shared/invitePolicy.ts
// Convite de DONO não é aceito na tela de senha: a escola ainda não existe. Quem o aceita é a RPC
// create_school_from_invite, na mesma transação que cria a escola; até lá ele precisa continuar pendente.
export const acceptedAtSignIn = (role: string): boolean => role !== "owner";
