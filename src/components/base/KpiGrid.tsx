import type { ReactNode } from "react";

/**
 * Indicadores: 2 por linha no celular (valor longo ocupa a linha, ver KpiCard) e 3 a partir de 640 px.
 * Com quatro, ficam 2 por linha até 1280 px, para o valor não passar da borda. `stacked`: um por linha no celular
 * (coluna flex, para o col-span do KpiCard não criar uma segunda coluna).
 */
export function KpiGrid({ children, columns = 3, stacked = false }: { children: ReactNode; columns?: 3 | 4; stacked?: boolean }) {
  const layout = stacked ? "flex flex-col sm:grid" : "grid grid-cols-2";
  return (
    <div className={`${layout} gap-3 sm:gap-4 ${columns === 4 ? `${stacked ? "sm:grid-cols-2 " : ""}xl:grid-cols-4` : "sm:grid-cols-3"}`}>{children}</div>
  );
}
