import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { percentChange } from "@/lib/dashboardMonth";
import { formatDecimal } from "@/lib/format";
import { cn } from "@/lib/utils";

// Mesmas classes de variação do Dashboard (contraste >= 4,5:1 nos dois temas).
const GOOD = "text-green-800 dark:text-green-400";
const BAD = "text-red-700 dark:text-red-400";

function Comparison({ current, previous, higherIsBetter }: { current: number; previous: number; higherIsBetter: boolean }) {
  const pct = percentChange(current, previous);
  if (pct === null) return <span className="text-muted-foreground">Sem base de comparação</span>;
  const sign = pct > 0 ? "+" : pct < 0 ? "−" : "";
  const color = pct === 0 ? "text-muted-foreground" : pct > 0 === higherIsBetter ? GOOD : BAD;
  return <span className={color}>{`${sign}${formatDecimal(Math.abs(pct))}% vs mês anterior`}</span>;
}

/**
 * Indicador: valor já formatado, comparação com o mês anterior e, com `onClick`, funciona como filtro.
 * Em erro ou carregando não mostra valor nem comparação.
 */
export function KpiCard({ label, value, comparison, higherIsBetter = true, onClick, pressed = false, error = false, loading = false, onRetry }: {
  label: string;
  value: string;
  comparison?: { current: number; previous: number };
  /** false para despesa e inadimplência, em que subir é ruim. */
  higherIsBetter?: boolean;
  onClick?: () => void;
  pressed?: boolean;
  error?: boolean;
  loading?: boolean;
  onRetry?: () => void;
}) {
  if (error) {
    return (
      <Card className="p-4" role="alert">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className="mt-1 text-sm font-medium text-destructive">Não foi possível carregar</p>
        {onRetry && (
          <Button type="button" variant="outline" className="mt-2 h-11" onClick={onRetry}>
            Tentar de novo
          </Button>
        )}
      </Card>
    );
  }
  if (loading) {
    return (
      <Card className="p-4" aria-busy="true">
        <p className="text-sm text-muted-foreground">{label}</p>
        <Skeleton className="mt-2 h-8 w-32" />
      </Card>
    );
  }

  const body = (
    <>
      <span className="block text-sm text-muted-foreground">{label}</span>
      <span className="mt-1 block text-2xl font-bold tabular-nums">{value}</span>
      {comparison && (
        <span className="mt-1 block text-xs">
          <Comparison {...comparison} higherIsBetter={higherIsBetter} />
        </span>
      )}
    </>
  );

  if (!onClick) return <Card className="p-4">{body}</Card>;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={pressed}
      className={cn(
        "flex flex-col items-start justify-start rounded-lg border bg-card p-4 text-left text-card-foreground shadow-sm transition-colors hover:bg-muted/50",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        pressed && "border-primary ring-1 ring-primary",
      )}
    >
      {body}
    </button>
  );
}
