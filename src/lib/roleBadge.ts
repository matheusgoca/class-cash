// Etiqueta de papel na tela Equipe (é etiqueta, não situação: fica no Badge, não no StatusBadge).
// Financeiro usava branco sobre emerald-600 (3,8:1); agora usa o par de
// tokens selo-* (texto/fundo), com contraste conferido em roleBadge.contrast.test.ts nos dois temas.
export const ROLE_BADGE_CLASS: Record<string, string> = {
  owner: "bg-purple-600 text-white hover:bg-purple-600",
  admin: "bg-blue-600 text-white hover:bg-blue-600",
  financial: "bg-selo-paga text-selo-paga-texto hover:bg-selo-paga",
};
