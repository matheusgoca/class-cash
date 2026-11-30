// Parses a 'YYYY-MM-DD' date string as a LOCAL date, never UTC.
// `new Date('YYYY-MM-DD')` is parsed as midnight UTC by the JS spec — in any
// timezone behind UTC (e.g. Brazil, UTC-3) that rolls back to the previous
// day once converted to local time. This bit multiple screens across the
// project independently (StudentForm, ExpenseForm, Reports, DashboardCharts,
// CSV import) before being consolidated here.
export function parseLocalDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d);
}

// Formats a Date as 'YYYY-MM-DD' using its local fields — the write-side
// counterpart to parseLocalDate. Never toISOString(), which converts to UTC
// first and can shift the date by a day.
export function toDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// Datas de negócio no fuso da operação (America/Sao_Paulo), independentes do fuso do navegador e do UTC.
// `toISOString()` dá a data em UTC: das 21h às 24h em São Paulo ela já é o dia seguinte.
export const BUSINESS_TIME_ZONE = 'America/Sao_Paulo';

/** Hoje em São Paulo, como 'YYYY-MM-DD'. */
export function todaySaoPaulo(now: Date = new Date()): string {
  // en-CA formata como YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: BUSINESS_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** Mês corrente em São Paulo, como 'YYYY-MM' (o valor do seletor de mês). */
export function currentMonthSaoPaulo(now: Date = new Date()): string {
  return todaySaoPaulo(now).slice(0, 7);
}

/** Soma dias a uma data 'YYYY-MM-DD' (calendário, sem fuso). */
export function addDaysToDateStr(dateStr: string, days: number): string {
  const d = parseLocalDate(dateStr);
  d.setDate(d.getDate() + days);
  return toDateStr(d);
}
