import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { deleteTeacherSafely, inactivateTeacher, reactivateTeacher } from "./teacherActions";

// Cliente falso mínimo: cada from(tabela) devolve um builder que registra as chamadas e responde conforme o cenário.
function makeDb(s: { classCount?: number; teacher?: { created_at: string; inactive_since: string | null } | null; deleted?: unknown[]; updated?: unknown[]; error?: unknown }) {
  const calls: string[] = [];
  const db = {
    from: (table: string) => {
      const b: Record<string, unknown> = {};
      const chain = () => b;
      for (const m of ["eq", "select", "update", "delete"]) b[m] = (...a: unknown[]) => { calls.push(`${table}.${m}`); void a; return chain(); };
      if (table === "class_teachers") b.then = (r: (v: unknown) => void) => r({ count: s.classCount ?? 0, error: null });
      else b.maybeSingle = async () => ({ data: s.teacher === undefined ? { created_at: "2026-12-02T12:00:00Z", inactive_since: null } : s.teacher, error: null });
      if (table === "teachers") {
        b.then = (r: (v: unknown) => void) => r({ data: calls.includes("teachers.delete") ? (s.deleted ?? [{ id: "x" }]) : (s.updated ?? [{ id: "x" }]), error: s.error ?? null });
      }
      return b;
    },
  };
  return { db, calls };
}

describe("Professores: ações", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-08T15:00:00Z")); });
  afterEach(() => vi.useRealTimers());

  it("inativar e reativar: sucesso com linha afetada", async () => {
    expect(await inactivateTeacher(makeDb({}).db, "s", "x")).toEqual({ ok: true });
    expect(await reactivateTeacher(makeDb({}).db, "s", "x")).toEqual({ ok: true });
  });
  it("zero linhas (sem permissão) é falha, não sucesso", async () => {
    const r = await inactivateTeacher(makeDb({ updated: [] }).db, "s", "x");
    expect(r.ok).toBe(false);
  });
  it("excluir com turma: bloqueia sem apagar", async () => {
    const { db, calls } = makeDb({ classCount: 2 });
    const r = await deleteTeacherSafely(db, "s", "x");
    expect(r.ok).toBe(false);
    expect(calls).not.toContain("teachers.delete");
  });
  it("excluir com histórico de folha: bloqueia sem apagar", async () => {
    const { db, calls } = makeDb({ teacher: { created_at: "2026-01-01T12:00:00Z", inactive_since: null } });
    expect((await deleteTeacherSafely(db, "s", "x")).ok).toBe(false);
    expect(calls).not.toContain("teachers.delete");
  });
  it("excluir cadastro novo, sem turma: apaga e confere a linha", async () => {
    const { db, calls } = makeDb({});
    expect(await deleteTeacherSafely(db, "s", "x")).toEqual({ ok: true });
    expect(calls).toContain("teachers.delete");
    expect((await deleteTeacherSafely(makeDb({ deleted: [] }).db, "s", "x")).ok).toBe(false);
  });
  it("professor inexistente: nada é excluído", async () => {
    const { db, calls } = makeDb({ teacher: null });
    expect((await deleteTeacherSafely(db, "s", "x")).ok).toBe(false);
    expect(calls).not.toContain("teachers.delete");
  });
});
