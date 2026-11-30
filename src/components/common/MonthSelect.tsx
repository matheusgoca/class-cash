import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { currentMonthSaoPaulo } from "@/lib/dateUtils";

/** Os 12 meses do ano corrente (ano de São Paulo), valor 'yyyy-MM'. Mesmo padrão do seletor do Dashboard. */
export function monthOptions(now: Date = new Date()): { value: string; label: string }[] {
  const year = Number(currentMonthSaoPaulo(now).slice(0, 4));
  return Array.from({ length: 12 }, (_, i) => {
    const date = new Date(year, i, 1);
    const label = format(date, "MMMM yyyy", { locale: ptBR });
    return { value: format(date, "yyyy-MM"), label: label.charAt(0).toUpperCase() + label.slice(1) };
  });
}

/** Seletor de mês ('yyyy-MM') do Dashboard e dos Relatórios. */
export function MonthSelect({ value, onChange }: { value: string; onChange: (month: string) => void }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="w-[180px]" aria-label="Mês">
        <SelectValue placeholder="Mês" />
      </SelectTrigger>
      <SelectContent>
        {monthOptions().map((m) => (
          <SelectItem key={m.value} value={m.value}>
            {m.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
