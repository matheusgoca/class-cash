// Exportação da aba Lista de Despesas: as linhas que a tela mostra (filtro e ordem), todas as páginas.
import { expenseKind, KIND_LABEL, type ListExpense } from "./expenseList";
import type { ExportTable } from "./exportFile";

type ExportExpense = ListExpense & { payment_method: string | null; notes: string | null };

export function expenseExportTable(rows: ExportExpense[], today: string): ExportTable {
  return {
    name: "Despesas",
    columns: [
      { header: "Descrição" },
      { header: "Categoria" },
      { header: "Turma" },
      { header: "Vencimento", kind: "date" },
      { header: "Valor", kind: "money" },
      { header: "Status" },
      { header: "Data de pagamento", kind: "date" },
      { header: "Forma de pagamento" },
      { header: "Recorrente" },
      { header: "Observações" },
    ],
    rows: rows.map((e) => [
      e.description,
      e.category?.name ?? "Sem categoria",
      e.className ?? "Escola toda",
      e.due_date,
      Number(e.amount) || 0,
      KIND_LABEL[expenseKind(e, today)],
      e.paid_date,
      e.payment_method,
      e.recurring_expense_id ? "Sim" : "Não",
      e.notes,
    ]),
  };
}
