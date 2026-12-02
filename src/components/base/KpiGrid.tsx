import type { ReactNode } from "react";

/** Indicadores: 2 por linha no celular (valor longo ocupa a linha, ver KpiCard) e 3 a partir de 640 px. */
export function KpiGrid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">{children}</div>;
}
