// Lista da aba Mensalidades dos Relatórios: linhas, filtros e tabela de exportação. Puro; a tela e o arquivo exportado usam
// as MESMAS linhas e colunas. Valor final = getTuitionValue (final_amount ?? amount); o rótulo da situação é tuitionStatusLabel.
import { getTuitionValue } from "./calculations";
import { isTuitionLate } from "./delinquency";
import { tuitionStatusLabel } from "./format";
import type { ExportTable } from "./exportFile";
import type { ReportTuitionRow } from "./reportData";

export const TUITION_STATUS_FILTERS = ["pending", "paid", "overdue", "cancelled"] as const;
export type TuitionStatusFilter = (typeof TUITION_STATUS_FILTERS)[number];

export const parseTuitionStatus = (v: string | null | undefined): TuitionStatusFilter | "" =>
  (TUITION_STATUS_FILTERS as readonly string[]).includes(v ?? "") ? (v as TuitionStatusFilter) : "";

export interface TuitionListRow {
  id: string;
  student_name: string;
  class_id: string | null;
  class_name: string | null;
  due_date: string;
  base: number;
  final: number;
  /** Situação mostrada: pendente vencida vira "overdue"; cancelada continua cancelada, nunca atrasada. */
  status: TuitionStatusFilter;
  paid_date: string | null;
}

export function toTuitionListRows(rows: ReportTuitionRow[], today: string): TuitionListRow[] {
  return rows.map((t) => ({
    id: t.id,
    student_name: t.student_name,
    class_id: t.class_id,
    class_name: t.class_name,
    due_date: t.due_date,
    base: Number(t.amount),
    final: getTuitionValue(t),
    status: (isTuitionLate(t, today) ? "overdue" : t.status) as TuitionStatusFilter,
    paid_date: t.paid_date,
  }));
}

export const filterTuitionList = (rows: TuitionListRow[], f: { classId?: string; status?: string }): TuitionListRow[] =>
  rows.filter((r) => (!f.classId || r.class_id === f.classId) && (!f.status || r.status === f.status));

/** Mesmas colunas da lista, na mesma ordem. Sem turma ou sem pagamento, a célula sai vazia. */
export function tuitionListExportTable(rows: TuitionListRow[]): ExportTable {
  return {
    name: "Mensalidades",
    columns: [
      { header: "Aluno" },
      { header: "Turma" },
      { header: "Vencimento", kind: "date" },
      { header: "Valor base", kind: "money" },
      { header: "Valor final", kind: "money" },
      { header: "Status" },
      { header: "Data de pagamento", kind: "date" },
    ],
    rows: rows.map((r) => [r.student_name, r.class_name ?? "", r.due_date, r.base, r.final, tuitionStatusLabel(r.status), r.paid_date ?? ""]),
  };
}
