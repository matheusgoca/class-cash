import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { percentChange } from "@/lib/dashboardMonth";
import { formatDecimal } from "@/lib/format";
import { cn } from "@/lib/utils";

// Mesmas classes de variação do Dashboard (contraste >= 4,5:1 nos dois temas).
const GOOD = "text-green-800 dark:text-green-400";
const BAD = "text-red-700 dark:text-red-400";

function Comparison({ current, previous, higherIsBetter }: { current: number; previous: number; higherIsBetter: boolean | null }) {
  const pct = percentChange(current, previous);
  if (pct === null) return <span className="text-muted-foreground">Sem base de comparação</span>;
  const sign = pct > 0 ? "+" : pct < 0 ? "−" : "";
  const color = higherIsBetter === null ? "text-kpi-label" : pct === 0 ? "text-muted-foreground" : pct > 0 === higherIsBetter ? GOOD : BAD;
  return <span className={color}>{`${sign}${formatDecimal(Math.abs(pct))}% vs mês anterior`}</span>;
}

const ACCENT = {
  previsto: "border-t-status-previsto",
  pago: "border-t-status-pago",
  "a-vencer": "border-t-status-a-vencer",
  atraso: "border-t-status-atraso",
  atencao: "border-t-status-atencao",
  neutro: "border-t-border",
} as const;
const HINT_TONE = { neutro: "text-kpi-label", alerta: "text-tone-alerta", positivo: "text-tone-positivo" } as const;

/**
 * Indicador: valor já formatado, comparação com o mês anterior e, com `onClick`, funciona como filtro.
 * Em erro ou carregando não mostra valor nem comparação. O aviso e o "Tentar de novo" são um só, da tela (LoadError).
 * Dentro de KpiGrid, valor longo ocupa a linha inteira no celular em vez de cortar.
 * `accent` liga o visual com borda de destaque; sem ele o cartão fica como sempre.
 */
export function KpiCard({ label, value, hint, hintTone = "neutro", accent, progress, progressLabel = "do previsto", comparison, comparisonNote, higherIsBetter = true, onClick, pressed = false, error = false, loading = false }: {
  label: string;
  value: string;
  /** Legenda curta abaixo do valor. */
  hint?: string;
  /** Tom da legenda; só vale com `accent`. */
  hintTone?: keyof typeof HINT_TONE;
  accent?: keyof typeof ACCENT;
  /** Percentual do previsto (0 a 100), em barra. */
  progress?: number;
  /** Complemento do percentual da barra ("71% do previsto"); Despesas usa "do lançado". */
  progressLabel?: string;
  comparison?: { current: number; previous: number };
  /** Texto neutro no lugar da comparação, quando o percentual enganaria. */
  comparisonNote?: string;
  /** false para despesa e inadimplência, em que subir é ruim; null quando não é bom nem ruim (Previsto e A vencer). */
  higherIsBetter?: boolean | null;
  onClick?: () => void;
  pressed?: boolean;
  error?: boolean;
  loading?: boolean;
}) {
  // O valor com destaque é maior: ocupa a linha no celular mais cedo.
  const wide = !error && !loading && value.length > (accent ? 8 : 13) ? "col-span-2 sm:col-span-1" : undefined;
  const box = accent ? cn("rounded-2xl border border-kpi-border border-t-[5px] px-5 py-[18px]", ACCENT[accent]) : "p-3 sm:p-4";
  const labelClass = accent ? "text-[13px] font-medium text-kpi-label" : "text-sm text-muted-foreground";
  if (error) {
    return (
      <Card className={box}>
        <p className={labelClass}>{label}</p>
        <p className="mt-1 text-sm font-medium text-destructive">Não carregou</p>
      </Card>
    );
  }
  if (loading) {
    return (
      <Card className={box} aria-busy="true">
        <p className={labelClass}>{label}</p>
        <Skeleton className="mt-2 h-8 w-full max-w-32" />
      </Card>
    );
  }

  const body = (
    <>
      <span className={cn("block", labelClass)}>{label}</span>
      <span className={accent ? "mt-1 block text-[28px] font-bold leading-tight tabular-nums text-kpi-value" : "mt-1 block text-xl font-bold tabular-nums sm:text-2xl"}>
        {value}
      </span>
      {hint && <span className={cn("mt-1 block text-xs", accent ? HINT_TONE[hintTone] : "text-muted-foreground")}>{hint}</span>}
      {progress !== undefined && (
        <span className="mt-2 block w-full">
          <span role="progressbar" aria-label={`${progress}% ${progressLabel}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}
            className="block h-1.5 w-full overflow-hidden rounded-full bg-muted-foreground/20">
            <span className="block h-full bg-status-pago" style={{ width: `${progress}%` }} />
          </span>
          <span className="mt-1 block text-xs text-kpi-label">{`${progress}% ${progressLabel}`}</span>
        </span>
      )}
      {comparisonNote ? (
        <span className="mt-1 block text-xs text-muted-foreground">{comparisonNote}</span>
      ) : comparison && (
        <span className="mt-1 block text-xs">
          <Comparison {...comparison} higherIsBetter={higherIsBetter} />
        </span>
      )}
    </>
  );

  if (!onClick) return <Card className={cn("min-w-0", box, wide)}>{body}</Card>;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={pressed}
      className={cn(
        "flex min-w-0 flex-col items-start justify-start rounded-lg border bg-card text-left text-card-foreground shadow-sm transition-colors hover:bg-muted/50",
        box,
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        // Com destaque, a borda superior continua na cor do indicador; o anel marca o filtro.
        pressed && (accent ? "ring-2 ring-primary" : "border-primary ring-1 ring-primary"),
        wide,
      )}
    >
      {body}
    </button>
  );
}
