// TRAVA do seed: só as duas escolas de teste. Qualquer outro id (em especial o da escola real) aborta antes de
// qualquer leitura de perfil, montagem de SQL ou escrita. O SQL confere de novo id + nome no início da transação.
export const ALLOWED_SCHOOLS = Object.freeze({
  "8cbad5f3-bd6b-4102-8bed-7cb623e9da1c": "Colégio Estrela",
  "aaaf9993-908f-43f2-9d3d-dc12357d7468": "Colegio Teste",
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export class SchoolNotAllowedError extends Error {}

/** Devolve o nome esperado da escola; lança SchoolNotAllowedError para qualquer id fora da lista. */
export function assertAllowedSchool(schoolId) {
  const id = String(schoolId ?? "").trim().toLowerCase();
  if (!UUID.test(id) || !Object.prototype.hasOwnProperty.call(ALLOWED_SCHOOLS, id))
    throw new SchoolNotAllowedError(`Escola ${schoolId || "(vazia)"} não está na lista do seed: abortado antes de qualquer escrita.`);
  return ALLOWED_SCHOOLS[id];
}
