import { describe, it, expect, vi, afterEach } from "vitest";
import { EDGE_DATES } from "../../scripts/test-dates-lib.mjs";
import { formatClassLevel, formatDate, formatDecimal, formatInteger, formatMoney, formatMonthLong, formatQuantity, tuitionStatusLabel } from "./format";
import { todaySaoPaulo } from "./dateUtils";

const sp = (s: string) => s.replace(/\u00a0/g, " ");

afterEach(() => vi.useRealTimers());

describe("números e dinheiro em pt-BR", () => {
  it("moeda", () => {
    expect(sp(formatMoney(1234.56))).toBe("R$ 1.234,56");
    expect(sp(formatMoney(Number.NaN))).toBe("R$ 0,00");
  });
  it("inteiro com milhar", () => {
    expect(formatInteger(2796)).toBe("2.796");
    expect(formatInteger(1234567)).toBe("1.234.567");
    expect(formatInteger(null)).toBe("—");
  });
  it("decimal com vírgula", () => {
    expect(formatDecimal(1.5)).toBe("1,5");
    expect(formatDecimal(2)).toBe("2,0");
    expect(formatDecimal(2.345, 2)).toBe("2,35");
    expect(formatDecimal(undefined)).toBe("—");
  });
  it("quantidade com unidade: singular de 1 até antes de 2", () => {
    expect(formatQuantity(1.5, "mês", "meses")).toBe("1,5 mês");
    expect(formatQuantity(1, "mês", "meses")).toBe("1 mês");
    expect(formatQuantity(0, "mês", "meses")).toBe("0 meses");
    expect(formatQuantity(2.5, "mês", "meses")).toBe("2,5 meses");
  });
});

describe("datas", () => {
  it("mês por extenso", () => {
    expect(formatMonthLong("2026-10")).toBe("Outubro de 2026");
    expect(formatMonthLong("2027-03")).toBe("Março de 2027");
  });
  it("dd/mm/aaaa sem passar por fuso", () => {
    expect(formatDate("2026-12-01")).toBe("01/12/2026");
    expect(formatDate("2028-02-29")).toBe("29/02/2028");
    expect(formatDate(null)).toBe("—");
    expect(formatDate("lixo")).toBe("—");
  });
  it.each(EDGE_DATES as string[])("na data de borda %s: instante vira o dia de São Paulo, e a data pura não muda", (iso) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(iso));
    const [y, m, d] = todaySaoPaulo().split("-");
    expect(formatDate(new Date().toISOString())).toBe(`${d}/${m}/${y}`);
    expect(formatDate(todaySaoPaulo())).toBe(`${d}/${m}/${y}`);
    expect(formatMonthLong(`${y}-${m}`)).toMatch(new RegExp(` de ${y}$`));
  });
});

describe("rótulos", () => {
  it("nível com acento", () => {
    expect(formatClassLevel("medio")).toBe("Médio");
    expect(formatClassLevel("fundamental")).toBe("Fundamental");
    expect(formatClassLevel("infantil")).toBe("Infantil");
    expect(formatClassLevel("")).toBe("—");
    expect(formatClassLevel(null)).toBe("—");
    expect(formatClassLevel("Técnico")).toBe("Técnico");
  });
  it("situação da mensalidade, com 'Cancelada'", () => {
    expect(["pending", "paid", "overdue", "cancelled"].map(tuitionStatusLabel)).toEqual(["Pendente", "Paga", "Atrasada", "Cancelada"]);
  });
});
