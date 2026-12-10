import { describe, it, expect } from "vitest";
import { computeClassHealthMetrics } from "./classHealth";
import {
  buildClassRows, classCards, classChips, defaultOrder, listRows, parseStatusFilter, SORT_VALUES, type RawClass,
} from "./classList";
import { sortRows } from "./tableState";

// Turmas fictícias. Dezembro de 2026 (month 11, 0-indexado).
const cls = (id: string, name: string, max: number | null, teachers: [string, string][] = []): RawClass => ({
  id, name, color: null, max_capacity: max, monthly_fee: 500,
  class_teachers: teachers.map(([tid, tname]) => ({ teacher_id: tid, teachers: { id: tid, full_name: tname } })),
});
const enroll = (classId: string, n: number) => {
  const students = Array.from({ length: n }, (_, i) => ({ id: `${classId}-${i}`, status: "active" }));
  return { students, enrollments: students.map((s) => ({ student_id: s.id, class_id: classId })) };
};
function build(spec: { c: RawClass; active: number; rate?: number | null }[], extra: { students?: { id: string; status: string }[] } = {}) {
  const parts = spec.map((s) => enroll(s.c.id, s.active));
  return buildClassRows({
    classes: spec.map((s) => s.c),
    students: [...parts.flatMap((p) => p.students), ...(extra.students ?? [])],
    enrollments: parts.flatMap((p) => p.enrollments),
    defaultRateByClass: Object.fromEntries(spec.map((s) => [s.c.id, s.rate ?? null])), oldOverdueStudentsByClass: {},
    year: 2026,
    month: 11,
  });
}

const SPEC = [
  { c: cls("a", "Turma A", 10, [["t1", "Ana"]]), active: 9 }, // 90% → Excelente
  { c: cls("b", "Turma B", 10), active: 2 }, // 20% → Crítico, sem professor
  { c: cls("c", "Turma C", null), active: 3 }, // sem capacidade, sem cobrança → Sem dados
  { c: cls("d", "Turma D", 0), active: 15, rate: 20 }, // capacidade 0 = sem capacidade; inadimplência 20% → Atenção
  { c: cls("e", "Turma E", 10, [["t2", "Bia"], ["t1", "Ana"]]), active: 7 }, // 70% → Bom, dois professores
  { c: cls("f", "Turma F", 10), active: 12 }, // 120% → acima da capacidade (nível Excelente)
];

describe("ocupação com e sem capacidade", () => {
  const rows = build(SPEC);
  const by = (id: string) => rows.find((r) => r.id === id)!;

  it("com capacidade: porcentagem sem teto; acima de 100% marca overCapacity", () => {
    expect(by("a").occupancyPct).toBeCloseTo(90);
    expect(by("f").occupancyPct).toBeCloseTo(120);
    expect(by("f").overCapacity).toBe(true);
    expect(by("a").overCapacity).toBe(false);
  });

  it("capacidade vazia (null) ou zero: sem capacidade, sem ocupação e sem alerta de excesso", () => {
    for (const id of ["c", "d"]) {
      expect(by(id).capacity).toBeNull();
      expect(by(id).occupancyPct).toBeNull();
      expect(by(id).overCapacity).toBe(false);
    }
    expect(by("d").activeStudents).toBe(15);
  });

  it("só alunos ativos entram na conta", () => {
    const part = enroll("x", 4);
    const inactive = [{ id: "i1", status: "inactive" }];
    const r = buildClassRows({
      classes: [cls("x", "X", 10)],
      students: [...part.students, ...inactive],
      enrollments: [...part.enrollments, { student_id: "i1", class_id: "x" }],
      defaultRateByClass: {}, oldOverdueStudentsByClass: {}, year: 2026, month: 11,
    });
    expect(r[0].activeStudents).toBe(4);
  });
});

describe("saúde igual à do Dashboard", () => {
  it("o status de cada turma é o de computeClassHealthMetrics, a função do card do Dashboard", () => {
    const parts = SPEC.map((s) => enroll(s.c.id, s.active));
    const students = parts.flatMap((p) => p.students);
    const enrollments = parts.flatMap((p) => p.enrollments);
    const defaultRateByClass = Object.fromEntries(SPEC.map((s) => [s.c.id, s.rate ?? null]));
    const dashboard = computeClassHealthMetrics({
      classes: SPEC.map((s) => ({ id: s.c.id, max_capacity: s.c.max_capacity, monthly_fee: 500 })),
      students, enrollments, receivedByClass: { a: 123 }, defaultRateByClass, oldOverdueStudentsByClass: {}, year: 2026, month: 11,
      // com contratos em vigor: o status não pode mudar por causa deles
      contracts: students.slice(0, 5).map((s, i) => ({ student_id: s.id, class_id: SPEC[0].c.id, status: "active", start_date: "2026-01-01", end_date: "2026-12-31", final_amount: 100 + i })),
    });
    const rows = build(SPEC);
    for (const r of rows) {
      expect(r.status).toBe(dashboard[r.id].status);
      expect(r.occupancyPct).toBe(dashboard[r.id].occupancyPct);
      expect(r.defaultRate).toBe(dashboard[r.id].defaultRate);
    }
    expect(rows.map((r) => r.status)).toEqual(["excellent", "critical", "nodata", "warning", "good", "excellent"]);
  });

  it("sem capacidade, a inadimplência ainda decide a saúde", () => {
    const [r] = build([{ c: cls("z", "Z", null), active: 4, rate: 35 }]);
    expect(r.status).toBe("critical");
  });
});

describe("cartões", () => {
  const rows = build(SPEC);
  it("total, ocupação média só das turmas com capacidade, críticas e sem capacidade", () => {
    const c = classCards(rows);
    expect(c.total).toBe(6);
    expect(c.withCapacity).toBe(4);
    expect(c.noCapacity).toBe(2);
    expect(c.critical).toBe(1);
    // alunos ativos ÷ vagas, só de A, B, E e F: (9 + 2 + 7 + 12) ÷ 40 = 75%; C e D (3 e 15 alunos) ficam de fora
    expect(c.averageOccupancy).toBeCloseTo(75);
  });

  it("nenhuma turma com capacidade: média nula (nunca 0%)", () => {
    const c = classCards(build([{ c: cls("c", "C", null), active: 3 }, { c: cls("d", "D", 0), active: 1 }]));
    expect(c.averageOccupancy).toBeNull();
    expect(c.withCapacity).toBe(0);
    expect(c.noCapacity).toBe(2);
  });

  it("sem turmas: tudo zerado e média nula", () => {
    expect(classCards([])).toEqual({ total: 0, averageOccupancy: null, withCapacity: 0, critical: 0, noCapacity: 0 });
  });
});

describe("chips: Todas = soma dos status", () => {
  it("a soma dos cinco status fecha com Todas", () => {
    const chips = classChips(build(SPEC));
    const total = chips.find((c) => c.value === "all")!.count;
    const sum = chips.filter((c) => c.value !== "all").reduce((s, c) => s + c.count, 0);
    expect(total).toBe(6);
    expect(sum).toBe(total);
    expect(chips.map((c) => `${c.value}:${c.count}`)).toEqual(["all:6", "critical:1", "warning:1", "good:1", "excellent:2", "nodata:1"]);
  });

  it("Excelente e Sem dados só aparecem quando há turma; Crítico, Atenção e Bom sempre", () => {
    const rows = build([{ c: cls("b", "B", 10), active: 2 }]);
    expect(classChips(rows).map((c) => c.value)).toEqual(["all", "critical", "warning", "good"]);
    expect(classChips([]).map((c) => `${c.value}:${c.count}`)).toEqual(["all:0", "critical:0", "warning:0", "good:0"]);
  });

  it("'Sem capacidade definida' é filtro à parte: cruza com a saúde e não entra na soma", () => {
    const rows = build(SPEC);
    expect(listRows(rows, { status: "all", noCapacity: true, search: "" }).map((r) => r.id)).toEqual(["c", "d"]);
    expect(listRows(rows, { status: "warning", noCapacity: true, search: "" }).map((r) => r.id)).toEqual(["d"]);
    expect(listRows(rows, { status: "critical", noCapacity: true, search: "" })).toEqual([]);
  });
});

describe("professores", () => {
  const rows = build(SPEC);
  it("turma sem professor: lista vazia", () => {
    expect(rows.find((r) => r.id === "b")!.teachers).toEqual([]);
  });
  it("vários professores, em ordem alfabética e sem repetir", () => {
    const e = rows.find((r) => r.id === "e")!;
    expect(e.teachers.map((t) => t.name)).toEqual(["Ana", "Bia"]);
    const dup = buildClassRows({
      classes: [cls("q", "Q", 10, [["t1", "Ana"], ["t1", "Ana"]])],
      students: [], enrollments: [], defaultRateByClass: {}, oldOverdueStudentsByClass: {}, year: 2026, month: 11,
    });
    expect(dup[0].teachers).toHaveLength(1);
  });
  it("a busca acha pelo nome da turma ou do professor, sem acento nem caixa", () => {
    expect(listRows(rows, { status: "all", noCapacity: false, search: "turma b" }).map((r) => r.id)).toEqual(["b"]);
    expect(listRows(rows, { status: "all", noCapacity: false, search: "BIA" }).map((r) => r.id)).toEqual(["e"]);
    expect(listRows(rows, { status: "all", noCapacity: false, search: "ana" }).map((r) => r.id)).toEqual(["a", "e"]);
  });
});

describe("ordem e URL", () => {
  const rows = build(SPEC);
  it("ordem padrão: da mais crítica para a melhor", () => {
    expect(defaultOrder(rows).map((r) => r.status)).toEqual(["critical", "warning", "good", "excellent", "excellent", "nodata"]);
  });
  it("ordenar por Alunos/vagas deixa as turmas sem capacidade no fim, nas duas direções", () => {
    const cols = Object.entries(SORT_VALUES).map(([key, sortValue]) => ({ key, sortValue }));
    const asc = sortRows(rows, cols, { column: "alunos", dir: "asc" }).map((r) => r.id);
    const desc = sortRows(rows, cols, { column: "alunos", dir: "desc" }).map((r) => r.id);
    expect(asc.slice(-2).sort()).toEqual(["c", "d"]);
    expect(desc.slice(-2).sort()).toEqual(["c", "d"]);
    expect(asc[0]).toBe("b");
    expect(desc[0]).toBe("f");
  });
  it("parseStatusFilter ignora valor desconhecido da URL", () => {
    expect(parseStatusFilter("critical")).toBe("critical");
    expect(parseStatusFilter("lixo")).toBe("all");
    expect(parseStatusFilter(undefined)).toBe("all");
  });
});
