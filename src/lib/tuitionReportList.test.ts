import { describe, it, expect } from "vitest";
import { filterTuitionList, parseTuitionStatus, toTuitionListRows, tuitionListExportTable } from "./tuitionReportList";
import { CSV_BOM, toCsv, toWorkbook } from "./exportFile";
import type { ReportTuitionRow } from "./reportData";

const row = (o: Partial<ReportTuitionRow>): ReportTuitionRow => ({
  id: "t", student_id: "s", student_name: "Ana", class_id: "A", class_name: "1º Ano", amount: 100, final_amount: null,
  status: "pending", due_date: "2026-11-20", paid_date: null, description: "", payment_method: null, renegotiation_id: null, ...o,
});
const TODAY = "2026-11-15";

describe("lista de mensalidades dos Relatórios", () => {
  it("valor base e valor final: final_amount só existe na paga; sem ele vale o base", () => {
    const [paga, pendente] = toTuitionListRows([row({ id: "1", status: "paid", amount: 100, final_amount: 110, paid_date: "2026-11-06" }), row({ id: "2" })], TODAY);
    expect([paga.base, paga.final]).toEqual([100, 110]);
    expect([pendente.base, pendente.final]).toEqual([100, 100]);
  });

  it("pendente vencida vira Atrasada; cancelada vencida continua Cancelada", () => {
    const [vencida, cancelada, aVencer] = toTuitionListRows([
      row({ id: "1", due_date: "2026-11-05" }),
      row({ id: "2", due_date: "2026-11-05", status: "cancelled" }),
      row({ id: "3", due_date: "2026-11-30" }),
    ], TODAY);
    expect(vencida.status).toBe("overdue");
    expect(cancelada.status).toBe("cancelled");
    expect(aVencer.status).toBe("pending");
  });

  it("filtra por turma e por status", () => {
    const rows = toTuitionListRows([row({ id: "1" }), row({ id: "2", class_id: "B" }), row({ id: "3", status: "paid", paid_date: "2026-11-02" })], TODAY);
    expect(filterTuitionList(rows, { classId: "A" }).map((r) => r.id)).toEqual(["1", "3"]);
    expect(filterTuitionList(rows, { classId: "A", status: "paid" }).map((r) => r.id)).toEqual(["3"]);
    expect(parseTuitionStatus("paid")).toBe("paid");
    expect(parseTuitionStatus("xyz")).toBe("");
  });

  it("CSV da aba: BOM, ';', vírgula decimal, CRLF, datas dd/mm/aaaa, rótulos Paga/Atrasada/Cancelada e as 7 colunas", () => {
    const rows = toTuitionListRows([
      row({ id: "1", student_name: "Ana", status: "paid", amount: 100, final_amount: 110.5, due_date: "2026-11-05", paid_date: "2026-11-06" }),
      row({ id: "2", student_name: "Bia", due_date: "2026-11-05", amount: 1234.5 }),
      row({ id: "3", student_name: "Caio", due_date: "2026-11-05", status: "cancelled", class_id: null, class_name: null }),
    ], TODAY);
    const csv = toCsv(tuitionListExportTable(rows));
    expect(csv.startsWith(CSV_BOM)).toBe(true);
    const lines = csv.slice(1).split("\r\n");
    expect(lines[0]).toBe("Aluno;Turma;Vencimento;Valor base;Valor final;Status;Data de pagamento");
    expect(lines[1]).toBe("Ana;1º Ano;05/11/2026;100,00;110,50;Paga;06/11/2026");
    expect(lines[2]).toBe("Bia;1º Ano;05/11/2026;1234,50;1234,50;Atrasada;");
    expect(lines[3]).toBe("Caio;;05/11/2026;100,00;100,00;Cancelada;");
    expect(lines[4]).toBe("");
    expect(csv).not.toMatch(/(?<!\r)\n/);
  });

  it("nome começando com = + - @ sai com apóstrofo (CSV e Excel)", () => {
    const table = tuitionListExportTable(toTuitionListRows([row({ student_name: "=HYPERLINK(\"x\")" }), row({ student_name: "-2+3" })], TODAY));
    const csv = toCsv(table);
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).toContain("'-2+3");
    const sheet = toWorkbook([table]).Sheets["Mensalidades"];
    expect(sheet["A2"].v).toBe("'=HYPERLINK(\"x\")");
  });

  it("Excel: número e data reais nas colunas de valor e de data", () => {
    const table = tuitionListExportTable(toTuitionListRows([row({ status: "paid", final_amount: 90, paid_date: "2026-11-06" })], TODAY));
    const s = toWorkbook([table]).Sheets["Mensalidades"];
    expect([s["D2"].t, s["D2"].v, s["E2"].v]).toEqual(["n", 100, 90]);
    expect(s["C2"].t).toBe("n");
    expect(s["G2"].t).toBe("n");
  });
});
