// Formatadores pt-BR: porta de entrada única para as telas. Moeda continua em calculations.ts (mesma função) e o mês
// por extenso em dashboardMonth.ts; aqui eles só são reexportados, para não haver duas implementações.
import { monthName } from "./dashboardMonth";
import { todaySaoPaulo } from "./dateUtils";

export { formatCurrency as formatMoney, formatCurrencyWhole as formatMoneyWhole } from "./calculations";

const EMPTY = "—";
const isNumber = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v);

/** "2.796". Sem valor: "—" (nunca zero inventado). */
export const formatInteger = (v: number | null | undefined): string =>
  isNumber(v) ? v.toLocaleString("pt-BR", { maximumFractionDigits: 0 }) : EMPTY;

/** "1,5" com casas fixas. */
export const formatDecimal = (v: number | null | undefined, digits = 1): string =>
  isNumber(v) ? v.toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits }) : EMPTY;

/** "1,5 mês", "2 meses": singular de 1 até antes de 2. */
export function formatQuantity(v: number | null | undefined, one: string, many: string): string {
  if (!isNumber(v)) return EMPTY;
  const unit = Math.abs(v) >= 1 && Math.abs(v) < 2 ? one : many;
  return `${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} ${unit}`;
}

/** 'yyyy-MM' → "Outubro de 2026". */
export const formatMonthLong = (key: string): string => monthName(key, { year: true, capital: true });

/**
 * dd/mm/aaaa. Data pura ('YYYY-MM-DD') é montada pelo texto, sem fuso; instante (ISO com hora) vira o dia de São Paulo.
 */
export function formatDate(value: string | null | undefined): string {
  if (!value) return EMPTY;
  let day = value;
  if (value.includes("T")) {
    const instant = new Date(value);
    if (Number.isNaN(instant.getTime())) return EMPTY;
    day = todaySaoPaulo(instant);
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : EMPTY;
}

const CLASS_LEVELS: Record<string, string> = { infantil: "Infantil", fundamental: "Fundamental", medio: "Médio" };

/** Nível gravado em classes.level, com acento. Valor desconhecido aparece como está. */
export function formatClassLevel(level: string | null | undefined): string {
  const raw = (level ?? "").trim();
  return raw ? (CLASS_LEVELS[raw.toLowerCase()] ?? raw) : EMPTY;
}

const TUITION_STATUS: Record<string, string> = { pending: "Pendente", paid: "Paga", overdue: "Atrasada", cancelled: "Cancelada" };

export const tuitionStatusLabel = (status: string): string => TUITION_STATUS[status] ?? status;
