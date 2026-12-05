import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DataTable, type DataColumn } from "@/components/base/DataTable";
import { KpiCard } from "@/components/base/KpiCard";
import { KpiGrid } from "@/components/base/KpiGrid";
import { Pager } from "@/components/base/Pager";
import { formatDate, formatInteger, formatMoney } from "@/lib/format";
import { paginate, sortRows } from "@/lib/tableState";
import { ALL_MONTHS, NO_CLASS, type OverdueStudent, type UrlList } from "@/lib/tuitionList";

const daysLabel = (d: number) => `${formatInteger(d)} ${d === 1 ? "dia" : "dias"}`;

/** Aba Em atraso: todo o vencido, uma linha por aluno. A renegociação só começa daqui. */
export function OverdueStudentsList({ students, list, loading, failed, onRenegotiate }: {
  /** Já na ordem padrão: maior valor primeiro. */
  students: OverdueStudent[];
  list: UrlList;
  loading: boolean;
  failed: boolean;
  onRenegotiate: (student: OverdueStudent) => void;
}) {
  const search = list.filters.search ?? "";
  const classFilter = list.filters.turma ?? "";
  const hasFilters = Boolean(search || classFilter);

  const filtered = students.filter(
    (s) =>
      (!search || s.studentName.toLowerCase().includes(search.toLowerCase())) &&
      (!classFilter || (classFilter === NO_CLASS ? !s.classId : s.classId === classFilter)),
  );
  const classes = Array.from(new Map(students.filter((s) => s.classId).map((s) => [s.classId!, s.className ?? "Turma"])))
    .sort((a, b) => a[1].localeCompare(b[1], "pt-BR"));

  const columns: DataColumn<OverdueStudent>[] = [
    { key: "aluno", header: "Aluno", card: "title", cell: (s) => s.studentName, sortValue: (s) => s.studentName },
    { key: "turma", header: "Turma", cell: (s) => s.className ?? "—", sortValue: (s) => s.className },
    { key: "parcelas", header: "Parcelas", align: "right", cell: (s) => formatInteger(s.count), sortValue: (s) => s.count },
    { key: "valor", header: "Valor em atraso", card: "value", align: "right", cell: (s) => formatMoney(s.value), sortValue: (s) => s.value },
    { key: "atraso", header: "Mais antigo", align: "right", cell: (s) => daysLabel(s.oldestDays), sortValue: (s) => s.oldestDays },
  ];

  const sorted = list.sort ? sortRows(filtered, columns, list.sort) : filtered;
  const page = paginate(sorted, list.page);
  const total = students.reduce((sum, s) => sum + s.value, 0);
  const oldest = students.reduce((max, s) => Math.max(max, s.oldestDays), 0);
  const kpi = { loading, error: failed };
  const parcels = students.reduce((sum, s) => sum + s.count, 0);
  const oldestDue = students.reduce((min, s) => (!min || s.oldestDue < min ? s.oldestDue : min), "");

  return (
    <div className="space-y-4">
      <KpiGrid stacked>
        <KpiCard {...kpi} accent="atraso" label="Alunos em atraso" value={formatInteger(students.length)} />
        <KpiCard {...kpi} accent="atraso" label="Total em atraso" value={formatMoney(total)} hintTone="alerta"
          hint={`${formatInteger(parcels)} ${parcels === 1 ? "parcela vencida" : "parcelas vencidas"} · sem multa`} />
        <KpiCard {...kpi} accent="atencao" label="Atraso mais antigo" value={students.length ? daysLabel(oldest) : "—"}
          hint={oldestDue ? `desde ${formatDate(oldestDue)}` : undefined} />
      </KpiGrid>

      {!failed && (
        <>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <div className="relative min-w-0 sm:w-72">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input className="h-11 pl-9" aria-label="Buscar aluno" placeholder="Buscar aluno..." value={search}
                onChange={(e) => list.setFilter("search", e.target.value)} />
            </div>
            <Select value={classFilter || "all"} onValueChange={(v) => list.setFilter("turma", v === "all" ? "" : v)}>
              <SelectTrigger className="h-11 sm:w-56" aria-label="Turma">
                <SelectValue placeholder="Turma" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas as turmas</SelectItem>
                {classes.map(([id, name]) => <SelectItem key={id} value={id}>{name}</SelectItem>)}
                {students.some((s) => !s.classId) && <SelectItem value={NO_CLASS}>Sem turma</SelectItem>}
              </SelectContent>
            </Select>
            {hasFilters && (
              <Button type="button" variant="ghost" className="h-11" onClick={() => list.setFilters({ search: "", turma: "" })}>
                Limpar filtros
              </Button>
            )}
          </div>

          <DataTable columns={columns} rows={page.rows} rowKey={(s) => s.studentId} rowName={(s) => s.studentName}
            actions={(s) => [
              { label: "Renegociar", tone: "renegotiate", onClick: () => onRenegotiate(s) },
              {
                label: "Ver mensalidades",
                tone: "primary-outline",
                onClick: () => list.open("mensalidades", { status: "overdue", mes: ALL_MONTHS, aluno: s.studentId }),
              },
            ]}
            sort={list.sort} onSortChange={list.setSort} loading={loading}
            emptyMessage={hasFilters ? "Nenhum aluno com esses filtros." : "Nenhum aluno em atraso."} />
          {!loading && <Pager page={page.page} total={sorted.length} onPageChange={list.setPage} />}
        </>
      )}
    </div>
  );
}
