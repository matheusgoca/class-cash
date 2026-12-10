/**
 * Turns a raw Supabase/Postgres error into a short, user-facing message in
 * Portuguese (QA #6: duplicate teacher email surfaced Postgres's raw
 * "duplicate key value violates unique constraint..." message instead of
 * something a non-technical user can act on).
 *
 * Falls back to the provided fallback (or the raw message) when the error
 * shape isn't recognized — better an ugly-but-truthful message than a wrong
 * friendly one.
 */
export function getFriendlyErrorMessage(error: any, fallback?: string, overrides?: Record<string, string>): string {
  // fetchAllRows: consulta acima do teto de segurança (lista cortada). Nunca mostrar a lista como se estivesse completa.
  // Ação que não alterou nenhuma linha (serviceChargeApi.ts): a mensagem já é para o usuário.
  if (error?.name === 'NothingChangedError') return error.message;
  if (error?.name === 'IncompleteDataError') {
    return 'Dados incompletos: não foi possível carregar todos os registros. Recarregue a página; se continuar, fale com o suporte.';
  }
  const code = error?.code;
  const message: string = error?.message ?? '';

  // Postgres unique_violation (raised by e.g. teachers_email_unique)
  if (code === '23505' || /duplicate key value violates unique constraint/i.test(message)) {
    if (/email/i.test(message)) {
      return 'Esse e-mail já está cadastrado.';
    }
    return 'Já existe um registro com esse valor.';
  }

  // Supabase Auth (login/cadastro/recuperação) — mensagens em inglês da GoTrue
  if (/invalid login credentials/i.test(message)) {
    return 'E-mail ou senha incorretos.';
  }
  if (/user already registered/i.test(message)) {
    return 'Este e-mail já possui uma conta. Tente entrar ou recuperar sua senha.';
  }
  if (/email not confirmed/i.test(message)) {
    return 'Confirme seu e-mail antes de entrar — verifique sua caixa de entrada.';
  }
  if (/password should be at least/i.test(message)) {
    return 'A senha deve ter pelo menos 6 caracteres.';
  }
  if (/for security purposes.*after/i.test(message)) {
    return 'Aguarde um momento antes de tentar novamente.';
  }

  // RPCs das preferências de notificação (S3) e gate de 2FA (Fase 3)
  const rpcMessages: Record<string, string> = {
    MFA_REQUIRED: 'Esta conta precisa da verificação em duas etapas (2FA) para continuar.',
    NO_SCHOOL: 'Sua conta ainda não está vinculada a uma escola.',
    NOT_ALLOWED: 'Seu perfil não tem acesso às preferências de notificação.',
    EVENT_NOT_ALLOWED: 'Seu perfil não pode configurar um dos avisos escolhidos.',
    INVALID_OFFSET: 'Uma das antecedências escolhidas não é permitida.',
    INVALID_TIMEZONE: 'Não foi possível identificar o fuso horário do seu navegador.',
    INVALID_DIGEST_TIME: 'Escolha um horário de resumo entre 06:00 e 20:00.',
    EMAIL_REQUIRES_IN_APP: 'O e-mail acompanha o aviso no sistema: ligue "No sistema" no evento para receber por e-mail.',
    INVALID_EVENT: 'Um dos avisos enviados não existe. Recarregue a página e tente de novo.',
    // Rematrícula em lote (S4c): o detalhe do servidor, quando existe, é acrescentado em renewalApi.ts
    INVALID_ITEM: 'Um contrato do lote foi recusado. Confira os valores, as datas e as mensalidades e tente de novo.',
    INVALID_ITEMS: 'O lote enviado é inválido: ele precisa ter de 1 a 100 contratos.',
    // Estorno de baixa e trava de baixa dupla (S6b, bloco D)
    ALREADY_PAID: 'Esta mensalidade já está paga. Estorne a baixa antes de registrar outro pagamento.',
    USE_REVERSAL: 'Para reabrir uma mensalidade paga use o estorno de baixa.',
    NOT_PAID: 'Esta mensalidade não está paga, então não há baixa para estornar. Atualize a página.',
    SCHOLARSHIP_LOCKED: 'A mensalidade de bolsa 100% não pode ser estornada.',
    NOT_FOUND: 'Mensalidade não encontrada. Atualize a página e tente de novo.',
    // Edição de valor do contrato (S6b, bloco B)
    INVALID_AMOUNT: 'O valor da mensalidade precisa ser maior que zero e no máximo R$ 30.000,00.',
    INVALID_DISCOUNT: 'O desconto precisa estar entre 0% e 100%.',
    // update_contract_amounts levanta NOT_ALLOWED: use CONTRACT_AMOUNTS_ERRORS como overrides (o NOT_ALLOWED acima é o das preferências).
    // Cancelamento de contrato (RPC cancel_contract)
    CONTRACT_NOT_ALLOWED: 'Seu perfil não tem permissão para cancelar contratos desta escola.',
    CONTRACT_NOT_FOUND: 'Contrato não encontrado. Atualize a página e tente de novo.',
    CONTRACT_ALREADY_CANCELLED: 'Este contrato já está cancelado. Atualize a página.',
    // Cobranças de serviço e assinaturas (PR 7b, RPCs update/cancel/reverse_service_charge e cancel_student_service)
    SVC_NOT_ALLOWED: 'Seu perfil não tem permissão para alterar cobranças de serviço desta escola.',
    SVC_NOT_FOUND: 'Cobrança não encontrada. Atualize a página e tente de novo.',
    SVC_ALREADY_PAID: 'Esta cobrança já está paga. Para desfazer o pagamento, use Estornar.',
    SVC_CANCELLED: 'Esta cobrança está cancelada e não pode ser alterada.',
    SVC_NOT_PAID: 'Esta cobrança não está paga, então não há pagamento para estornar. Atualize a página.',
    SVC_INVALID_AMOUNT: 'O valor precisa ser maior que zero.',
    SVC_INVALID_DATE: 'Informe a data de vencimento.',
    SUB_NOT_FOUND: 'Assinatura não encontrada. Atualize a página e tente de novo.',
    SUB_ALREADY_CANCELLED: 'Esta assinatura já está cancelada. Atualize a página.',
    SVC_NOTHING_CHANGED: 'Nada foi alterado: outra pessoa pode ter mudado esta cobrança. Atualize a página e tente de novo.',
    // Renegociação (RPC renegotiate_tuitions)
    RENEG_NOT_ALLOWED: 'Seu perfil não tem permissão para renegociar mensalidades desta escola.',
    RENEG_NO_TUITIONS: 'Nenhuma mensalidade selecionada para renegociar.',
    RENEG_TUITIONS_CHANGED: 'Uma das mensalidades já foi paga, cancelada ou não é deste aluno. Atualize a tela e tente de novo.',
    RENEG_INVALID_AMOUNT: 'O valor por parcela precisa ser maior que zero e no máximo R$ 30.000,00.',
    RENEG_INVALID_INSTALLMENTS: 'O número de parcelas precisa ser de 1 a 12.',
    RENEG_TOTAL_BELOW_DEBT: 'O total renegociado é menor que o valor em atraso.',
    RENEG_PAST_DATE: 'A data da primeira parcela não pode ser anterior a hoje.',
    // Criação de escola (RPC create_school_from_invite)
    SCHOOL_NO_OWNER_INVITE: 'Não há um convite de dono de escola válido para este e-mail (o convite vale por 30 dias). Peça um novo envio. Se o convite era para uma equipe, fale com o administrador da escola.',
    SCHOOL_ALREADY_LINKED: 'Sua conta já está ligada a uma escola. Recarregue a página.',
    SCHOOL_INVALID_DATA: 'Informe o nome da escola e ao menos um segmento.',
    INVALID_PREFERENCES: 'Não foi possível ler as preferências enviadas. Recarregue a página e tente de novo.',
  };
  // Códigos genéricos (ex.: NOT_ALLOWED) têm significado diferente em cada RPC: a tela passa o texto do contexto.
  if (overrides?.[message.trim()]) {
    return overrides[message.trim()];
  }
  if (rpcMessages[message.trim()]) {
    return rpcMessages[message.trim()];
  }

  // Postgres check_violation (ex: due_day fora de 1-28, discount fora de 0-100)
  if (code === '23514' || /violates check constraint/i.test(message)) {
    return 'Um dos valores informados está fora do permitido — confira os campos e tente novamente.';
  }

  return fallback ?? message ?? 'Ocorreu um erro inesperado.';
}

/** Mensagens do RPC update_contract_amounts (valor e desconto do contrato), para passar em `overrides`. */
export const CONTRACT_AMOUNTS_ERRORS: Record<string, string> = {
  NOT_ALLOWED: 'Seu perfil não tem permissão para alterar o valor de contratos desta escola. Fale com um administrador ou com o financeiro.',
  NOT_FOUND: 'Contrato não encontrado. Atualize a página e tente de novo.',
};

/**
 * Erros de MFA (TOTP) do Supabase Auth em português. Nunca devolve o texto cru
 * do erro: ele pode carregar detalhes que não queremos expor nem logar.
 */
export function getFriendlyMfaError(error: unknown): string {
  const e = (error ?? {}) as { code?: string; message?: string; status?: number };
  const code = e.code ?? '';
  const message = e.message ?? '';

  if (code === 'mfa_verification_failed' || /invalid totp code/i.test(message)) {
    return 'Código incorreto ou expirado. Confira o horário do celular e tente de novo.';
  }
  if (code === 'mfa_challenge_expired') {
    return 'O código expirou. Digite o novo código que aparece no aplicativo.';
  }
  if (code === 'over_request_rate_limit' || e.status === 429) {
    return 'Muitas tentativas. Aguarde um minuto e tente de novo.';
  }
  if (code === 'mfa_factor_not_found' || message === 'no-factor') {
    return 'Nenhum autenticador encontrado para esta conta.';
  }
  return 'Não foi possível verificar o código. Tente novamente.';
}

/** Erros da troca de senha (Supabase Auth) em português, sem vazar o texto cru. */
export function getFriendlyPasswordError(error: unknown): string {
  const e = (error ?? {}) as { code?: string; message?: string; status?: number };
  const code = e.code ?? '';
  const message = e.message ?? '';

  if (code === 'same_password' || /different from the old password/i.test(message)) {
    return 'A nova senha precisa ser diferente da atual.';
  }
  if (code === 'weak_password') {
    return 'Essa senha é fraca ou já apareceu em vazamentos. Escolha outra.';
  }
  if (code === 'reauthentication_needed') {
    return 'Por segurança, saia e entre novamente antes de trocar a senha.';
  }
  if (code === 'over_request_rate_limit' || e.status === 429) {
    return 'Muitas tentativas. Aguarde um minuto e tente de novo.';
  }
  return 'Não foi possível alterar a senha. Tente novamente.';
}
