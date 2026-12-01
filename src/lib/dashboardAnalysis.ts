// Seção "Análise" do Dashboard: janela de 6 meses fechados e ocupação por turma.
// Receita, custo e resultado de cada mês vêm de buildCashTrend (cashTrend.ts), a mesma conta do Saldo Realizado.
import { monthKind, monthName, shiftMonth } from "./dashboardMonth";

export const ANALYSIS_MONTHS = 6;

/**
 * Meses do gráfico, do mais antigo ao mais recente. Mês fechado no seletor: os 6 meses terminando nele.
 * Mês em andamento (ou futuro): os 6 meses fechados anteriores a ele (o mês corrente, parcial, fica de fora).
 */
export function analysisMonths(selectedMonth: string, today: string): { key: string; name: string }[] {
  const last = monthKind(selectedMonth, today) === "closed" ? selectedMonth : shiftMonth(selectedMonth, -1);
  return Array.from({ length: ANALYSIS_MONTHS }, (_, i) => {
    const key = shiftMonth(last, i - (ANALYSIS_MONTHS - 1));
    const [y] = key.split("-");
    return { key, name: `${monthName(key).slice(0, 3)}/${y.slice(2)}` };
  });
}

export interface OccupancyBar {
  name: string;
  alunos: number;
  /** 0 = capacidade não definida (sem capacidade inventada). */
  capacidade: number;
  /** % de ocupação (alunos ativos ÷ capacidade); null sem capacidade. */
  ocupacao: number | null;
  rotulo: string;
}

/** Barras "Ocupação por turma": da menor ocupação para a maior; turma sem capacidade no fim, com o rótulo "sem capacidade". */
export function occupancyBars(
  classes: { id: string; name: string; max_capacity: number | null }[],
  activeByClass: Record<string, number>,
): OccupancyBar[] {
  const rows = classes.map((c) => {
    const alunos = activeByClass[c.id] || 0;
    const cap = c.max_capacity && c.max_capacity > 0 ? c.max_capacity : 0;
    const ocupacao = cap ? (alunos / cap) * 100 : null;
    return {
      name: c.name,
      alunos,
      capacidade: cap,
      ocupacao,
      rotulo: ocupacao === null ? `${alunos} alunos · sem capacidade` : `${alunos}/${cap} · ${Math.round(ocupacao)}%`,
    };
  });
  const byName = (a: OccupancyBar, b: OccupancyBar) => a.name.localeCompare(b.name, "pt-BR", { numeric: true });
  return [
    ...rows.filter((r) => r.ocupacao !== null).sort((a, b) => (a.ocupacao as number) - (b.ocupacao as number) || byName(a, b)),
    ...rows.filter((r) => r.ocupacao === null).sort(byName),
  ];
}

/** Eixo em milhares: "R$ 12 mil", "−R$ 3 mil". */
export function formatThousands(v: number): string {
  const k = Math.round(v / 1000);
  return `${k < 0 ? "−" : ""}R$ ${Math.abs(k).toLocaleString("pt-BR")} mil`;
}
