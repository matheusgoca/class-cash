// Aba Inadimplência dos Relatórios (somente leitura). Não cria conta nova: a taxa é a de delinquency.ts (3 últimos meses
// fechados até o mês do filtro, delinquencyPeriod), o "em atraso" é o de overdueByStudent (todo o vencido, o mesmo da aba Em atraso) e a
// situação usa os cortes de classHealth.ts (5/15/30), sem corte novo.
import { getTuitionValue } from "./calculations";
import { applyOldOverdue, defaultRateLevel, oldOverdueByClass, type ClassHealthStatus } from "./classHealth";
import { addDaysToDateStr } from "./dateUtils";
import {
  computeDelinquency,
  computeDelinquencyBy,
  delinquencyPeriod,
  monthWindow,
  type DelinquencyPeriod,
  type DelinquencyResult,
} from "./delinquency";
import { parseMonthKey } from "./dashboardMonth";
import { closedMonthsWindow } from "./reportMonth";
import { overdueByStudent, tuitionKind, type ListTuition, type OverdueStudent } from "./tuitionList";

/** Mensalidade como a aba precisa: a turma é a do contrato (a mesma do card Saúde das Turmas). */
export type ReportTuition = ListTuition;

export interface DelinquencyClassRow {
  id: string;
  name: string;
  /** Valor vencido na janela de 3 meses (pago + não pago). */
  dued: number;
  /** Valor vencido e não pago na janela. */
  overdue: number;
  /** % ou null = "Sem histórico de cobrança" (nunca 0%). */
  rate: number | null;
  /** Alunos com mensalidade atrasada hoje (todo o vencido, de qualquer mês) nesta turma. */
  lateStudents: number;
  /** Alunos com atraso antigo hoje (selo e teto Atenção). */
  oldOverdueStudents: number;
  /** Situação pela taxa, com o teto do atraso antigo. */
  status: ClassHealthStatus;
}

export interface DelinquencyBar {
  month: string;
  rate: number | null;
  dued: number;
  overdue: number;
  status: ClassHealthStatus;
}

export interface DelinquencyReport {
  /** Taxa dos 3 meses (mesma regra do Dashboard e da tela Turmas), agregada nas linhas consideradas. */
  rolling: DelinquencyResult;
  /** A janela usada na taxa e na tabela. */
  period: DelinquencyPeriod;
  late: { value: number; tuitions: number; students: number; longest: OverdueStudent | null };
  bars: DelinquencyBar[];
  rows: DelinquencyClassRow[];
  criticalClasses: number;
  /** Com filtro de turma: a situação dela (4º cartão vira "Situação da turma"). */
  filteredClassStatus: ClassHealthStatus | null;
  filtered: boolean;
}

export const statusOfRate = (rate: number | null): ClassHealthStatus => (rate === null ? "nodata" : defaultRateLevel(rate));

/** Faixa de vencimento que a aba precisa baixar: do começo mais antigo entre as barras e os 3 meses, até ontem. */
export function delinquencyFetchRange(month: string, today: string): { start: string; end: string } {
  const months = closedMonthsWindow(month, today);
  const first = parseMonthKey(months[0]);
  const startBars = monthWindow(first.year, first.month).start;
  const start3 = delinquencyPeriod(month, today).start;
  return { start: startBars < start3 ? startBars : start3, end: addDaysToDateStr(today, -1) };
}

/**
 * `lateRows` = todo o vencido em aberto (qualquer mês); `windowRows` = mensalidades com vencimento na faixa das barras e dos
 * 3 meses. Com `classId`, tudo é recortado depois: a taxa de uma turma é a mesma da linha dela sem filtro.
 */
export function computeDelinquencyReport({
  month,
  today,
  classes,
  windowRows,
  lateRows,
  classId,
}: {
  month: string;
  today: string;
  classes: { id: string; name: string }[];
  windowRows: ReportTuition[];
  lateRows: ReportTuition[];
  classId?: string | null;
}): DelinquencyReport {
  const window = delinquencyPeriod(month, today);
  const keep = (t: ReportTuition) => !classId || t.class_id === classId;

  const byClass = computeDelinquencyBy(windowRows.map((t) => ({ ...t, key: t.class_id })), window, today);
  // Aluno em atraso por turma: a MESMA atribuição da aba Em atraso de Mensalidades (overdueByStudent), para o número e o
  // link "Ver alunos em atraso" concordarem.
  const lateStudentsAll = overdueByStudent(lateRows, today);
  const lateStudentsOfClass: Record<string, number> = {};
  for (const s of lateStudentsAll) if (s.classId) lateStudentsOfClass[s.classId] = (lateStudentsOfClass[s.classId] ?? 0) + 1;

  const oldOverdue = oldOverdueByClass(lateRows, today);

  const allRows: DelinquencyClassRow[] = classes.map((c) => {
    const r = byClass[c.id];
    const rate = r ? r.rate : null;
    return { id: c.id, name: c.name, dued: r?.dued ?? 0, overdue: r?.overdue ?? 0, rate, lateStudents: lateStudentsOfClass[c.id] ?? 0, ...applyOldOverdue(statusOfRate(rate), oldOverdue[c.id] ?? 0) };
  });
  const rows = classId ? allRows.filter((r) => r.id === classId) : allRows;

  const scopedWindow = windowRows.filter(keep);
  const scopedLate = lateRows.filter(keep);
  const lateStudents = classId ? lateStudentsAll.filter((s) => s.classId === classId) : lateStudentsAll;
  const longest = lateStudents.reduce<OverdueStudent | null>((best, s) => (!best || s.oldestDays > best.oldestDays ? s : best), null);

  const bars: DelinquencyBar[] = closedMonthsWindow(month, today).map((mk) => {
    const b = parseMonthKey(mk);
    const r = computeDelinquency(scopedWindow, monthWindow(b.year, b.month), today);
    return { month: mk, rate: r.rate, dued: r.dued, overdue: r.overdue, status: statusOfRate(r.rate) };
  });

  return {
    rolling: computeDelinquency(scopedWindow, window, today),
    period: window,
    late: {
      value: Math.round(scopedLate.filter((t) => tuitionKind(t, today) === "overdue").reduce((s, t) => s + getTuitionValue(t), 0) * 100) / 100,
      tuitions: scopedLate.filter((t) => tuitionKind(t, today) === "overdue").length,
      students: lateStudents.length,
      longest,
    },
    bars,
    rows,
    criticalClasses: allRows.filter((r) => r.status === "critical").length,
    filteredClassStatus: classId ? (allRows.find((r) => r.id === classId)?.status ?? "nodata") : null,
    filtered: !!classId,
  };
}
