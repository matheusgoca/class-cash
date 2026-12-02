// Página de exemplo da base compartilhada, com dados inventados. NÃO é rota do app: só é aberta pelo `dev/base.html`
// no servidor de desenvolvimento e pelos testes; o build de produção não a inclui.
import { useState } from "react";
import { DataTable, type DataColumn } from "@/components/base/DataTable";
import { FilterChips } from "@/components/base/FilterChips";
import { KpiCard } from "@/components/base/KpiCard";
import { PageHeader } from "@/components/base/PageHeader";
import { Pager } from "@/components/base/Pager";
import { Button } from "@/components/ui/button";
import { useUrlListState } from "@/hooks/use-url-list-state";
import { currentMonthSaoPaulo } from "@/lib/dateUtils";
import { formatDate, formatMoney, formatMonthLong, tuitionStatusLabel } from "@/lib/format";
import { paginate, sortRows } from "@/lib/tableState";

interface Row {
  id: string;
  aluno: string;
  vencimento: string;
  valor: number;
  situacao: "pending" | "paid" | "overdue" | "cancelled";
}

const STATUSES = ["paid", "pending", "overdue", "cancelled"] as const;
const CHIP_LABELS = { paid: "Pagas", pending: "Pendentes", overdue: "Atrasadas", cancelled: "Canceladas" };
const ROWS: Row[] = Array.from({ length: 260 }, (_, i) => ({
  id: String(i),
  aluno: `Aluno de exemplo ${String(i + 1).padStart(3, "0")}`,
  vencimento: `2026-${String((i % 12) + 1).padStart(2, "0")}-10`,
  valor: 500 + (i % 7) * 35.5,
  situacao: STATUSES[i % 4],
}));

const COLUMNS: DataColumn<Row>[] = [
  { key: "aluno", header: "Aluno", cell: (r) => r.aluno, sortValue: (r) => r.aluno },
  { key: "vencimento", header: "Vencimento", cell: (r) => formatDate(r.vencimento), sortValue: (r) => r.vencimento },
  { key: "valor", header: "Valor", cell: (r) => formatMoney(r.valor), sortValue: (r) => r.valor, align: "right" },
  { key: "situacao", header: "Situação", cell: (r) => tuitionStatusLabel(r.situacao) },
];

export function BaseExample() {
  const list = useUrlListState({ filterKeys: ["situacao"] });
  const [month, setMonth] = useState(currentMonthSaoPaulo());
  // ?falha=1 abre já no estado de erro.
  const [failed, setFailed] = useState(() => new URLSearchParams(window.location.search).has("falha"));

  const selected = list.filters.situacao ?? "";
  const filtered = selected ? ROWS.filter((r) => r.situacao === selected) : ROWS;
  const view = paginate(sortRows(filtered, COLUMNS, list.sort), list.page);
  const count = (s: string) => ROWS.filter((r) => r.situacao === s).length;

  return (
    <main className="mx-auto max-w-5xl space-y-6 p-4 sm:p-8">
      <PageHeader title="Exemplo da base" description={formatMonthLong(month)} selectedMonth={month} onMonthChange={setMonth}
        actions={<Button type="button" variant="outline" className="h-11" onClick={() => setFailed((f) => !f)}>{failed ? "Voltar ao normal" : "Simular falha"}</Button>} />
      <div className="grid gap-4 sm:grid-cols-3">
        <KpiCard label="Recebido" value={formatMoney(48250.5)} comparison={{ current: 48250.5, previous: 45100 }} error={failed} onRetry={() => setFailed(false)} />
        <KpiCard label="Despesas" value={formatMoney(21890)} comparison={{ current: 21890, previous: 20000 }} higherIsBetter={false} error={failed} onRetry={() => setFailed(false)} />
        <KpiCard label="Mensalidades atrasadas" value={String(count("overdue"))} pressed={selected === "overdue"}
          onClick={() => list.setFilter("situacao", selected === "overdue" ? "" : "overdue")} error={failed} onRetry={() => setFailed(false)} />
      </div>
      <FilterChips label="Situação" selected={selected} onChange={(v) => list.setFilter("situacao", v)} onClear={list.clearFilters}
        chips={STATUSES.map((s) => ({ value: s, label: CHIP_LABELS[s], count: failed ? undefined : count(s) }))} />
      <DataTable columns={COLUMNS} rows={view.rows} rowKey={(r) => r.id} rowName={(r) => r.aluno} sort={list.sort} onSortChange={list.setSort}
        error={failed} onRetry={() => setFailed(false)} actions={() => [{ label: "Editar", onClick: () => undefined }, { label: "Cancelar", onClick: () => undefined, destructive: true }]} />
      {!failed && <Pager page={view.page} total={view.total} onPageChange={list.setPage} />}
    </main>
  );
}
