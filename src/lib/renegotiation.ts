// Regras da renegociação. MANTER IGUAL à RPC renegotiate_tuitions (supabase/migrations/20261202200000_renegotiate_validation.sql),
// que é quem de fato garante: aqui é só para o usuário ver o problema antes de enviar.
import { MAX_MONTHLY_AMOUNT } from './renewal';

export const MAX_INSTALLMENTS = 12;
export const MAX_INSTALLMENT_AMOUNT = MAX_MONTHLY_AMOUNT;

const cents = (v: number) => Math.round(v * 100);
const brl = (v: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v);

/** Parcela arredondada para centavos (como o servidor) e número de parcelas; entradas inválidas viram 0. */
export function parseRenegotiation(amount: string, installments: string): { amount: number; installments: number } {
  const a = Number(amount.replace(',', '.'));
  const n = Number(installments);
  return { amount: Number.isFinite(a) ? cents(a) / 100 : 0, installments: Number.isInteger(n) ? n : 0 };
}

export function renegotiationErrors(input: { amount: string; installments: string; firstDueDate: string; debt: number; today: string }): string[] {
  const { amount, installments } = parseRenegotiation(input.amount, input.installments);
  const errors: string[] = [];
  const amountOk = amount > 0 && amount <= MAX_INSTALLMENT_AMOUNT;
  const installmentsOk = installments >= 1 && installments <= MAX_INSTALLMENTS;
  if (amount <= 0) errors.push('O valor por parcela deve ser maior que zero.');
  else if (!amountOk) errors.push(`O valor por parcela deve ser de no máximo ${brl(MAX_INSTALLMENT_AMOUNT)}.`);
  if (!installmentsOk) errors.push(`O número de parcelas deve ser de 1 a ${MAX_INSTALLMENTS}.`);
  if (amountOk && installmentsOk && cents(amount) * installments < cents(input.debt)) {
    errors.push(`Total renegociado (${brl(amount * installments)}) deve ser ≥ valor em atraso (${brl(input.debt)}).`);
  }
  if (!input.firstDueDate || input.firstDueDate < input.today) errors.push('A data da primeira parcela deve ser hoje ou futura.');
  return errors;
}

/** Multa já aplicada nas mensalidades: informativa, não entra no acordo. */
export function sumPenalties(rows: { penalty_amount?: number | string | null }[]): number {
  return rows.reduce((sum, r) => sum + cents(Number(r.penalty_amount) || 0), 0) / 100;
}
