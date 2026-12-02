// Exclusão de turma: pré-checa o que o banco barraria e explica em português. Nada é apagado em cascata.
import { getFriendlyErrorMessage } from "./friendlyError";
import type { ActionResult } from "./studentLinks";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

async function countByClass(db: Db, table: string, classId: string): Promise<number> {
  const { count, error } = await db.from(table).select("id", { count: "exact", head: true }).eq("class_id", classId);
  if (error) throw error;
  return count ?? 0;
}

function blockersMessage(enrollments: number, teachers: number, contracts: number): string | null {
  const items: string[] = [];
  const hints: string[] = [];
  if (enrollments > 0) {
    items.push(plural(enrollments, "matrícula (inclusive de aluno inativo)", "matrículas (inclusive de alunos inativos)"));
    hints.push("Troque a turma dos alunos na tela Alunos.");
  }
  if (teachers > 0) {
    items.push(plural(teachers, "professor vinculado", "professores vinculados"));
    hints.push("Desmarque o professor em Editar turma (se ele estiver inativo, reative-o antes para poder desmarcar).");
  }
  if (contracts > 0) {
    items.push(plural(contracts, "contrato (inclusive encerrado ou cancelado)", "contratos (inclusive encerrados ou cancelados)"));
    hints.push("Os contratos são histórico: enquanto existirem, a turma não pode ser excluída.");
  }
  if (items.length === 0) return null;
  return `Não é possível excluir: a turma tem ${items.join(", ")}. ${hints.join(" ")}`;
}

export async function deleteClassSafely(db: Db, schoolId: string, classId: string): Promise<ActionResult> {
  let blocked: string | null;
  try {
    const [enrollments, teachers, contracts] = await Promise.all(
      ["enrollments", "class_teachers", "contracts"].map((t) => countByClass(db, t, classId)),
    );
    blocked = blockersMessage(enrollments, teachers, contracts);
  } catch {
    return { ok: false, message: "Não foi possível verificar os vínculos da turma, por isso nada foi excluído. Tente novamente." };
  }
  if (blocked) return { ok: false, message: blocked };

  const { data, error } = await db.from("classes").delete().eq("id", classId).eq("school_id", schoolId).select("id");
  if (error) {
    if (error.code === "23503") return { ok: false, message: "A turma tem registros vinculados e não pode ser excluída." };
    return { ok: false, message: getFriendlyErrorMessage(error, "Não foi possível excluir a turma. Tente novamente.") };
  }
  if (!data?.length) return { ok: false, message: "Nada foi excluído: a turma não existe mais ou seu perfil não tem permissão." };
  return { ok: true };
}
