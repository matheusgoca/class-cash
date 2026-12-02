import { describe, it, expect } from "vitest";
import { PAGE_SIZE, paginate, sortRows } from "./tableState";

const cols = [
  { key: "nome", sortValue: (r: { nome: string; v: number | null }) => r.nome },
  { key: "v", sortValue: (r: { nome: string; v: number | null }) => r.v },
];
const rows = [{ nome: "Élida", v: 10 }, { nome: "Bruno", v: null }, { nome: "ana", v: 2 }];

describe("sortRows", () => {
  it("texto em ordem pt-BR, sem separar acento e maiúscula", () => {
    expect(sortRows(rows, cols, { column: "nome", dir: "asc" }).map((r) => r.nome)).toEqual(["ana", "Bruno", "Élida"]);
  });
  it("número, com vazios sempre no fim", () => {
    expect(sortRows(rows, cols, { column: "v", dir: "asc" }).map((r) => r.v)).toEqual([2, 10, null]);
    expect(sortRows(rows, cols, { column: "v", dir: "desc" }).map((r) => r.v)).toEqual([10, 2, null]);
  });
  it("sem ordenação ou coluna desconhecida: mantém a ordem e não altera a lista original", () => {
    expect(sortRows(rows, cols, null)).toEqual(rows);
    expect(sortRows(rows, cols, { column: "x", dir: "asc" })).toEqual(rows);
    expect(rows[0].nome).toBe("Élida");
  });
});

describe("paginate", () => {
  const many = Array.from({ length: 65 }, (_, i) => i);
  it("30 por página", () => {
    expect(PAGE_SIZE).toBe(30);
    expect(paginate(many, 1)).toMatchObject({ page: 1, totalPages: 3, from: 1, to: 30, total: 65 });
    expect(paginate(many, 3).rows).toHaveLength(5);
  });
  it("página fora do intervalo é ajustada", () => {
    expect(paginate(many, 99).page).toBe(3);
    expect(paginate(many, 0).page).toBe(1);
    expect(paginate([], 4)).toMatchObject({ page: 1, totalPages: 1, from: 0, to: 0, total: 0 });
  });
});
