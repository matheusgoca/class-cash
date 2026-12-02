import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatInteger } from "@/lib/format";
import { PAGE_SIZE, pageInfo } from "@/lib/tableState";

/** Paginação de 30 por página. Some quando cabe tudo numa página. */
export function Pager({ page, total, onPageChange, size = PAGE_SIZE }: {
  page: number;
  total: number;
  onPageChange: (page: number) => void;
  size?: number;
}) {
  const info = pageInfo(total, page, size);
  if (info.totalPages <= 1) return null;
  return (
    <nav className="flex flex-wrap items-center justify-between gap-2 pt-2" aria-label="Paginação">
      <p className="text-sm text-muted-foreground">{`${formatInteger(info.from)}–${formatInteger(info.to)} de ${formatInteger(total)}`}</p>
      <div className="flex items-center gap-2">
        <Button type="button" variant="outline" size="icon" className="h-11 w-11" aria-label="Página anterior"
          disabled={info.page === 1} onClick={() => onPageChange(info.page - 1)}>
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        </Button>
        <span className="text-sm tabular-nums">{`Página ${formatInteger(info.page)} de ${formatInteger(info.totalPages)}`}</span>
        <Button type="button" variant="outline" size="icon" className="h-11 w-11" aria-label="Próxima página"
          disabled={info.page === info.totalPages} onClick={() => onPageChange(info.page + 1)}>
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
    </nav>
  );
}
