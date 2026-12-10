// Exportação da aba Cobranças de Serviços: as linhas que a tela mostra (filtro e ordem, canceladas inclusive), todas as páginas.
import type { ExportTable } from "./exportFile";
import { chargeKind, KIND_LABEL, type ListCharge } from "./serviceList";

export function serviceExportTable(rows: ListCharge[], today: string): ExportTable {
  return {
    name: "Serviços",
    columns: [
      { header: "Aluno" },
      { header: "Serviço" },
      { header: "Vencimento", kind: "date" },
      { header: "Valor", kind: "money" },
      { header: "Status" },
      { header: "Data de pagamento", kind: "date" },
      { header: "Forma de pagamento" },
      { header: "Descrição da cobrança" },
    ],
    rows: rows.map((c) => [
      c.studentName,
      c.serviceName,
      c.due_date,
      Number(c.amount) || 0,
      KIND_LABEL[chargeKind(c, today)],
      c.paid_date,
      c.payment_method,
      c.description,
    ]),
  };
}
