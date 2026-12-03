import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { currentMonthSaoPaulo, todaySaoPaulo } from "@/lib/dateUtils";
import { dashboardMonthOptions, monthKind, monthName, monthProgress, shiftMonth } from "@/lib/dashboardMonth";

const MONTHS_IN_PICKER = 24;

/** "Em andamento · dia X de N", "Mês fechado" ou "Mês futuro". */
function monthStateLabel(month: string, today: string): string {
  const kind = monthKind(month, today);
  if (kind === "closed") return "Mês fechado";
  if (kind === "future") return "Mês futuro";
  const { day, days } = monthProgress(month, today);
  return `Em andamento · dia ${day} de ${days}`;
}

type MonthProps = { selectedMonth: string; onMonthChange: (month: string) => void } | { selectedMonth?: undefined; onMonthChange?: undefined };

/** Título da tela e, quando ela é por mês, o estado do mês e o seletor (até o mês corrente). */
export function PageHeader({ title, description, actions, selectedMonth, onMonthChange }: {
  title: string;
  description?: string;
  actions?: ReactNode;
} & MonthProps) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
        {description && <p className="text-muted-foreground">{description}</p>}
        {selectedMonth && (
          <span className="mt-1 inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium text-foreground">
            {monthStateLabel(selectedMonth, todaySaoPaulo())}
          </span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {selectedMonth && <MonthPicker value={selectedMonth} onChange={onMonthChange!} />}
        {actions}
      </div>
    </div>
  );
}

function MonthPicker({ value, onChange }: { value: string; onChange: (month: string) => void }) {
  const current = currentMonthSaoPaulo();
  const options = dashboardMonthOptions(current, MONTHS_IN_PICKER);
  const prev = shiftMonth(value, -1);
  const next = shiftMonth(value, 1);
  return (
    <div className="flex items-center gap-1" role="group" aria-label="Mês">
      <Button type="button" variant="outline" size="icon" className="h-11 w-11" onClick={() => onChange(prev)}
        disabled={prev < options[options.length - 1].value} aria-label={`Mês anterior (${monthName(prev, { year: true })})`}>
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
      </Button>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger className="h-11 w-[190px]" aria-label="Mês">
          <SelectValue placeholder="Mês" />
        </SelectTrigger>
        <SelectContent>
          {options.map((m) => (
            <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button type="button" variant="outline" size="icon" className="h-11 w-11" onClick={() => onChange(next)}
        disabled={next > current} aria-label={`Próximo mês (${monthName(next, { year: true })})`}>
        <ChevronRight className="h-4 w-4" aria-hidden="true" />
      </Button>
    </div>
  );
}
