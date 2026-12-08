// Barra de decisão da janela (PR 8): um segmento por estado, proporcional à quantidade, com legenda.
// Cores pelos tokens de status (os mesmos da borda dos cartões); Sem resposta em cinza.
import { formatInteger } from "@/lib/format";
import { STATE_LABELS, type RenewalState } from "@/lib/renewal";
import { STATE_ORDER, statePercents, type WindowSummary } from "@/lib/renewalList";
import { cn } from "@/lib/utils";

export const STATE_SWATCH: Record<RenewalState, string> = {
  renewed: "bg-status-previsto",
  will_renew: "bg-status-a-vencer",
  contacted: "bg-status-atencao",
  will_not_renew: "bg-status-atraso",
  none: "bg-muted-foreground/30",
};

export function DecisionBar({ summary }: { summary: WindowSummary }) {
  const total = summary.total.count;
  if (total === 0) return null;
  const pct = statePercents(summary);
  const parts = STATE_ORDER.map((s) => ({ s, n: summary.byState[s].count }));
  const label = `Decisão das famílias na janela, ${formatInteger(total)} contratos: ${parts
    .map(({ s, n }) => `${STATE_LABELS[s]} ${formatInteger(n)} (${pct[s]}%)`)
    .join(", ")}`;
  return (
    <div className="space-y-2" data-testid="decision-bar">
      <div role="img" aria-label={label} className="flex h-3 w-full overflow-hidden rounded-full bg-muted">
        {parts.filter(({ n }) => n > 0).map(({ s, n }) => (
          <span key={s} data-state={s} className={cn("h-full", STATE_SWATCH[s])} style={{ width: `${(n / total) * 100}%` }} />
        ))}
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-kpi-label" aria-hidden="true">
        {parts.map(({ s, n }) => (
          <li key={s} className="inline-flex items-center gap-1.5">
            <span className={cn("inline-block h-2.5 w-2.5 rounded-full", STATE_SWATCH[s])} />
            {`${STATE_LABELS[s]} ${formatInteger(n)} (${pct[s]}%)`}
          </li>
        ))}
      </ul>
    </div>
  );
}
