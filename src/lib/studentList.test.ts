import { describe, it, expect } from "vitest";
import {
  CONTRACT_CHIP, NO_CLASS, buildStudentRows, chipCounts, defaultOrder, lateLabel, listRows, noContractReason, parseChip, studentCards,
  type RawContract, type RawStudent,
} from "./studentList";
import { overdueByStudent } from "./tuitionList";

// Dados sintéticos; "hoje" fixo, passado como parâmetro (as funções são puras).
const TODAY = "2026-12-08";

const student = (id: string, over: Partial<RawStudent> = {}): RawStudent => ({ id, full_name: `Aluno ${id}`, email: null, phone: null, status: "active", ...over });
const contract = (id: string, studentId: string, over: Partial<RawContract> = {}): RawContract => ({
  id, student_id: studentId, status: "active", start_date: "2026-01-01", end_date: "2026-12-31", final_amount: 1000, monthly_amount: 1000, discount: 0, ...over,
});
const tuition = (id: string, studentId: string, due: string, amount: number, over: Record<string, unknown> = {}) => ({
  id, student_id: studentId, amount, final_amount: null, status: "pending", due_date: due, payment_method: null, renegotiation_id: null, ...over,
});

const build = (students: RawStudent[], contracts: RawContract[], tuitions: ReturnType<typeof tuition>[] = [], linked: Set<string> | null = new Set()) =>
  buildStudentRows({ students, contracts, tuitions, classOf: new Map(), linkedIds: linked, today: TODAY });

describe("situação financeira", () => {
  it("vigente pago: Em dia, com o valor final do contrato", () => {
    const [r] = build([student("a")], [contract("k", "a", { final_amount: 850.5 })]);
    expect(r.finance).toBe("em-dia");
    expect(r.monthly).toBe(850.5);
  });

  it("valor final ausente: calcula pelo valor mensal menos desconto (finalAmount de Contratos)", () => {
    const [r] = build([student("a")], [contract("k", "a", { final_amount: null, monthly_amount: "1000", discount: "10" })]);
    expect(r.monthly).toBe(900);
  });

  it("bolsa 100%: valor final 0", () => {
    const [r] = build([student("a")], [contract("k", "a", { final_amount: 0 })]);
    expect(r.finance).toBe("bolsa");
    expect(r.scholarship).toBe(true);
  });

  it("só contrato agendado: Sem contrato, motivo agendado, sem valor", () => {
    const [r] = build([student("a")], [contract("k", "a", { start_date: "2027-01-01", end_date: "2027-12-31" })]);
    expect(r.finance).toBe("sem-contrato");
    expect(r.reason).toBe("agendado");
    expect(r.monthly).toBeNull();
    expect(CONTRACT_CHIP[r.reason!]).toBe("agendados");
  });

  it("só contrato encerrado: motivo encerrado", () => {
    const [r] = build([student("a")], [contract("k", "a", { start_date: "2025-01-01", end_date: "2025-12-31" })]);
    expect(r.reason).toBe("encerrado");
    expect(r.hasAnyContract).toBe(true);
  });

  it("suspenso e cancelado: suspenso tem motivo próprio; só cancelado conta como sem contrato", () => {
    expect(noContractReason([contract("k", "a", { status: "suspended" })], TODAY)).toBe("suspenso");
    expect(noContractReason([contract("k", "a", { status: "cancelled" })], TODAY)).toBe("sem");
    expect(noContractReason([], TODAY)).toBe("sem");
  });

  it("atraso vence o resto: vigente com mensalidade vencida = Atrasada", () => {
    const [r] = build([student("a")], [contract("k", "a")], [tuition("t1", "a", "2026-11-10", 1000), tuition("t2", "a", "2026-12-10", 1000)]);
    expect(r.finance).toBe("atrasada");
    expect(r.overdue).toEqual({ count: 1, value: 1000, oldestDue: "2026-11-10", days: 28 });
  });

  it("inativo: situação '—' (inativo) e atraso fora da linha", () => {
    const [r] = build([student("a", { status: "inactive" })], [contract("k", "a")], [tuition("t1", "a", "2026-11-10", 1000)]);
    expect(r.finance).toBe("inativo");
    expect(r.overdue).toBeNull();
  });

  it("vínculos: sem conferência, ninguém fica liberado para excluir", () => {
    expect(build([student("a")], [], [], new Set())[0].hasHistory).toBe(false);
    expect(build([student("a")], [], [], new Set(["a"]))[0].hasHistory).toBe(true);
    expect(build([student("a")], [], [], null)[0].hasHistory).toBe(true);
  });
});

describe("cartões e chips", () => {
  const students = [
    student("a"), student("b"), student("c"), student("d"), student("e", { status: "inactive" }), student("f"),
  ];
  const contracts = [
    contract("ka", "a", { final_amount: 1000 }),
    contract("kb", "b", { final_amount: 500 }),
    contract("kc", "c", { final_amount: 0 }), // bolsa
    contract("kd", "d", { start_date: "2027-01-01", end_date: "2027-12-31" }), // só agendado
    contract("ke", "e", { final_amount: 700 }), // inativo
  ];
  const tuitions = [
    tuition("t1", "a", "2026-10-10", 1000),
    tuition("t2", "a", "2026-11-10", 1000),
    tuition("t3", "b", "2026-12-07", 500), // venceu ontem
    tuition("t4", "b", "2026-12-08", 500), // vence hoje: ainda não está atrasada
    tuition("t5", "e", "2026-11-10", 700), // inativo com atraso
    tuition("t6", "c", "2026-11-10", 0, { payment_method: "bolsa" }), // bolsa não atrasa
  ];
  const rows = build(students, contracts, tuitions);
  const cards = studentCards(rows);

  it("identidades: ativos = com vigente + sem vigente; ativos + inativos = todos", () => {
    expect(cards.active).toBe(5);
    expect(cards.inactive).toBe(1);
    expect(cards.withContract + cards.withoutContract).toBe(cards.active);
    expect(cards.active + cards.inactive).toBe(rows.length);
    expect(cards.withoutContract).toBe(2); // d (só agendado) e f (nenhum)
  });

  it("média sem bolsa: só os vigentes pagantes de alunos ativos", () => {
    expect(cards.averageMonthly).toBe(750);
    expect(cards.averageBase).toBe(2);
  });

  it("Em atraso: alunos ativos, valor e % (inativo com atraso fica fora)", () => {
    expect(cards.overdueStudents).toBe(2);
    expect(cards.overdueValue).toBe(2500);
    expect(cards.overduePct).toBe(40);
  });

  it("Em atraso igual ao total da aba Em atraso de Mensalidades, menos o atraso de inativos", () => {
    const all = overdueByStudent(tuitions.map((t) => ({ ...t, student_name: "", class_id: null, class_name: null })), TODAY);
    const mensalidades = all.reduce((s, o) => s + o.value, 0);
    const inativos = all.filter((o) => o.studentId === "e").reduce((s, o) => s + o.value, 0);
    expect(cards.overdueValue).toBe(mensalidades - inativos);
    // Sem inativo em atraso, os dois números são iguais.
    const semInativo = studentCards(build(students.filter((s) => s.id !== "e"), contracts, tuitions));
    expect(semInativo.overdueValue).toBe(mensalidades - inativos);
    expect(semInativo.overdueValue).toBe(all.filter((o) => o.studentId !== "e").reduce((s, o) => s + o.value, 0));
  });

  it("contagem dos chips bate com a lista de cada chip", () => {
    const counts = chipCounts(rows);
    expect(counts).toEqual({ ativos: 5, "em-atraso": 2, bolsa: 1, "sem-contrato": 2, inativos: 1 });
    for (const chip of Object.keys(counts) as (keyof typeof counts)[]) expect(listRows(rows, chip, "", "").length).toBe(counts[chip]);
  });

  it("ordem padrão: em atraso primeiro, mais dias no topo, depois nome", () => {
    expect(defaultOrder(listRows(rows, "ativos", "", "")).map((r) => r.id)).toEqual(["a", "b", "c", "d", "f"]);
  });

  it("chip desconhecido cai no padrão Ativos", () => {
    expect(parseChip(undefined)).toBe("ativos");
    expect(parseChip("qualquer")).toBe("ativos");
    expect(parseChip("inativos")).toBe("inativos");
  });
});

describe("busca e turma", () => {
  const rows = buildStudentRows({
    students: [student("a", { full_name: "Ana Souza" }), student("b", { full_name: "Bruno Lima" })],
    contracts: [], tuitions: [], classOf: new Map([["a", { id: "c1", name: "5º A" }]]), linkedIds: new Set(), today: TODAY,
  });
  it("busca por nome sem diferenciar maiúsculas", () => {
    expect(listRows(rows, "ativos", "ana", "").map((r) => r.id)).toEqual(["a"]);
  });
  it("turma e Sem turma", () => {
    expect(listRows(rows, "ativos", "", "c1").map((r) => r.id)).toEqual(["a"]);
    expect(listRows(rows, "ativos", "", NO_CLASS).map((r) => r.id)).toEqual(["b"]);
  });
  it("cartão de turmas conta só turmas com aluno ativo", () => {
    expect(studentCards(rows).classes).toBe(1);
  });
});

describe("há N dias", () => {
  it("vencida ontem: há 1 dia", () => expect(lateLabel("2026-12-07", TODAY)).toBe("há 1 dia"));
  it("vencida há 28 dias", () => expect(lateLabel("2026-11-10", TODAY)).toBe("há 28 dias"));
  it("vence hoje ou amanhã não entra no atraso", () => {
    const [r] = build([student("a")], [contract("k", "a")], [tuition("t1", "a", TODAY, 100), tuition("t2", "a", "2026-12-09", 100)]);
    expect(r.overdue).toBeNull();
    expect(r.finance).toBe("em-dia");
  });
});
