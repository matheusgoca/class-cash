import { describe, it, expect, vi, afterEach } from "vitest";
import { fetchAllRows, checkRowCap, IncompleteDataError, SUPABASE_PAGE_SIZE, isIncompleteDataError } from "./fetchAllRows";
import { createFakePostgrest } from "./fakePostgrest";

const ids = (n: number, prefix = "r") => Array.from({ length: n }, (_, i) => `${prefix}${String(i).padStart(5, "0")}`);
const rows = (n: number) => ids(n).map((id, i) => ({ id, school_id: "s1", amount: i + 1, due_date: `2026-${String((i % 12) + 1).padStart(2, "0")}-05` }));

afterEach(() => vi.restoreAllMocks());

describe("fetchAllRows", () => {
  it("2.500 linhas em páginas de 1.000: contagem e soma corretas", async () => {
    const fake = createFakePostgrest({ tuitions: rows(2500) });
    const got = await fetchAllRows<{ id: string; amount: number }>(
      () => fake.client.from("tuitions").select("id, amount").eq("school_id", "s1"),
      { label: "mensalidades" },
    );
    expect(got).toHaveLength(2500);
    expect(got.reduce((s, r) => s + r.amount, 0)).toBe((2500 * 2501) / 2);
    const ranges = fake.calls.map((c) => c.range);
    expect(ranges).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
  });

  it("ordem estável por id: sem duplicar nem pular linha, mesmo com a tabela embaralhada", async () => {
    const shuffled = rows(2500).sort(() => Math.random() - 0.5);
    const fake = createFakePostgrest({ tuitions: shuffled });
    const got = await fetchAllRows<{ id: string }>(() => fake.client.from("tuitions").select("id"), { label: "t" });
    const seen = got.map((r) => r.id);
    expect(new Set(seen).size).toBe(2500);
    expect(seen).toEqual(ids(2500));
    for (const c of fake.calls) expect(c.orders).toEqual([{ column: "id", ascending: true }]);
  });

  it("ordem pedida é mantida, com id como desempate", async () => {
    const data = rows(1500).map((r, i) => ({ ...r, due_date: i % 2 ? "2026-01-01" : "2026-02-01" }));
    const fake = createFakePostgrest({ tuitions: data });
    const got = await fetchAllRows<{ id: string; due_date: string }>(() => fake.client.from("tuitions").select("*"), {
      label: "t",
      order: [{ column: "due_date", ascending: false }],
    });
    expect(fake.calls[0].orders).toEqual([
      { column: "due_date", ascending: false },
      { column: "id", ascending: true },
    ]);
    expect(got).toHaveLength(1500);
    expect(got[0].due_date).toBe("2026-02-01");
    expect(got[1499].due_date).toBe("2026-01-01");
    expect(new Set(got.map((r) => r.id)).size).toBe(1500);
  });

  it("quantidade múltipla exata do tamanho da página (2.000): busca tudo e para", async () => {
    const fake = createFakePostgrest({ t: rows(2000) });
    const got = await fetchAllRows(() => fake.client.from("t").select("*"), { label: "t" });
    expect(got).toHaveLength(2000);
    expect(fake.calls.length).toBe(3); // 1000 + 1000 + página vazia
  });

  it("tabela pequena: tudo numa página", async () => {
    const fake = createFakePostgrest({ t: rows(37) });
    const got = await fetchAllRows(() => fake.client.from("t").select("*"), { label: "t" });
    expect(got).toHaveLength(37);
  });

  it("servidor com limite menor que a página (500): continua até o fim, sem perder linhas", async () => {
    const fake = createFakePostgrest({ t: rows(1730) }, { maxRows: 500 });
    const got = await fetchAllRows<{ id: string }>(() => fake.client.from("t").select("*"), { label: "t" });
    expect(got).toHaveLength(1730);
    expect(new Set(got.map((r) => r.id)).size).toBe(1730);
  });

  it("aplica os filtros em todas as páginas", async () => {
    const data = [...rows(1800), ...ids(900, "x").map((id) => ({ id, school_id: "s2", amount: 1 }))];
    const fake = createFakePostgrest({ t: data });
    const got = await fetchAllRows(() => fake.client.from("t").select("*").eq("school_id", "s1"), { label: "t" });
    expect(got).toHaveLength(1800);
  });

  it("erro na segunda página: propaga o erro original (não devolve parcial)", async () => {
    const fake = createFakePostgrest({ t: rows(2500) });
    const boom = { code: "57014", message: "canceling statement due to statement timeout" };
    fake.failOn("t", 1000, boom);
    await expect(fetchAllRows(() => fake.client.from("t").select("*"), { label: "t" })).rejects.toBe(boom);
  });

  it("acima do teto de segurança: falha explícita com IncompleteDataError", async () => {
    const fake = createFakePostgrest({ t: rows(2500) });
    const p = fetchAllRows(() => fake.client.from("t").select("*"), { label: "mensalidades", maxRows: 2000 });
    await expect(p).rejects.toBeInstanceOf(IncompleteDataError);
    await expect(p).rejects.toMatchObject({ label: "mensalidades" });
  });

  it("no teto exato (sem linha a mais) não falha", async () => {
    const fake = createFakePostgrest({ t: rows(2000) });
    const got = await fetchAllRows(() => fake.client.from("t").select("*"), { label: "t", maxRows: 2000 });
    expect(got).toHaveLength(2000);
  });
});

describe("checkRowCap (guarda de resposta única no limite)", () => {
  it("resposta com exatamente o limite: avisa no console e devolve true", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(checkRowCap("turmas", rows(SUPABASE_PAGE_SIZE))).toBe(true);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toMatch(/dados incompletos/i);
  });

  it("abaixo do limite ou vazia: false e sem aviso", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(checkRowCap("turmas", rows(999))).toBe(false);
    expect(checkRowCap("turmas", null)).toBe(false);
    // mais linhas que o limite presumido: o servidor tem limite maior, então a resposta não foi cortada
    expect(checkRowCap("turmas", rows(SUPABASE_PAGE_SIZE + 1))).toBe(false);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe("isIncompleteDataError", () => {
  it("reconhece o erro do helper e nada mais", () => {
    expect(isIncompleteDataError(new IncompleteDataError("x", 10))).toBe(true);
    expect(isIncompleteDataError(new Error("x"))).toBe(false);
    expect(isIncompleteDataError(null)).toBe(false);
  });
});
