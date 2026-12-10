// Apresentação ÚNICA da saúde da turma (Dashboard "Saúde das Turmas" e tela Turmas): rótulo, tom do StatusBadge, cor da
// borda do cartão e ordem. O status em si vem de classHealth.ts (cortes únicos); aqui só se decide como ele aparece.
// Cores só por tokens: Excelente = previsto, Bom = pago, Atenção = atenção, Crítico = atraso, Sem dados = neutro.
// O tom do selo de Excelente (`excelente`, mesmas cores do selo bolsa) não tem tom óbvio na paleta: está no STATUS.md.
import type { ClassHealthStatus } from "./classHealth";
import type { StatusTone } from "@/components/base/StatusBadge";

export interface HealthView {
  /** Rótulo do selo. */
  label: string;
  /** Rótulo do chip de filtro (plural onde o adjetivo concorda com "turmas"). */
  chipLabel: string;
  tone: StatusTone;
  /** Classe literal (o Tailwind precisa lê-la aqui) da borda superior do cartão e do modal. */
  borderClass: string;
}

/** Do pior para o melhor; "Sem dados" por último. */
export const HEALTH_ORDER: ClassHealthStatus[] = ["critical", "warning", "good", "excellent", "nodata"];

export const HEALTH_VIEW: Record<ClassHealthStatus, HealthView> = {
  critical: { label: "Crítico", chipLabel: "Críticas", tone: "perigo", borderClass: "border-t-status-atraso" },
  warning: { label: "Atenção", chipLabel: "Atenção", tone: "atencao", borderClass: "border-t-status-atencao" },
  good: { label: "Bom", chipLabel: "Bom", tone: "sucesso", borderClass: "border-t-status-pago" },
  excellent: { label: "Excelente", chipLabel: "Excelente", tone: "excelente", borderClass: "border-t-status-previsto" },
  nodata: { label: "Sem dados", chipLabel: "Sem dados", tone: "neutro", borderClass: "border-t-border" },
};

/** Selo do atraso antigo (a razão do teto Atenção). */
export const oldOverdueLabel = (students: number) => `Atraso antigo: ${students} ${students === 1 ? "aluno" : "alunos"}`;

export const isHealthStatus = (v: string | undefined): v is ClassHealthStatus => !!v && v in HEALTH_VIEW;

/** Borda do cartão de indicador pela mesma situação das barras e da tabela (cortes únicos de classHealth.ts). */
export const HEALTH_ACCENT: Record<ClassHealthStatus, "previsto" | "pago" | "atencao" | "atraso" | "neutro"> = {
  excellent: "previsto",
  good: "pago",
  warning: "atencao",
  critical: "atraso",
  nodata: "neutro",
};
