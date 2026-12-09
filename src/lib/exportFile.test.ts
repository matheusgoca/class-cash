import { describe, it, expect } from "vitest";
import * as XLSX from "xlsx";
import { CSV_BOM, excelSerial, exportFileName, formatExportDate, neutralizeFormula, toCsv, toWorkbook, type ExportTable } from "./exportFile";

const table: ExportTable = {
  name: "Teste",
  columns: [
    { header: "Aluno" },
    { header: "Valor base", kind: "money" },
    { header: "Quantidade", kind: "integer" },
    { header: "Taxa", kind: "percent" },
    { header: "Vencimento", kind: "date" },
    { header: "Situação" },
  ],
  rows: [
    ["Ana Souza", 1234.5, 3, 12.345, "2026-11-05", "Cancelada"],
    ["Bia; \"a\"", 0, 0, null, null, "Pago"],
  ],
};

describe("CSV padronizado", () => {
  const csv = toCsv(table);
  it("começa com BOM UTF-8, separa por ';' e termina linhas com CRLF", () => {
    expect(csv.startsWith(CSV_BOM)).toBe(true);
    const lines = csv.slice(1).split("\r\n");
    expect(lines).toHaveLength(4); // cabeçalho + 2 linhas + final vazio
    expect(lines[0]).toBe("Aluno;Valor base;Quantidade;Taxa;Vencimento;Situação");
    expect(csv).not.toMatch(/[^\r]\n/); // nenhum LF solto
  });
  it("decimal com vírgula, sem separador de milhar, com 2 casas no dinheiro", () => {
    expect(csv.split("\r\n")[1]).toBe("Ana Souza;1234,50;3;12,35;05/11/2026;Cancelada");
  });
  it("campo com ';' ou aspas vai entre aspas; vazio fica vazio; zero é 0", () => {
    expect(csv.split("\r\n")[2]).toBe('"Bia; ""a""";0,00;0;;;Pago');
  });
  it("só o cabeçalho quando não há linhas", () => {
    expect(toCsv({ ...table, rows: [] })).toBe(CSV_BOM + "Aluno;Valor base;Quantidade;Taxa;Vencimento;Situação\r\n");
  });
  it("Cancelada sai como Cancelada (nunca vira Atrasado)", () => {
    expect(csv).toContain("Cancelada");
    expect(csv).not.toContain("Atrasad");
  });
});

describe("proteção contra injeção de fórmula", () => {
  it.each(["=SOMA(A1)", "+1", "-1+1", "@cmd", "\tabc", "\rabc"])("texto %j recebe apóstrofo", (text) => {
    expect(neutralizeFormula(text)).toBe(`'${text}`);
  });
  it("texto comum não muda", () => {
    expect(neutralizeFormula("Turma A")).toBe("Turma A");
    expect(neutralizeFormula("1º Ano")).toBe("1º Ano");
  });
  it("vale no CSV e no cabeçalho, mas número negativo continua número", () => {
    const t: ExportTable = { name: "x", columns: [{ header: "=cabecalho" }, { header: "Valor", kind: "money" }], rows: [["=HYPERLINK(\"x\")", -10.5], ["-ola", 5]] };
    const lines = toCsv(t).slice(1).split("\r\n");
    expect(lines[0]).toBe("'=cabecalho;Valor");
    expect(lines[1]).toBe('"\'=HYPERLINK(""x"")";-10,50');
    expect(lines[2]).toBe("'-ola;5,00");
  });
  it("vale no Excel: a célula de texto guarda o apóstrofo", () => {
    const wb = toWorkbook([{ name: "x", columns: [{ header: "Nome" }], rows: [["=1+1"]] }]);
    expect(wb.Sheets.x.A2.v).toBe("'=1+1");
    expect(wb.Sheets.x.A2.t).toBe("s");
  });
});

describe("Excel com números e datas reais", () => {
  const wb = toWorkbook([table]);
  const sheet = wb.Sheets.Teste;
  it("número é número, com formato; data é número de série com formato de data", () => {
    expect(sheet.B2).toMatchObject({ t: "n", v: 1234.5, z: "#,##0.00" });
    expect(sheet.C2).toMatchObject({ t: "n", v: 3 });
    expect(sheet.E2).toMatchObject({ t: "n", v: excelSerial("2026-11-05"), z: "dd/mm/yyyy" });
    expect(sheet.A2).toMatchObject({ t: "s", v: "Ana Souza" });
  });
  it("sobrevive a gravar e ler o arquivo", () => {
    const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx", cellDates: false });
    const back = XLSX.read(buf, { type: "buffer" });
    expect(back.Sheets.Teste.B2.v).toBe(1234.5);
    expect(back.Sheets.Teste.B2.t).toBe("n");
    expect(back.Sheets.Teste.E2.t).toBe("n");
    expect(back.SheetNames).toEqual(["Teste"]);
  });
  it("célula vazia fica vazia e nome de planilha inválido é limpo", () => {
    expect(sheet.E3).toMatchObject({ t: "z" });
    const w = toWorkbook([{ name: "A/B:C?*[x]", columns: [{ header: "a" }], rows: [] }]);
    expect(w.SheetNames[0]).not.toMatch(/[:\\/?*[\]]/);
  });
});

describe("datas e nomes", () => {
  it("dd/mm/aaaa a partir de YYYY-MM-DD, sem depender de fuso", () => {
    expect(formatExportDate("2026-01-31")).toBe("31/01/2026");
    expect(formatExportDate("2028-02-29")).toBe("29/02/2028");
    expect(formatExportDate("qualquer")).toBe("qualquer");
  });
  it("número de série do Excel", () => {
    expect(excelSerial("1900-03-01")).toBe(61);
    expect(excelSerial("2026-11-05")).toBe(46331);
    expect(excelSerial("2026-02-31")).toBeNull();
    expect(excelSerial("x")).toBeNull();
  });
  it("nome do arquivo sem acento", () => {
    expect(exportFileName("Relatório Rentabilidade", "2026-11", "csv")).toBe("relatorio-rentabilidade-2026-11.csv");
    expect(exportFileName("Inadimplência", "2026-11", "xlsx", "1º Ano A")).toBe("inadimplencia-2026-11-1-ano-a.xlsx");
  });
});
