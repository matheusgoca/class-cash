/**
 * Financial calculation utilities
 * These functions ensure consistent calculation across the application
 */

/**
 * Calculate final tuition value after discount
 * @param baseAmount - The base tuition amount
 * @param discountPercent - Discount percentage (0-100)
 * @returns Final amount after discount
 */
export function calculateFinalTuition(
  baseAmount: number,
  discountPercent: number = 0
): number {
  if (baseAmount < 0) return 0;
  if (discountPercent < 0 || discountPercent > 100) {
    throw new Error('Discount must be between 0 and 100');
  }
  return baseAmount * (1 - discountPercent / 100);
}

/**
 * Calculate tuition with discount and penalties
 * @param baseAmount - The base tuition amount
 * @param discountAmount - Discount amount (not percentage)
 * @param penaltyAmount - Penalty amount
 * @returns Final amount after discount and penalties
 */
export function calculateTuitionWithPenalty(
  baseAmount: number,
  discountAmount: number = 0,
  penaltyAmount: number = 0
): number {
  return baseAmount - discountAmount + penaltyAmount;
}

/**
 * Single source of truth for "o que essa mensalidade valeu de fato".
 * `final_amount` só é preenchido quando o status vira `paid` (ver
 * TuitionForm/TuitionTable) — para pendente/atrasada ele é null e o valor
 * correto é o `amount` contratado. Não confundir com `contracts.final_amount`,
 * que é um campo homônimo e diferente (valor mensal já líquido do desconto
 * do contrato, usado para popular `tuitions.amount` na geração).
 * @param tuition - objeto com `amount` e `final_amount` (como vêm do Supabase)
 * @returns o valor que deve entrar em qualquer soma de receita
 */
export function getTuitionValue(tuition: {
  amount: number | string | null;
  final_amount?: number | string | null;
}): number {
  return Number(tuition.final_amount ?? tuition.amount ?? 0);
}

/**
 * Format currency in Brazilian Real
 * @param value - The numeric value to format
 * @returns Formatted currency string
 */
/** Reais sem centavos (arredonda), para valores de destaque. NaN, Infinity e nulos viram R$ 0. */
export function formatCurrencyWhole(value: number): string {
  const safe = Number.isFinite(Number(value)) && value !== null ? Number(value) : 0;
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(safe);
}

export function formatCurrency(value: number): string {
  // NaN, Infinity, null ou undefined viram R$ 0,00 (nunca "R$ NaN").
  const safe = Number.isFinite(Number(value)) && value !== null ? value : 0;
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(safe);
}

/**
 * Check if a tuition is overdue
 * @param dueDate - The due date string ('YYYY-MM-DD')
 * @param status - Current status
 * @returns true if overdue
 */
export function isTuitionOverdue(
  dueDate: string,
  status: string
): boolean {
  if (status === "overdue") return true;
  if (status !== "pending") return false;

  // Parse as local calendar date (not UTC — 'YYYY-MM-DD' passed straight to
  // `new Date()` parses as UTC midnight, which in negative-offset timezones
  // like Brazil (UTC-3) makes a tuition due "today" look overdue from ~21h
  // the day before). A tuition stays "pending" through the entire local day
  // it's due, and only becomes overdue starting the next local day.
  const [year, month, day] = dueDate.split('-').map(Number);
  const due = new Date(year, month - 1, day);
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  return due < today;
}

/**
 * Calculate class revenue
 * @param tuitionPerStudent - Tuition amount per student
 * @param studentCount - Number of students in class
 * @returns Total revenue for the class
 */
export function calculateClassRevenue(
  tuitionPerStudent: number,
  studentCount: number
): number {
  return tuitionPerStudent * studentCount;
}
