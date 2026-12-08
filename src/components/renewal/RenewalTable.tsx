// src/components/renewal/RenewalTable.tsx
// Tabela da Rematrícula no padrão (PR 8): DataTable (cartão abaixo de 640 px), seleção, término com "em N dias",
// valor atual (a mesma função de Contratos) e estado editável; Renovado é selo de leitura.
import { StatusBadge } from '@/components/base/StatusBadge';
import { DataTable, type DataColumn } from '@/components/base/DataTable';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { formatDate, formatMoney } from '@/lib/format';
import { STATE_LABELS, type RenewalContract, type RenewalState } from '@/lib/renewal';
import { SORT_VALUES, canSelect, endRelative, type RenewalRow } from '@/lib/renewalList';
import type { SortState } from '@/lib/tableState';

const EDITABLE: RenewalState[] = ['none', 'contacted', 'will_renew', 'will_not_renew'];

interface Props {
  rows: RenewalRow[];
  today: string;
  selected: Set<string>;
  onToggle: (id: string) => void;
  onTogglePage: (ids: string[], checked: boolean) => void;
  onChangeState: (c: RenewalContract, s: RenewalState) => void;
  sort: SortState | null;
  onSortChange: (sort: SortState | null) => void;
  loading?: boolean;
  emptyMessage: string;
}

export function RenewalTable({ rows, today, selected, onToggle, onTogglePage, onChangeState, sort, onSortChange, loading, emptyMessage }: Props) {
  const selectableIds = rows.filter((r) => canSelect(r.state)).map((r) => r.contract.id);
  const allChecked = selectableIds.length > 0 && selectableIds.every((id) => selected.has(id));

  const columns: DataColumn<RenewalRow>[] = [
    {
      key: 'selecao',
      header: 'Selecionar',
      headerNode: (
        <label className="-ml-2 flex h-11 w-11 cursor-pointer items-center justify-center">
          <Checkbox aria-label="Selecionar todos desta página" checked={allChecked} disabled={selectableIds.length === 0}
            onCheckedChange={(v) => onTogglePage(selectableIds, v === true)} />
        </label>
      ),
      cell: ({ contract: c, state }) => (
        <label className="-ml-2 inline-flex h-11 w-11 cursor-pointer items-center justify-center">
          <Checkbox aria-label={`Selecionar ${c.student_name}`} checked={selected.has(c.id)} disabled={!canSelect(state)}
            onCheckedChange={() => onToggle(c.id)} />
        </label>
      ),
    },
    { key: 'aluno', header: 'Aluno', card: 'title', sortValue: SORT_VALUES.aluno, cell: ({ contract: c }) => <span className="font-medium">{c.student_name}</span> },
    { key: 'turma', header: 'Turma', sortValue: SORT_VALUES.turma, cell: ({ contract: c }) => c.class_name ?? 'Sem turma' },
    {
      key: 'termino',
      header: 'Término',
      sortValue: SORT_VALUES.termino,
      cell: ({ contract: c }) => (
        <span className="inline-flex flex-col leading-tight">
          <span className="tabular-nums">{formatDate(c.end_date)}</span>
          <span className={c.end_date < today ? 'text-xs text-tone-alerta' : 'text-xs text-muted-foreground'}>{endRelative(c.end_date, today)}</span>
        </span>
      ),
    },
    {
      key: 'valor',
      header: 'Valor atual',
      align: 'right',
      card: 'value',
      sortValue: SORT_VALUES.valor,
      cell: ({ contract: c, value }) => (
        <span className="inline-flex items-center gap-2">
          {value === 0 && Number(c.monthly_amount) > 0 && <StatusBadge tone="bolsa">Bolsa 100%</StatusBadge>}
          {formatMoney(value)}
        </span>
      ),
    },
    {
      key: 'estado',
      header: 'Estado',
      card: 'status',
      sortValue: SORT_VALUES.estado,
      cell: ({ contract: c, state }) =>
        state === 'renewed' ? (
          <StatusBadge tone="sucesso">{STATE_LABELS.renewed}</StatusBadge>
        ) : (
          <Select value={state} onValueChange={(v) => onChangeState(c, v as RenewalState)}>
            <SelectTrigger className="h-11 w-[180px]" aria-label={`Estado de ${c.student_name}`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {EDITABLE.map((s) => <SelectItem key={s} value={s}>{STATE_LABELS[s]}</SelectItem>)}
            </SelectContent>
          </Select>
        ),
    },
  ];

  return (
    <DataTable columns={columns} rows={rows} rowKey={(r) => r.contract.id} sort={sort} onSortChange={onSortChange}
      loading={loading} emptyMessage={emptyMessage} />
  );
}
