// Inativar, reativar e excluir professor (PR 9b). Inativar e reativar só trocam o status: a data de saída (D6) é gravada e
// apagada pela trigger do banco, como já era pelo formulário. Excluir confere turma e histórico de folha de novo na hora.
import { getFriendlyErrorMessage } from "./friendlyError";
import { DELETE_BLOCK_CLASSES, DELETE_BLOCK_CLASSES_INACTIVE, DELETE_BLOCK_PAYROLL, DELETE_BLOCK_PAYROLL_INACTIVE, deleteBlockReason } from "./teacherList";

export type ActionResult = { ok: true } | { ok: false; message: string };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

async function setStatus(db: Db, schoolId: string, teacherId: string, status: "active" | "inactive", failure: string): Promise<ActionResult> {
  const { data, error } = await db.from("teachers").update({ status }).eq("id", teacherId).eq("school_id", schoolId).select("id");
  if (error) return { ok: false, message: getFriendlyErrorMessage(error, failure) };
  // RLS sem permissão não dá erro: só não afeta linha nenhuma.
  if (!data?.length) return { ok: false, message: "Nada foi alterado: o professor não existe mais ou seu perfil não tem permissão." };
  return { ok: true };
}

export const inactivateTeacher = (db: Db, schoolId: string, teacherId: string) =>
  setStatus(db, schoolId, teacherId, "inactive", "Não foi possível inativar o professor. Tente novamente.");

export const reactivateTeacher = (db: Db, schoolId: string, teacherId: string) =>
  setStatus(db, schoolId, teacherId, "active", "Não foi possível reativar o professor. Tente novamente.");

export async function deleteTeacherSafely(db: Db, schoolId: string, teacherId: string): Promise<ActionResult> {
  let block: string | null;
  try {
    const { count, error: linkError } = await db.from("class_teachers").select("teacher_id", { count: "exact", head: true }).eq("teacher_id", teacherId).eq("school_id", schoolId);
    if (linkError) throw linkError;
    const { data: teacher, error } = await db.from("teachers").select("created_at, inactive_since, status").eq("id", teacherId).eq("school_id", schoolId).maybeSingle();
    if (error) throw error;
    if (!teacher) return { ok: false, message: "Nada foi excluído: o professor não existe mais ou seu perfil não tem permissão." };
    block = deleteBlockReason(teacher, count ?? 0);
  } catch {
    return { ok: false, message: "Não foi possível verificar o histórico do professor, por isso nada foi excluído. Tente novamente." };
  }
  if (block === DELETE_BLOCK_CLASSES) return { ok: false, message: "Este professor está atribuído a turmas e não pode ser excluído. Desvincule das turmas ou use Inativar." };
  if (block === DELETE_BLOCK_CLASSES_INACTIVE) return { ok: false, message: "Este professor está atribuído a turmas e não pode ser excluído. Desvincule das turmas antes." };
  if (block === DELETE_BLOCK_PAYROLL) return { ok: false, message: "Este professor tem histórico de folha e não pode ser excluído. Use Inativar." };
  if (block === DELETE_BLOCK_PAYROLL_INACTIVE) return { ok: false, message: "Este professor tem histórico de folha e não pode ser excluído." };

  const { data, error } = await db.from("teachers").delete().eq("id", teacherId).eq("school_id", schoolId).select("id");
  if (error) {
    if (error.code === "23503") return { ok: false, message: "O professor tem registros vinculados e não pode ser excluído. Use Inativar." };
    return { ok: false, message: getFriendlyErrorMessage(error, "Não foi possível excluir o professor. Tente novamente.") };
  }
  if (!data?.length) return { ok: false, message: "Nada foi excluído: o professor não existe mais ou seu perfil não tem permissão." };
  return { ok: true };
}
