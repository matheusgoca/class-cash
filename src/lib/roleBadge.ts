// Etiqueta de papel na tela Equipe (é etiqueta, não situação: fica no Badge, não no StatusBadge).
// Financeiro e Professor usavam branco sobre emerald-600/orange-500 (3,8:1 e 2,8:1); agora usam os pares de
// tokens selo-* (texto/fundo), com contraste conferido em roleBadge.contrast.test.ts nos dois temas.
export const ROLE_BADGE_CLASS: Record<string, string> = {
  owner: "bg-purple-600 text-white hover:bg-purple-600",
  admin: "bg-blue-600 text-white hover:bg-blue-600",
  financial: "bg-selo-paga text-selo-paga-texto hover:bg-selo-paga",
  teacher: "bg-selo-atencao text-selo-atencao-texto hover:bg-selo-atencao",
};
