import { Button } from "@/components/ui/button";
import { formatInteger } from "@/lib/format";

export interface FilterChip {
  value: string;
  label: string;
  count?: number;
}

/** Um grupo de filtro de escolha única; clicar no selecionado desmarca. "Limpar filtros" aparece com filtro ativo. */
export function FilterChips({ label, chips, selected, onChange, onClear, hasActiveFilters }: {
  label: string;
  chips: FilterChip[];
  selected: string;
  onChange: (value: string) => void;
  onClear: () => void;
  /** Para contar filtros de fora deste grupo; por padrão, o próprio selecionado. */
  hasActiveFilters?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={label}>
      {chips.map((chip) => {
        const active = chip.value === selected;
        return (
          <Button key={chip.value} type="button" variant={active ? "default" : "outline"} className="h-11 rounded-full"
            aria-pressed={active} onClick={() => onChange(active ? "" : chip.value)}>
            {chip.count === undefined ? chip.label : `${chip.label} (${formatInteger(chip.count)})`}
          </Button>
        );
      })}
      {(hasActiveFilters ?? selected !== "") && (
        <Button type="button" variant="ghost" className="h-11" onClick={onClear}>
          Limpar filtros
        </Button>
      )}
    </div>
  );
}
