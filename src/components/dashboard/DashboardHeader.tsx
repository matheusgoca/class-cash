import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useSchool } from "@/contexts/SchoolContext";
import { currentMonthSaoPaulo, todaySaoPaulo } from "@/lib/dateUtils";
import { dashboardMonthOptions, inProgressNotice, monthKind, monthName, monthProgress, shiftMonth } from "@/lib/dashboardMonth";

/** Quantos meses o seletor oferece (até o mês corrente; não há meses futuros). */
const MONTHS_IN_PICKER = 24;

/**
 * Cabeçalho do Dashboard: título, escola, estado do mês ("Mês fechado" / "Mês em andamento") e seletor com anterior/próximo.
 * No mês corrente mostra a faixa de valores parciais com o progresso do mês e o atalho para o fechamento do mês anterior.
 */
export function DashboardHeader({ selectedMonth, onMonthChange }: { selectedMonth: string; onMonthChange: (m: string) => void }) {
  const { school } = useSchool();
  const today = todaySaoPaulo();
  const current = currentMonthSaoPaulo();
  const options = dashboardMonthOptions(current, MONTHS_IN_PICKER);
  const oldest = options[options.length - 1].value;
  const kind = monthKind(selectedMonth, today);
  const prev = shiftMonth(selectedMonth, -1);
  const next = shiftMonth(selectedMonth, 1);
  const canPrev = prev >= oldest;
  const canNext = next <= current;
  const progress = kind === "current" ? monthProgress(selectedMonth, today) : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-3xl font-bold tracking-tight">Dashboard</h1>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            {school?.name && <p className="text-muted-foreground">{school.name}</p>}
            <span
              className="inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium text-foreground"
              data-testid="month-state"
            >
              {kind === "closed" ? "Mês fechado" : kind === "current" ? "Mês em andamento" : "Mês futuro"}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-1" role="group" aria-label="Mês do Dashboard">
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-11 w-11"
            onClick={() => onMonthChange(prev)}
            disabled={!canPrev}
            aria-label={`Mês anterior (${monthName(prev, { year: true })})`}
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </Button>
          <Select value={selectedMonth} onValueChange={onMonthChange}>
            <SelectTrigger className="h-11 w-[190px]" aria-label="Mês">
              <SelectValue placeholder="Mês" />
            </SelectTrigger>
            <SelectContent>
              {options.map((m) => (
                <SelectItem key={m.value} value={m.value}>
                  {m.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-11 w-11"
            onClick={() => onMonthChange(next)}
            disabled={!canNext}
            aria-label={`Próximo mês (${monthName(next, { year: true })})`}
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </div>

      {progress && (
        <div className="rounded-lg border bg-muted/40 p-4" role="status" data-testid="in-progress-notice">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm font-medium">{inProgressNotice(selectedMonth, today)}</p>
            <Button type="button" variant="outline" className="h-11" onClick={() => onMonthChange(prev)}>
              Ver o fechamento de {monthName(prev)}
            </Button>
          </div>
          <div
            className="mt-3 h-2 w-full overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-label={`Progresso do mês: dia ${progress.day} de ${progress.days}`}
            aria-valuemin={0}
            aria-valuemax={progress.days}
            aria-valuenow={progress.day}
          >
            <div className="h-full rounded-full bg-primary" style={{ width: `${progress.pct}%` }} />
          </div>
        </div>
      )}
    </div>
  );
}
