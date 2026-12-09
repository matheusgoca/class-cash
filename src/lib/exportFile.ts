// Exportação de tabelas (CSV e Excel) padronizada. Uma tabela por arquivo (CSV) ou por planilha (Excel).
//  - CSV para Excel em português: separador ";", decimal com vírgula, BOM UTF-8, quebra de linha CRLF, datas dd/mm/aaaa.
//  - Excel: números e datas REAIS (célula numérica com formato), não texto.
//  - Proteção contra injeção de fórmula: texto que começa com = + - @ (ou TAB/CR) recebe um apóstrofo na frente, nos dois formatos.
// Os valores já vêm das funções únicas de cada tela; aqui só se formata. Datas entram como 'YYYY-MM-DD' (sem fuso).
import * as XLSX from "xlsx";

export type ColumnKind = "text" | "money" | "integer" | "percent" | "date";
export type CellValue = string | number | null | undefined;

export interface ExportColumn {
  header: string;
  kind?: ColumnKind;
}

export interface ExportTable {
  /** Nome da planilha (Excel); no máximo 31 caracteres, sem : \ / ? * [ ]. */
  name: string;
  columns: ExportColumn[];
  rows: CellValue[][];
}

export const CSV_BOM = "﻿";
const FORMULA_START = /^[=+\-@\t\r]/;

/** Texto que o Excel interpretaria como fórmula ganha um apóstrofo na frente. */
export function neutralizeFormula(text: string): string {
  return FORMULA_START.test(text) ? `'${text}` : text;
}

const isNumber = (v: CellValue): v is number => typeof v === "number" && Number.isFinite(v);
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** 'YYYY-MM-DD' → 'dd/mm/aaaa'. Valor fora do formato volta como veio (texto). */
export function formatExportDate(value: string): string {
  const m = DATE_RE.exec(value);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : value;
}

/** Número de série do Excel (dias desde 30/12/1899) para 'YYYY-MM-DD'; null se não for uma data válida. */
export function excelSerial(value: string): number | null {
  const m = DATE_RE.exec(value);
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (Number.isNaN(ms) || new Date(ms).getUTCDate() !== Number(m[3])) return null;
  return Math.round((ms - Date.UTC(1899, 11, 30)) / 86400000);
}

const DIGITS: Record<ColumnKind, number | null> = { text: null, money: 2, integer: 0, percent: 2, date: null };

function csvNumber(v: number, kind: ColumnKind): string {
  const digits = DIGITS[kind] ?? 2;
  return v.toLocaleString("pt-BR", { useGrouping: false, minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function csvCell(v: CellValue, kind: ColumnKind): string {
  if (v === null || v === undefined || v === "") return "";
  let text: string;
  if (isNumber(v)) text = csvNumber(v, kind === "text" || kind === "date" ? "money" : kind);
  else if (kind === "date") text = formatExportDate(String(v));
  else text = neutralizeFormula(String(v));
  return /[;"\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** CSV de uma tabela: BOM, ";" e CRLF. Linha de cabeçalho sempre presente. */
export function toCsv(table: ExportTable): string {
  const header = table.columns.map((c) => csvCell(c.header, "text")).join(";");
  const body = table.rows.map((row) => table.columns.map((c, i) => csvCell(row[i], c.kind ?? "text")).join(";"));
  return CSV_BOM + [header, ...body].join("\r\n") + "\r\n";
}

const NUMBER_FORMAT: Record<ColumnKind, string | undefined> = {
  text: undefined,
  money: "#,##0.00",
  integer: "0",
  percent: '0.00"%"',
  date: "dd/mm/yyyy",
};

function sheetCell(v: CellValue, kind: ColumnKind): XLSX.CellObject {
  if (v === null || v === undefined || v === "") return { t: "z" };
  if (isNumber(v)) return { t: "n", v, z: NUMBER_FORMAT[kind === "text" || kind === "date" ? "money" : kind] };
  if (kind === "date") {
    const serial = excelSerial(String(v));
    if (serial !== null) return { t: "n", v: serial, z: NUMBER_FORMAT.date };
  }
  return { t: "s", v: neutralizeFormula(String(v)) };
}

/** Planilha de uma tabela, com números e datas reais. */
export function toSheet(table: ExportTable): XLSX.WorkSheet {
  const header = table.columns.map((c) => ({ t: "s", v: neutralizeFormula(c.header) }) as XLSX.CellObject);
  const rows = table.rows.map((row) => table.columns.map((c, i) => sheetCell(row[i], c.kind ?? "text")));
  const sheet = XLSX.utils.aoa_to_sheet([header, ...rows] as never);
  sheet["!cols"] = table.columns.map((c, i) => ({
    wch: Math.min(48, Math.max(c.header.length + 2, ...table.rows.map((r) => String(r[i] ?? "").length + 2), 10)),
  }));
  return sheet;
}

const safeSheetName = (name: string) => name.replace(/[:\\/?*[\]]/g, " ").slice(0, 31) || "Planilha";

export function toWorkbook(tables: ExportTable[]): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  for (const t of tables) XLSX.utils.book_append_sheet(wb, toSheet(t), safeSheetName(t.name));
  return wb;
}

function saveBlob(blob: Blob, fileName: string) {
  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = fileName;
  link.style.visibility = "hidden";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function downloadCsv(fileName: string, table: ExportTable) {
  saveBlob(new Blob([toCsv(table)], { type: "text/csv;charset=utf-8;" }), fileName);
}

export function downloadXlsx(fileName: string, tables: ExportTable[]) {
  XLSX.writeFile(toWorkbook(tables), fileName);
}

/** Nome de arquivo sem acento e sem caracteres especiais: "relatorio-rentabilidade-2026-11.csv". */
export function exportFileName(base: string, month: string, ext: "csv" | "xlsx", suffix = ""): string {
  const clean = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return [clean(base), month, clean(suffix)].filter(Boolean).join("-") + `.${ext}`;
}
