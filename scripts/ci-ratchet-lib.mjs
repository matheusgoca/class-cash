// Funções puras da catraca de qualidade (scripts/ci-ratchet.mjs), separadas para teste.

/** Linha que o corpo do PR precisa ter (com texto depois) para baixar a linha de base de testes. */
export const JUSTIFICATION_PREFIX = 'Justificativa da linha de base de testes:';

/**
 * Testes EXECUTADOS no relatório JSON do vitest: total menos pulados (.skip) e .todo. Pular um teste não pode esconder
 * a remoção dele.
 */
export function countExecutedTests(report) {
  if (!report || typeof report.numTotalTests !== 'number') {
    throw new Error('Relatório do vitest inválido: numTotalTests ausente.');
  }
  return report.numTotalTests - (report.numPendingTests ?? 0) - (report.numTodoTests ?? 0);
}

/** A contagem não pode cair abaixo da linha de base; subir é bem-vindo (e o PR deve subir a linha). */
export function checkTestCount(current, allowed) {
  if (typeof allowed !== 'number') {
    return { ok: false, message: 'ci-baseline.json sem a chave "tests".' };
  }
  const head = `tests: ${current} executado(s); linha de base: ${allowed}`;
  if (current < allowed) {
    return {
      ok: false,
      message: `${head}\nFALHOU: a contagem de testes caiu (${current} < ${allowed}). Se a remoção é intencional, baixe "tests" em ci-baseline.json e explique no corpo do PR com a linha "${JUSTIFICATION_PREFIX} ...".`,
    };
  }
  if (current > allowed) {
    return { ok: true, message: `${head}\nSubiu! Suba "tests" para ${current} em ci-baseline.json neste PR para travar o ganho.` };
  }
  return { ok: true, message: head };
}

/**
 * Num PR: se a linha de base de testes baixou em relação à branch de destino, o corpo do PR precisa da justificativa.
 * Baixar tsc/eslint é melhora (menos erros) e não exige nada.
 */
export function checkBaselineChange(baseBaseline, prBaseline, prBody) {
  const before = baseBaseline?.tests;
  const after = prBaseline?.tests;
  if (typeof before !== 'number' || typeof after !== 'number' || after >= before) {
    return { ok: true, message: `Linha de base de testes: ${before ?? '(nova)'} -> ${after}.` };
  }
  const line = String(prBody ?? '')
    .split(/\r?\n/)
    .find((l) => l.trim().startsWith(JUSTIFICATION_PREFIX));
  const reason = line ? line.trim().slice(JUSTIFICATION_PREFIX.length).trim() : '';
  if (reason) {
    return { ok: true, message: `Linha de base de testes baixou de ${before} para ${after}, com justificativa: ${reason}` };
  }
  return {
    ok: false,
    message: `FALHOU: a linha de base de testes baixou de ${before} para ${after} sem justificativa. Acrescente ao corpo do PR uma linha "${JUSTIFICATION_PREFIX} <motivo>".`,
  };
}
