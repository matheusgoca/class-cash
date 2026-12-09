import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { formatInteger } from "@/lib/format";

export interface FilterChip {
  value: string;
  label: string;
  count?: number;
}

/**
 * Um grupo de filtro de escolha única; clicar no selecionado desmarca. "Limpar filtros" aparece com filtro ativo.
 * No celular os chips ficam numa linha com rolagem horizontal; "Limpar filtros" fica fora dela, sempre visível.
 */
export function FilterChips({ label, chips, selected, onChange, onClear, hasActiveFilters }: {
  label: string;
  chips: FilterChip[];
  selected: string;
  onChange: (value: string) => void;
  onClear: () => void;
  /** Para contar filtros de fora deste grupo; por padrão, o próprio selecionado. */
  hasActiveFilters?: boolean;
}) {
  // O selecionado (por exemplo, vindo do link) não pode ficar escondido na rolagem.
  const row = useRef<HTMLDivElement>(null);
  // No celular a linha rola na horizontal: um esmaecido à direita avisa que há mais chips além da borda (some ao chegar no fim).
  const [more, setMore] = useState(false);
  useEffect(() => {
    const box = row.current;
    if (!box) return;
    const update = () => setMore(box.scrollWidth - box.clientWidth - box.scrollLeft > 4);
    update();
    box.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      box.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [chips.length, selected]);
  useEffect(() => {
    const box = row.current;
    const chip = box?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!box || !chip) return;
    const hidden = chip.offsetLeft < box.scrollLeft || chip.offsetLeft + chip.offsetWidth > box.scrollLeft + box.clientWidth;
    if (hidden) box.scrollLeft = chip.offsetLeft - 8;
  }, [selected]);

  return (
    <div className="flex flex-col items-start gap-2 sm:flex-row sm:flex-wrap sm:items-center" role="group" aria-label={label}>
      <div className="relative w-full min-w-0 sm:w-auto">
      <div ref={row} className="relative flex w-full min-w-0 gap-2 overflow-x-auto p-1 sm:w-auto sm:flex-wrap sm:overflow-visible sm:p-0">
      {chips.map((chip) => {
        const active = chip.value === selected;
        return (
          <Button key={chip.value} type="button" variant={active ? "default" : "outline"} className="h-11 shrink-0 rounded-full"
            aria-pressed={active} onClick={() => onChange(active ? "" : chip.value)}>
            {chip.count === undefined ? chip.label : `${chip.label} (${formatInteger(chip.count)})`}
          </Button>
        );
      })}
      </div>
      {more && <div aria-hidden="true" data-testid="chips-mais" className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-background to-transparent sm:hidden" />}
      </div>
      {(hasActiveFilters ?? selected !== "") && (
        <Button type="button" variant="ghost" className="h-11" onClick={onClear}>
          Limpar filtros
        </Button>
      )}
    </div>
  );
}
