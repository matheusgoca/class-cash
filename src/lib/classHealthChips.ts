// Etiquetas do card "Saúde das Turmas" (apresentação; PR #75). Os cortes NÃO ficam aqui: vêm de classHealthAlerts()
// (OCCUPANCY_CUTS e DEFAULT_RATE_CUTS em classHealth.ts), as mesmas constantes que decidem o status.
// Ordem fixa, no máximo 3:
//   (0) "Atraso antigo: N alunos", sempre a primeira;
//   (a) a etiqueta que causa o status (a de patamar mais grave; empate segue classHealthStatus, que devolve a ocupação);
//   (b) a outra causa de status;
//   (c) informativas em cinza: "N alunos sem contrato ativo", depois "Sem histórico de cobrança".
// Sem nenhuma: "Sem alertas" (a linha de etiquetas existe sempre).
import { classHealthAlerts, type AlertLevel, type ClassHealthMetrics } from "./classHealth";
import { oldOverdueLabel } from "./classHealthView";
import { ROLLING_DELINQUENCY_MONTHS } from "./delinquency";

export type ChipTone = AlertLevel | "neutral" | "ok";
export type ChipKind = "old-overdue" | "delinquency" | "occupancy" | "without-contract" | "no-billing" | "ok";
export interface HealthChip {
  kind: ChipKind;
  tone: ChipTone;
  label: string;
}

export const MAX_HEALTH_CHIPS = 3;

/** Percentual em pt-BR com até `digits` casas (24,7%; 15%). */
export const pctBR = (v: number, digits = 1) =>
  `${(Number.isFinite(v) ? v : 0).toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: digits })}%`;

export const studentsWithoutContractLabel = (n: number) =>
  `${n} ${n === 1 ? "aluno sem contrato ativo" : "alunos sem contrato ativo"}`;

const RANK: Record<AlertLevel, number> = { warning: 1, critical: 2 };

export function classHealthChips(
  m: Pick<ClassHealthMetrics, "occupancyPct" | "defaultRate" | "studentsWithoutContract" | "oldOverdueStudents">,
): HealthChip[] {
  const a = classHealthAlerts(m);
  const delinquency: HealthChip | null = a.delinquency && {
    kind: "delinquency",
    tone: a.delinquency.level,
    label: `Inadimplência ${pctBR(a.delinquency.rate)} · ${ROLLING_DELINQUENCY_MONTHS} meses`,
  };
  const occupancy: HealthChip | null = a.lowOccupancy && {
    kind: "occupancy",
    tone: a.lowOccupancy.level,
    label: `Ocupação baixa · ${Math.round(a.lowOccupancy.pct)}%`,
  };
  // Mesma regra de desempate de classHealthStatus: com patamares iguais, a ocupação é quem "decide" o status.
  const causes =
    delinquency && occupancy
      ? RANK[delinquency.tone as AlertLevel] > RANK[occupancy.tone as AlertLevel]
        ? [delinquency, occupancy]
        : [occupancy, delinquency]
      : [delinquency, occupancy].filter((c): c is HealthChip => c !== null);

  const info: HealthChip[] = [];
  if (a.studentsWithoutContract > 0)
    info.push({ kind: "without-contract", tone: "neutral", label: studentsWithoutContractLabel(a.studentsWithoutContract) });
  if (a.noBillingHistory) info.push({ kind: "no-billing", tone: "neutral", label: "Sem histórico de cobrança" });

  const old: HealthChip[] =
    m.oldOverdueStudents > 0 ? [{ kind: "old-overdue", tone: "warning", label: oldOverdueLabel(m.oldOverdueStudents) }] : [];

  const chips = [...old, ...causes, ...info].slice(0, MAX_HEALTH_CHIPS);
  return chips.length > 0 ? chips : [{ kind: "ok", tone: "ok", label: "Sem alertas" }];
}
