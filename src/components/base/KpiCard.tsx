import { Card } from "@/components/ui/card";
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
 * Em erro ou carregando não mostra valor nem comparação. O aviso e o "Tentar de novo" são um só, da tela (LoadError).
 * Dentro de KpiGrid, valor longo ocupa a linha inteira no celular em vez de cortar.
 */
export function KpiCard({ label, value, hint, comparison, comparisonNote, higherIsBetter = true, onClick, pressed = false, error = false, loading = false }: {
  label: string;
  value: string;
  /** Legenda curta abaixo do valor. */
  hint?: string;
  comparison?: { current: number; previous: number };
  /** Texto neutro no lugar da comparação, quando o percentual enganaria. */
  comparisonNote?: string;
  /** false para despesa e inadimplência, em que subir é ruim. */
  higherIsBetter?: boolean;
  onClick?: () => void;
  pressed?: boolean;
  error?: boolean;
  loading?: boolean;
}) {
  const wide = !error && !loading && value.length > 13 ? "col-span-2 sm:col-span-1" : undefined;
  if (error) {
    return (
      <Card className="p-3 sm:p-4">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className="mt-1 text-sm font-medium text-destructive">Não carregou</p>
      </Card>
    );
  }
  if (loading) {
    return (
      <Card className="p-3 sm:p-4" aria-busy="true">
        <p className="text-sm text-muted-foreground">{label}</p>
        <Skeleton className="mt-2 h-8 w-full max-w-32" />
      </Card>
    );
  }

  const body = (
    <>
      <span className="block text-sm text-muted-foreground">{label}</span>
      <span className="mt-1 block text-xl font-bold tabular-nums sm:text-2xl">{value}</span>
      {hint && <span className="mt-1 block text-xs text-muted-foreground">{hint}</span>}
      {comparisonNote ? (
        <span className="mt-1 block text-xs text-muted-foreground">{comparisonNote}</span>
      ) : comparison && (
        <span className="mt-1 block text-xs">
          <Comparison {...comparison} higherIsBetter={higherIsBetter} />
        </span>
      )}
    </>
  );

  if (!onClick) return <Card className={cn("min-w-0 p-3 sm:p-4", wide)}>{body}</Card>;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={pressed}
      className={cn(
        "flex min-w-0 flex-col items-start justify-start rounded-lg border bg-card p-3 text-left sm:p-4 text-card-foreground shadow-sm transition-colors hover:bg-muted/50",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        pressed && "border-primary ring-1 ring-primary",
        wide,
      )}
    >
      {body}
    </button>
  );
}
