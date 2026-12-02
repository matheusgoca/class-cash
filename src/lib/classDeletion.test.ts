import { describe, it, expect } from "vitest";
import { createWritableFake } from "./fakeWritable";
import { deleteClassSafely } from "./classDeletion";

const turma = { id: "c1", school_id: "s1" };

describe("deleteClassSafely", () => {
  it("sem vínculo: exclui", async () => {
    const fake = createWritableFake({ classes: [turma] });
    expect(await deleteClassSafely(fake.client, "s1", "c1")).toEqual({ ok: true });
    expect(fake.tables.classes).toHaveLength(0);
  });

  it("com professor vinculado: não tenta excluir e diz como desvincular", async () => {
    const fake = createWritableFake({ classes: [turma], class_teachers: [{ id: "l1", class_id: "c1" }] });
    const r = await deleteClassSafely(fake.client, "s1", "c1");
    expect(r.ok).toBe(false);
    if (r.ok === false) {
      expect(r.message).toContain("1 professor vinculado");
      expect(r.message).toContain("Editar turma");
      expect(r.message).toContain("inativo");
    }
    expect(fake.deletes).toHaveLength(0);
  });

  it("com contrato (qualquer status): explica que o histórico impede", async () => {
    const fake = createWritableFake({
      classes: [turma],
      contracts: [{ id: "k1", class_id: "c1", status: "cancelled" }, { id: "k2", class_id: "c1", status: "active" }],
    });
    const r = await deleteClassSafely(fake.client, "s1", "c1");
    expect(r.ok === false && r.message).toContain("2 contratos (inclusive encerrados ou cancelados)");
    expect(fake.deletes).toHaveLength(0);
  });

  it("com aluno matriculado (mesmo inativo)", async () => {
    const fake = createWritableFake({ classes: [turma], enrollments: [{ id: "e1", class_id: "c1" }] });
    const r = await deleteClassSafely(fake.client, "s1", "c1");
    expect(r.ok === false && r.message).toContain("1 matrícula (inclusive de aluno inativo)");
  });

  it("lista todos os impedimentos de uma vez", async () => {
    const fake = createWritableFake({
      classes: [turma],
      enrollments: [{ id: "e1", class_id: "c1" }],
      class_teachers: [{ id: "l1", class_id: "c1" }],
      contracts: [{ id: "k1", class_id: "c1" }],
    });
    const r = await deleteClassSafely(fake.client, "s1", "c1");
    expect(r.ok === false && r.message).toMatch(/1 matrícula.*1 professor.*1 contrato/s);
  });

  it("verificação falhou: não exclui", async () => {
    const fake = createWritableFake({ classes: [turma] }, { failSelect: "contracts" });
    expect((await deleteClassSafely(fake.client, "s1", "c1")).ok).toBe(false);
    expect(fake.deletes).toHaveLength(0);
  });

  it("erro do banco não vaza texto técnico", async () => {
    const fake = createWritableFake({ classes: [turma] }, { writeError: { code: "23503", message: "violates foreign key constraint" } });
    expect(await deleteClassSafely(fake.client, "s1", "c1")).toEqual({
      ok: false,
      message: "A turma tem registros vinculados e não pode ser excluída.",
    });
  });

  it("nenhuma linha afetada: não é sucesso", async () => {
    const fake = createWritableFake({ classes: [turma] }, { denyWrites: true });
    expect(await deleteClassSafely(fake.client, "s1", "c1")).toEqual({
      ok: false,
      message: "Nada foi excluído: a turma não existe mais ou seu perfil não tem permissão.",
    });
  });
});
