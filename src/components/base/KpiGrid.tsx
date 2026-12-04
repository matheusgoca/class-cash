import type { ReactNode } from "react";

/**
 * Indicadores: 2 por linha no celular (valor longo ocupa a linha, ver KpiCard) e 3 a partir de 640 px.
 * Com quatro, ficam 2 por linha até 1280 px, para o valor não passar da borda.
 */
export function KpiGrid({ children, columns = 3 }: { children: ReactNode; columns?: 3 | 4 }) {
  return (
    <div className={`grid grid-cols-2 gap-3 sm:gap-4 ${columns === 4 ? "xl:grid-cols-4" : "sm:grid-cols-3"}`}>{children}</div>
  );
}
