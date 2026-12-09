import { describe, it, expect } from "vitest";
import {
  DELETE_BLOCK_CLASSES_INACTIVE, DELETE_BLOCK_PAYROLL_INACTIVE, buildTeacherRows, chipCounts, deleteBlockReason, listRows, parseChip, teacherCards, topTeacher, DELETE_BLOCK_CLASSES, DELETE_BLOCK_PAYROLL,
  type RawTeacher, type TeacherClassLink,
} from "./teacherList";

// Hoje fixo (São Paulo): 08/12/2026. Escola fictícia.
const TODAY = "2026-12-08";
const t = (id: string, name: string, o: Partial<RawTeacher> = {}): RawTeacher => ({
  id, full_name: name, email: `${id}@exemplo.test`, phone: null, salary: 1000, status: "active", inactive_since: null, created_at: "2026-01-10T12:00:00Z", ...o,
});
const link = (teacher: string, cls: string): TeacherClassLink => ({ teacher_id: teacher, classes: { id: cls, name: `Turma ${cls}` } });
const build = (teachers: RawTeacher[], links: TeacherClassLink[] = []) => buildTeacherRows({ teachers, links, today: TODAY });

describe("Professores: cartões", () => {
  const teachers = [t("a", "Ana", { salary: 3000 }), t("b", "Bia", { salary: 2000 }), t("c", "Caio", { salary: 1500.5 }), t("d", "Dora", { salary: 9000, status: "inactive", inactive_since: "2026-11-20" })];

  it("folha mensal soma só os ativos (inativo fora) e conta os ativos", () => {
    const cards = teacherCards(build(teachers), 10);
    expect(cards.payroll).toBe(6500.5);
    expect(cards.active).toBe(3);
  });

  it("custo por aluno = folha ÷ alunos ativos", () => {
    expect(teacherCards(build(teachers), 13).costPerStudent).toBeCloseTo(6500.5 / 13, 10);
    expect(teacherCards(build(teachers), 5).costPerStudent).toBeCloseTo(1300.1, 10);
  });

  it("sem alunos ativos (zero) ou contagem indisponível: nulo, nunca divisão por zero", () => {
    expect(teacherCards(build(teachers), 0).costPerStudent).toBeNull();
    expect(teacherCards(build(teachers), null).costPerStudent).toBeNull();
    expect(teacherCards(build([]), 0).costPerStudent).toBeNull();
  });

  it("professor com mais turmas: um só mostra nome e quantidade", () => {
    const rows = build(teachers, [link("a", "1"), link("a", "2"), link("a", "3"), link("b", "1")]);
    expect(topTeacher(rows)).toEqual({ kind: "single", name: "Ana", classes: 3 });
  });

  it("empate nas turmas não escolhe ninguém: mostra quantos professores empatam e com quantas turmas", () => {
    const rows = build(teachers, [link("a", "1"), link("a", "2"), link("b", "1"), link("b", "3"), link("c", "1")]);
    expect(topTeacher(rows)).toEqual({ kind: "tie", teachers: 2, classes: 2 });
  });

  it("sem nenhuma turma cadastrada: nenhum destaque; inativo não disputa", () => {
    expect(topTeacher(build(teachers))).toEqual({ kind: "none" });
    expect(topTeacher(build(teachers, [link("d", "1"), link("d", "2")]))).toEqual({ kind: "none" });
  });

  it("turma repetida para o mesmo professor conta uma vez", () => {
    const rows = build(teachers, [link("a", "1"), link("a", "1")]);
    expect(rows.find((r) => r.id === "a")!.classes).toHaveLength(1);
  });

  it("sem turma: só ativos sem vínculo (inativo sem turma não entra)", () => {
    const rows = build(teachers, [link("a", "1")]);
    expect(teacherCards(rows, 1).noClass).toBe(2); // Bia e Caio; Dora (inativa) não conta
    expect(rows.find((r) => r.id === "d")!.noClass).toBe(false);
  });
});

describe("Professores: chips, busca e identidade", () => {
  const teachers = [t("a", "Ana"), t("b", "Bia", { specialization: "Matemática" }), t("c", "Caio", { status: "inactive" }), t("d", "Dora")];
  const rows = build(teachers, [link("a", "1"), link("c", "1")]);

  it("Todos = Ativos + Inativos; Sem turma é subconjunto dos ativos", () => {
    const counts = chipCounts(rows);
    expect(counts).toEqual({ todos: 4, ativos: 3, inativos: 1, "sem-turma": 2 });
    expect(counts.todos).toBe(counts.ativos + counts.inativos);
    expect(counts["sem-turma"]).toBeLessThanOrEqual(counts.ativos);
  });

  it("cada chip filtra a lista com a mesma contagem do chip", () => {
    for (const chip of ["todos", "ativos", "inativos", "sem-turma"] as const) {
      expect(listRows(rows, chip, "")).toHaveLength(chipCounts(rows)[chip]);
    }
    expect(listRows(rows, "sem-turma", "").map((r) => r.name)).toEqual(["Bia", "Dora"]);
  });

  it("busca ignora acento e caixa e olha nome, e-mail e especialização", () => {
    expect(listRows(rows, "todos", "matematica").map((r) => r.name)).toEqual(["Bia"]);
    expect(listRows(rows, "todos", "DORA").map((r) => r.name)).toEqual(["Dora"]);
    expect(listRows(rows, "todos", "c@exemplo").map((r) => r.name)).toEqual(["Caio"]);
    expect(listRows(rows, "ativos", "caio")).toHaveLength(0);
  });

  it("chip desconhecido na URL volta ao padrão", () => {
    expect(parseChip("lixo")).toBe("todos");
    expect(parseChip("sem-turma")).toBe("sem-turma");
    expect(parseChip(undefined)).toBe("todos");
  });
});

describe("Professores: quando a exclusão fica bloqueada", () => {
  it("turma bloqueia", () => {
    expect(deleteBlockReason({ created_at: "2026-12-02T12:00:00Z" }, 1, TODAY)).toBe(DELETE_BLOCK_CLASSES);
  });
  it("saída com data (histórico de folha) bloqueia", () => {
    expect(deleteBlockReason({ created_at: "2026-12-02T12:00:00Z", inactive_since: "2026-12-05" }, 0, TODAY)).toBe(DELETE_BLOCK_PAYROLL);
  });
  it("cadastrado antes do mês atual bloqueia (já entrou em folhas passadas)", () => {
    expect(deleteBlockReason({ created_at: "2026-11-30T12:00:00Z" }, 0, TODAY)).toBe(DELETE_BLOCK_PAYROLL);
  });
  it("cadastrado neste mês, sem turma e sem saída: pode excluir", () => {
    expect(deleteBlockReason({ created_at: "2026-12-01T12:00:00Z" }, 0, TODAY)).toBeNull();
  });
  it("virada de UTC: cadastro às 01:00Z do dia 1º é 30/11 em São Paulo (mês anterior)", () => {
    expect(deleteBlockReason({ created_at: "2026-12-01T01:00:00Z" }, 0, TODAY)).toBe(DELETE_BLOCK_PAYROLL);
  });
  it("professor já inativo: o texto não manda inativar de novo (turma ou folha)", () => {
    expect(deleteBlockReason({ created_at: "2026-01-01T12:00:00Z", inactive_since: "2026-11-20", status: "inactive" }, 0, TODAY)).toBe(DELETE_BLOCK_PAYROLL_INACTIVE);
    expect(deleteBlockReason({ created_at: "2026-12-02T12:00:00Z", status: "inactive" }, 2, TODAY)).toBe(DELETE_BLOCK_CLASSES_INACTIVE);
    expect(DELETE_BLOCK_PAYROLL_INACTIVE).not.toMatch(/use inativar/i);
    expect(DELETE_BLOCK_CLASSES_INACTIVE).not.toMatch(/use inativar/i);
  });
  it("professor ativo mantém o caminho Inativar no texto", () => {
    expect(deleteBlockReason({ created_at: "2026-01-01T12:00:00Z", status: "active" }, 0, TODAY)).toBe(DELETE_BLOCK_PAYROLL);
  });
});
