// "Valores do mês" do Dashboard: estado do mês do seletor (fechado / em andamento), resumo financeiro e base da escola.
// Não há fórmula nova de dinheiro aqui: recebido, previsto e despesas vêm de calculateMonthlyBalance (financialBalance.ts),
// chamada separadamente para mensalidades e para serviços só para abrir as linhas da tabela. Inadimplência fica em
// delinquency.ts. Datas de negócio em America/Sao_Paulo (o `today` vem de todaySaoPaulo()).
import { calculateMonthlyBalance } from "./financialBalance";
import { parseLocalDate } from "./dateUtils";
import { isContractInForceToday } from "./contractVigency";

/** Mês 'yyyy-MM' → ano e mês 0-indexed (como Date#getMonth()). */
export function parseMonthKey(key: string): { year: number; month: number } {
  const [y, m] = key.split("-").map(Number);
  return { year: y, month: m - 1 };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Soma `n` meses a 'yyyy-MM'. */
export function shiftMonth(key: string, n: number): string {
  const { year, month } = parseMonthKey(key);
  const d = new Date(year, month + n, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

export type MonthKind = "closed" | "current" | "future";

/** Fechado (antes do mês de hoje), em andamento (o mês de hoje) ou futuro. `today` = 'YYYY-MM-DD' de São Paulo. */
export function monthKind(key: string, today: string): MonthKind {
  const current = today.slice(0, 7);
  if (key < current) return "closed";
  return key === current ? "current" : "future";
}

export function daysInMonth(key: string): number {
  const { year, month } = parseMonthKey(key);
  return new Date(year, month + 1, 0).getDate();
}

/** Dia de hoje dentro do mês em andamento ("dia X de N") e a fração para a barra de progresso. */
export function monthProgress(key: string, today: string): { day: number; days: number; pct: number } {
  const days = daysInMonth(key);
  const day = today.slice(0, 7) === key ? parseLocalDate(today).getDate() : today.slice(0, 7) > key ? days : 0;
  return { day, days, pct: (day / days) * 100 };
}

/** Primeiros dias do mês: o aviso diz "acabou de começar"; depois, "está em andamento". */
export const EARLY_MONTH_DAYS = 7;

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

/** "dezembro" ou "dezembro de 2026"; `capital` deixa a inicial maiúscula. */
export function monthName(key: string, opts: { year?: boolean; capital?: boolean } = {}): string {
  const { year, month } = parseMonthKey(key);
  let s = MONTHS[month] + (opts.year ? ` de ${year}` : "");
  if (opts.capital) s = s.charAt(0).toUpperCase() + s.slice(1);
  return s;
}

/** Texto da faixa do mês em andamento. */
export function inProgressNotice(key: string, today: string): string {
  const { day, days } = monthProgress(key, today);
  const name = monthName(key, { capital: true });
  const lead = day <= EARLY_MONTH_DAYS ? `${name} acabou de começar` : `${name} está em andamento`;
  return `${lead}: dia ${day} de ${days}. Os valores abaixo são parciais.`;
}

/** Opções do seletor: os `count` meses até o mês corrente (mais recente primeiro), sem meses futuros. */
export function dashboardMonthOptions(currentKey: string, count = 24): { value: string; label: string }[] {
  return Array.from({ length: count }, (_, i) => {
    const value = shiftMonth(currentKey, -i);
    return { value, label: monthName(value, { year: true, capital: true }) };
  });
}

/** Variação percentual; null quando a base é zero (sem comparação possível). */
export function percentChange(current: number, previous: number): number | null {
  if (!previous) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

interface MoneyRow {
  amount: number | string;
  status: string;
  due_date: string;
  paid_date: string | null;
}
interface TuitionMoneyRow extends MoneyRow {
  final_amount?: number | string | null;
}

export interface MonthValues {
  /** Caixa (paid_date no mês). */
  tuitionsReceived: number;
  servicesReceived: number;
  totalReceived: number;
  /** Folha do mês (regra mensal D6: inclui quem saiu no mês). */
  salaries: number;
  /** Outras despesas pagas no mês (caixa). */
  otherExpensesPaid: number;
  /** Saldo realizado = recebido − salários − outras despesas pagas. */
  result: number;
  /** Competência (due_date no mês), sem canceladas; bolsa 100% vale 0 por getTuitionValue. */
  tuitionsForecast: number;
  servicesForecast: number;
  totalForecast: number;
  /** Outras despesas lançadas no mês (vencimento no mês, sem canceladas). */
  expensesLaunched: number;
}

export function computeMonthValues({
  tuitions,
  serviceCharges,
  expenses,
  monthlySalaries,
  year,
  month,
}: {
  tuitions: TuitionMoneyRow[];
  serviceCharges: MoneyRow[];
  expenses: MoneyRow[];
  monthlySalaries: number;
  year: number;
  month: number;
}): MonthValues {
  const base = { year, month, monthlySalaries };
  const t = calculateMonthlyBalance({ ...base, tuitions, serviceCharges: [], expenses: [] });
  const s = calculateMonthlyBalance({ ...base, tuitions: [], serviceCharges, expenses: [] });
  const all = calculateMonthlyBalance({ ...base, tuitions, serviceCharges, expenses });
  return {
    tuitionsReceived: t.realizedRevenue,
    servicesReceived: s.realizedRevenue,
    totalReceived: all.realizedRevenue,
    salaries: monthlySalaries,
    otherExpensesPaid: all.realizedExpenses,
    result: all.realized,
    tuitionsForecast: t.forecastRevenue,
    servicesForecast: s.forecastRevenue,
    totalForecast: all.forecastRevenue,
    expensesLaunched: all.forecastExpenses,
  };
}

/**
 * Resultado previsto do mês em andamento: previsto recebido − salários − a maior entre as despesas já lançadas no mês
 * e as despesas pagas no mês anterior fechado (no começo do mês quase nada foi lançado ainda).
 */
export function projectedMonthResult(current: MonthValues, previousClosed: MonthValues): number {
  return current.totalForecast - current.salaries - Math.max(current.expensesLaunched, previousClosed.otherExpensesPaid);
}

/** "N% do previsto": recebido até agora sobre o previsto do mês; null sem previsto. */
export function receivedShareOfForecast(v: MonthValues): number | null {
  return v.totalForecast > 0 ? (v.totalReceived / v.totalForecast) * 100 : null;
}

export interface SchoolBase {
  activeStudents: number;
  inactiveStudents: number;
  scholarshipStudents: number;
  activeContracts: number;
  activeStudentsWithoutContract: number;
  teachers: number;
  payroll: number;
  classes: number;
  totalCapacity: number;
  classesWithoutCapacity: number;
}

/**
 * Base da escola hoje. Contrato ativo = em vigor hoje (isContractInForceToday, a mesma regra da tela Contratos). Turma sem `max_capacity`
 * (ou ≤ 0) = capacidade não definida: fica fora da capacidade total (sem capacidade inventada, como em classHealth.ts).
 */
export function computeSchoolBase({
  students,
  contracts,
  classes,
  teachers,
  payroll,
  today,
}: {
  students: { id: string; status: string | null }[];
  contracts: { student_id: string; status: string; start_date: string; end_date: string; final_amount?: number | string | null }[];
  classes: { max_capacity: number | null }[];
  teachers: number;
  payroll: number;
  today: string;
}): SchoolBase {
  const active = students.filter((s) => s.status === "active");
  const inForce = contracts.filter((c) => isContractInForceToday(c, today));
  const withContract = new Set(inForce.map((c) => c.student_id));
  const scholarship = new Set(inForce.filter((c) => Number(c.final_amount) === 0 && c.final_amount !== null && c.final_amount !== undefined).map((c) => c.student_id));
  const capacities = classes.map((c) => (c.max_capacity && c.max_capacity > 0 ? c.max_capacity : null));
  return {
    activeStudents: active.length,
    inactiveStudents: students.length - active.length,
    scholarshipStudents: active.filter((s) => scholarship.has(s.id)).length,
    activeContracts: inForce.length,
    activeStudentsWithoutContract: active.filter((s) => !withContract.has(s.id)).length,
    teachers,
    payroll,
    classes: classes.length,
    totalCapacity: capacities.reduce<number>((a, c) => a + (c ?? 0), 0),
    classesWithoutCapacity: capacities.filter((c) => c === null).length,
  };
}
