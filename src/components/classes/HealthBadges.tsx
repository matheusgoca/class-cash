// Selo de saúde com o selo "Atraso antigo" logo abaixo (Turmas e Relatórios). No cartão do celular os dois ficam empilhados.
import { StatusBadge } from "@/components/base/StatusBadge";
import type { ClassHealthStatus } from "@/lib/classHealth";
import { HEALTH_VIEW, oldOverdueLabel } from "@/lib/classHealthView";

export function HealthBadges({ status, oldOverdueStudents, label }: { status: ClassHealthStatus; oldOverdueStudents: number; label?: string }) {
  return (
    <span className="inline-flex flex-col items-end gap-1 sm:items-start">
      <StatusBadge tone={HEALTH_VIEW[status].tone}>{label ?? HEALTH_VIEW[status].label}</StatusBadge>
      {oldOverdueStudents > 0 && (
        <StatusBadge tone="atencao" className="whitespace-nowrap" data-testid="old-overdue-badge">
          {oldOverdueLabel(oldOverdueStudents)}
        </StatusBadge>
      )}
    </span>
  );
}
