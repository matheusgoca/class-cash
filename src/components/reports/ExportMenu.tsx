import { Download, FileSpreadsheet, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { downloadCsv, downloadXlsx, exportFileName, type ExportTable } from "@/lib/exportFile";

/** Exportar CSV/Excel de uma aba: uma tabela por arquivo, no padrão de exportFile.ts. */
export function ExportMenu({ table, base, month, suffix, disabled }: { table: ExportTable | null; base: string; month: string; suffix?: string; disabled?: boolean }) {
  const off = disabled || !table;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" className="h-11" disabled={off}>
          <Download className="mr-2 h-4 w-4" aria-hidden="true" />
          Exportar
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={() => table && downloadCsv(exportFileName(base, month, "csv", suffix), table)}>
          <FileText className="mr-2 h-4 w-4" aria-hidden="true" />
          Exportar CSV
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => table && downloadXlsx(exportFileName(base, month, "xlsx", suffix), [table])}>
          <FileSpreadsheet className="mr-2 h-4 w-4" aria-hidden="true" />
          Exportar Excel
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
