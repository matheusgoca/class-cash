import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { currentMonthSaoPaulo, todaySaoPaulo } from "@/lib/dateUtils";
import { dashboardMonthOptions, monthKind, monthName, monthProgress, shiftMonth } from "@/lib/dashboardMonth";

const MONTHS_IN_PICKER = 24;

const monthsBetween = (first: string, last: string) => {
  const [fy, fm] = first.split("-").map(Number);
  const [ly, lm] = last.split("-").map(Number);
  return (ly - fy) * 12 + (lm - fm) + 1;
};

// Chip de estado fixo. Prazo usa os tokens dos selos (contraste conferido em StatusBadge.contrast.test.ts).
const STATE_TONE = {
  hoje: "bg-chip-hoje text-tone-positivo",
  perigo: "bg-selo-atrasada text-selo-atrasada-texto",
  atencao: "bg-selo-atencao text-selo-atencao-texto",
} as const;

/** "Em andamento · dia X de N", "Encerrado" ou "Mês futuro". */
function monthStateLabel(month: string, today: string): string {
  const kind = monthKind(month, today);
  if (kind === "closed") return "Encerrado";
  if (kind === "future") return "Mês futuro";
  const { day, days } = monthProgress(month, today);
  return `Em andamento · dia ${day} de ${days}`;
}

type MonthProps =
  | {
      selectedMonth: string;
      onMonthChange: (month: string) => void;
      /** Primeiro e último mês oferecidos; sem ele, os 24 meses até o corrente. */
      monthRange?: { first: string; last: string };
      /** Valor que significa "Todos os meses"; sem ele a opção não aparece. */
      allMonthsValue?: string;
    }
  | { selectedMonth?: undefined; onMonthChange?: undefined; monthRange?: undefined; allMonthsValue?: undefined };

/** Título da tela e, quando ela é por mês, o estado do mês e o seletor (até o mês corrente). */
export function PageHeader({ title, description, actions, stateLabel, stateTone, selectedMonth, onMonthChange, monthRange, allMonthsValue }: {
  title: string;
  description?: string;
  actions?: ReactNode;
  /** Estado fixo quando a tela não é por mês. */
  stateLabel?: string;
  /** "hoje": chip verde do dia (Contratos); "perigo" e "atencao": prazo (Rematrícula). Sem ele, o neutro de sempre. */
  stateTone?: "hoje" | "perigo" | "atencao";
} & MonthProps) {
  const state =
    stateLabel ??
    (selectedMonth ? (selectedMonth === allMonthsValue ? ALL_LABEL : monthStateLabel(selectedMonth, todaySaoPaulo())) : null);
  const inProgress = !stateLabel && !!selectedMonth && selectedMonth !== allMonthsValue && monthKind(selectedMonth, todaySaoPaulo()) === "current";
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
        {description && <p className="text-muted-foreground">{description}</p>}
        {state && (
          <span className={`mt-1 inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${inProgress ? "bg-chip-andamento text-tone-hoje" : stateTone ? STATE_TONE[stateTone] : "bg-chip-neutro text-kpi-label"}`} data-tone={stateTone}>
            {state}
          </span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {selectedMonth && <MonthPicker value={selectedMonth} onChange={onMonthChange!} range={monthRange} allValue={allMonthsValue} />}
        {actions}
      </div>
    </div>
  );
}

const ALL_LABEL = "Todos os meses";

function MonthPicker({ value, onChange, range, allValue }: {
  value: string;
  onChange: (month: string) => void;
  range?: { first: string; last: string };
  allValue?: string;
}) {
  const current = currentMonthSaoPaulo();
  const options = range
    ? dashboardMonthOptions(range.last, monthsBetween(range.first, range.last))
    : dashboardMonthOptions(current, MONTHS_IN_PICKER);
  const first = options[options.length - 1].value;
  const last = options[0].value;
  const all = value === allValue;
  const prev = all ? null : shiftMonth(value, -1);
  const next = all ? null : shiftMonth(value, 1);
  return (
    <div className="flex items-center gap-1" role="group" aria-label="Mês">
      <Button type="button" variant="outline" size="icon" className="h-11 w-11" onClick={() => onChange(prev!)}
        disabled={!prev || prev < first} aria-label={prev ? `Mês anterior (${monthName(prev, { year: true })})` : "Mês anterior"}>
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
      </Button>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger className="h-11 w-[190px]" aria-label="Mês">
          <SelectValue placeholder="Mês" />
        </SelectTrigger>
        <SelectContent>
          {allValue && <SelectItem value={allValue}>{ALL_LABEL}</SelectItem>}
          {options.map((m) => (
            <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button type="button" variant="outline" size="icon" className="h-11 w-11" onClick={() => onChange(next!)}
        disabled={!next || next > last} aria-label={next ? `Próximo mês (${monthName(next, { year: true })})` : "Próximo mês"}>
        <ChevronRight className="h-4 w-4" aria-hidden="true" />
      </Button>
    </div>
  );
}
