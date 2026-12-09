import { describe, it, expect } from "vitest";
import { sortWorstFirst, statusFilterChips, filterByStatus, emptyFilterMessage, type OrderableClass } from "./classHealthOrder";

// Turmas fictícias.
const c = (name: string, status: OrderableClass["status"], defaultRate: number | null = null): OrderableClass => ({ name, status, defaultRate });

describe("ordem da mais crítica para a melhor", () => {
  it("status, depois maior inadimplência, depois nome; sem dados por último", () => {
    const out = sortWorstFirst([
      c("Turma 2", "excellent", 0),
      c("Turma 10", "critical", 12),
      c("Turma 1", "nodata"),
      c("Turma 3", "critical", 40),
      c("Turma 9", "warning", null),
      c("Turma 4", "warning", 20),
      c("Turma 5", "good", 8),
      c("Turma 11", "critical", 12),
    ]);
    expect(out.map((x) => x.name)).toEqual(["Turma 3", "Turma 10", "Turma 11", "Turma 4", "Turma 9", "Turma 5", "Turma 2", "Turma 1"]);
  });
  it("não altera a lista original", () => {
    const list = [c("B", "good"), c("A", "critical")];
    sortWorstFirst(list);
    expect(list.map((x) => x.name)).toEqual(["B", "A"]);
  });
});

describe("filtros", () => {
  const list = [c("A", "critical"), c("B", "critical"), c("C", "good"), c("D", "excellent")];
  it("chips com contagem na ordem de gravidade; os quatro status sempre, 'Sem dados' só se houver", () => {
    expect(statusFilterChips(list).map((x) => `${x.label} ${x.count}`)).toEqual(["Todas 4", "Críticas 2", "Atenção 0", "Bom 1", "Excelente 1"]);
    expect(statusFilterChips([...list, c("E", "nodata")]).at(-1)).toMatchObject({ label: "Sem dados", count: 1 });
  });
  it("filtra por status; 'Todas' devolve tudo", () => {
    expect(filterByStatus(list, "critical").map((x) => x.name)).toEqual(["A", "B"]);
    expect(filterByStatus(list, "all")).toHaveLength(4);
    expect(filterByStatus(list, "warning")).toEqual([]);
  });
  it("mensagem de filtro vazio", () => {
    expect(emptyFilterMessage("critical")).toBe("Nenhuma turma crítica neste mês.");
    expect(emptyFilterMessage("warning")).toBe("Nenhuma turma em atenção neste mês.");
  });
});
