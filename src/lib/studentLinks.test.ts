import { describe, it, expect } from "vitest";
import { createFakePostgrest } from "./fakePostgrest";
import { deleteStudentSafely, fetchLinkedStudentIds, inactivateStudent, STUDENT_LINKS } from "./studentLinks";
import { createWritableFake } from "./fakeWritable";

const TABELAS = ["enrollments", "contracts", "tuitions", "renegotiations", "service_charges", "student_services"];

describe("vínculos do aluno", () => {
  it("cobre turma, contrato, mensalidade, renegociação, cobrança de serviço e serviço contratado", () => {
    expect(STUDENT_LINKS.map((l) => l.table).sort()).toEqual([...TABELAS].sort());
  });

  it.each(TABELAS)("aluno com registro em %s tem histórico; o sem registro, não", async (table) => {
    const fake = createFakePostgrest({ [table]: [{ id: "r1", student_id: "com", school_id: "s1" }] });
    const ids = await fetchLinkedStudentIds(fake.client, "s1");
    expect(ids.has("com")).toBe(true);
    expect(ids.has("sem")).toBe(false);
  });

  it("passa do corte de 1.000 linhas", async () => {
    const rows = Array.from({ length: 1500 }, (_, i) => ({ id: `t${String(i).padStart(5, "0")}`, student_id: `a${i}`, school_id: "s1" }));
    const ids = await fetchLinkedStudentIds(createFakePostgrest({ tuitions: rows }).client, "s1");
    expect(ids.size).toBe(1500);
  });

  it("se uma consulta falhar, propaga o erro (nunca devolve conjunto parcial)", async () => {
    const fake = createFakePostgrest({});
    fake.failOn("service_charges", 0, new Error("boom"));
    await expect(fetchLinkedStudentIds(fake.client, "s1")).rejects.toThrow();
  });
});

describe("deleteStudentSafely", () => {
  const aluno = { id: "a1", school_id: "s1", status: "active" };

  it("sem vínculo: exclui", async () => {
    const fake = createWritableFake({ students: [aluno] });
    expect(await deleteStudentSafely(fake.client, "s1", "a1")).toEqual({ ok: true });
    expect(fake.tables.students).toHaveLength(0);
  });

  it("com cobrança de serviço PAGA: não exclui nada e explica", async () => {
    const fake = createWritableFake({ students: [aluno], service_charges: [{ id: "c1", student_id: "a1", school_id: "s1", status: "paid" }] });
    const r = await deleteStudentSafely(fake.client, "s1", "a1");
    expect(r).toEqual({ ok: false, message: "Este aluno tem histórico (cobranças de serviço) e não pode ser excluído. Use Inativar." });
    expect(fake.tables.students).toHaveLength(1);
    expect(fake.deletes).toHaveLength(0);
  });

  it("verificação falhou: não exclui", async () => {
    const fake = createWritableFake({ students: [aluno] }, { failSelect: "tuitions" });
    const r = await deleteStudentSafely(fake.client, "s1", "a1");
    expect(r.ok).toBe(false);
    expect(fake.deletes).toHaveLength(0);
  });

  it("banco recusa por chave estrangeira: mensagem em português, sem texto técnico", async () => {
    const fake = createWritableFake({ students: [aluno] }, { writeError: { code: "23503", message: "violates foreign key constraint x" } });
    const r = await deleteStudentSafely(fake.client, "s1", "a1");
    expect(r).toEqual({ ok: false, message: "O aluno tem registros vinculados e não pode ser excluído. Use Inativar." });
  });

  it("erro desconhecido: não vaza o texto cru", async () => {
    const fake = createWritableFake({ students: [aluno] }, { writeError: { message: "relation foo does not exist" } });
    const r = await deleteStudentSafely(fake.client, "s1", "a1");
    expect(r).toEqual({ ok: false, message: "Não foi possível excluir o aluno. Tente novamente." });
  });

  it("nenhuma linha afetada (sem permissão): não é sucesso", async () => {
    const fake = createWritableFake({ students: [aluno] }, { denyWrites: true });
    const r = await deleteStudentSafely(fake.client, "s1", "a1");
    expect(r).toEqual({ ok: false, message: "Nada foi excluído: o aluno não existe mais ou seu perfil não tem permissão." });
  });
});

describe("inactivateStudent", () => {
  it("só muda o status, mantendo o histórico", async () => {
    const fake = createWritableFake({ students: [{ id: "a1", school_id: "s1", status: "active" }], tuitions: [{ id: "t1", student_id: "a1" }] });
    expect(await inactivateStudent(fake.client, "s1", "a1")).toEqual({ ok: true });
    expect(fake.tables.students[0].status).toBe("inactive");
    expect(fake.tables.tuitions).toHaveLength(1);
  });

  it("nenhuma linha afetada: não é sucesso", async () => {
    const fake = createWritableFake({ students: [{ id: "a1", school_id: "outra", status: "active" }] });
    expect((await inactivateStudent(fake.client, "s1", "a1")).ok).toBe(false);
  });
});
