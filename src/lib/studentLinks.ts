// Vínculos que impedem excluir um aluno: com qualquer um deles o aluno é INATIVADO (o histórico fica).
// contracts, tuitions, enrollments e renegotiations barram a exclusão no banco; service_charges e student_services
// seriam apagados em cascata, por isso a checagem é obrigatória antes do delete.
import { fetchAllRows } from "./fetchAllRows";
import { getFriendlyErrorMessage } from "./friendlyError";

export const STUDENT_LINKS = [
  { table: "enrollments", label: "turma" },
  { table: "contracts", label: "contratos" },
  { table: "tuitions", label: "mensalidades" },
  { table: "renegotiations", label: "renegociações" },
  { table: "service_charges", label: "cobranças de serviço" },
  { table: "student_services", label: "serviços contratados" },
] as const;

export type ActionResult = { ok: true } | { ok: false; message: string };

// Cliente mínimo (o supabase-js e os falsos de teste satisfazem).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

// enrollments não tem school_id (o RLS limita pelo aluno).
const hasSchoolColumn = (table: string) => table !== "enrollments";

/** Ids de alunos com algum vínculo. Qualquer falha propaga: nunca devolve conjunto parcial. */
export async function fetchLinkedStudentIds(db: Db, schoolId: string): Promise<Set<string>> {
  const lists = await Promise.all(
    STUDENT_LINKS.map(({ table, label }) =>
      fetchAllRows<{ student_id: string }>(
        () => {
          const q = db.from(table).select("student_id");
          return hasSchoolColumn(table) ? q.eq("school_id", schoolId) : q;
        },
        { label },
      ),
    ),
  );
  return new Set(lists.flat().map((r) => r.student_id));
}

async function findStudentLinks(db: Db, studentId: string): Promise<string[]> {
  const results = await Promise.all(
    STUDENT_LINKS.map(async ({ table, label }) => {
      const { count, error } = await db.from(table).select("id", { count: "exact", head: true }).eq("student_id", studentId);
      if (error) throw error;
      return (count ?? 0) > 0 ? label : null;
    }),
  );
  return results.filter((l) => l !== null) as string[];
}

/** Confere os vínculos de novo na hora e só então exclui. */
export async function deleteStudentSafely(db: Db, schoolId: string, studentId: string): Promise<ActionResult> {
  let links: string[];
  try {
    links = await findStudentLinks(db, studentId);
  } catch {
    return { ok: false, message: "Não foi possível verificar o histórico do aluno, por isso nada foi excluído. Tente novamente." };
  }
  if (links.length > 0) {
    return { ok: false, message: `Este aluno tem histórico (${links.join(", ")}) e não pode ser excluído. Use Inativar.` };
  }

  const { data, error } = await db.from("students").delete().eq("id", studentId).eq("school_id", schoolId).select("id");
  if (error) {
    if (error.code === "23503") return { ok: false, message: "O aluno tem registros vinculados e não pode ser excluído. Use Inativar." };
    return { ok: false, message: getFriendlyErrorMessage(error, "Não foi possível excluir o aluno. Tente novamente.") };
  }
  // RLS sem permissão não dá erro: só não afeta linha nenhuma.
  if (!data?.length) return { ok: false, message: "Nada foi excluído: o aluno não existe mais ou seu perfil não tem permissão." };
  return { ok: true };
}

export async function inactivateStudent(db: Db, schoolId: string, studentId: string): Promise<ActionResult> {
  const { data, error } = await db.from("students").update({ status: "inactive" }).eq("id", studentId).eq("school_id", schoolId).select("id");
  if (error) return { ok: false, message: getFriendlyErrorMessage(error, "Não foi possível inativar o aluno. Tente novamente.") };
  if (!data?.length) return { ok: false, message: "Nada foi alterado: o aluno não existe mais ou seu perfil não tem permissão." };
  return { ok: true };
}

export async function reactivateStudent(db: Db, schoolId: string, studentId: string): Promise<ActionResult> {
  const { data, error } = await db.from("students").update({ status: "active" }).eq("id", studentId).eq("school_id", schoolId).select("id");
  if (error) return { ok: false, message: getFriendlyErrorMessage(error, "Não foi possível reativar o aluno. Tente novamente.") };
  if (!data?.length) return { ok: false, message: "Nada foi alterado: o aluno não existe mais ou seu perfil não tem permissão." };
  return { ok: true };
}
