// Tabela de Turmas no padrão (PR 9c): DataTable (cartão abaixo de 640 px), professores em chips, ocupação em barra, inadimplência
// de 3 meses e o MESMO selo de saúde do Dashboard (classHealthView.ts). Ações: Ver saúde (abre a turma no Dashboard), Editar e
// menu "…" com Excluir. O menu é controlado: a confirmação só abre depois que ele fechou (onCloseAutoFocus), como em Professores.
import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, MoreHorizontal, Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { HealthBadges } from '@/components/classes/HealthBadges';
import { DataTable, type DataColumn } from '@/components/base/DataTable';
import { defaultRateLevel, type ClassHealthStatus } from '@/lib/classHealth';
import { HEALTH_VIEW } from '@/lib/classHealthView';
import { SORT_VALUES, type ClassRow } from '@/lib/classList';
import { formatDelinquencyRate, ROLLING_DELINQUENCY_MONTHS } from '@/lib/delinquency';
import { formatInteger } from '@/lib/format';
import type { SortState } from '@/lib/tableState';

const MAX_TEACHER_CHIPS = 2;

// Tokens de texto: tons de alerta do sistema; o número sempre aparece (a cor não é o único sinal).
const RATE_TEXT: Record<ReturnType<typeof defaultRateLevel>, string> = {
  excellent: '',
  good: '',
  warning: 'font-medium text-tone-hoje',
  critical: 'font-medium text-tone-alerta',
};

interface Props {
  rows: ClassRow[];
  onEdit: (row: ClassRow) => void;
  onDelete: (row: ClassRow) => Promise<boolean>;
  sort: SortState | null;
  onSortChange: (sort: SortState | null) => void;
  loading?: boolean;
  emptyMessage: string;
}

export const healthLabel = (status: ClassHealthStatus) => HEALTH_VIEW[status].label;

function TeacherChips({ teachers }: { teachers: ClassRow['teachers'] }) {
  if (teachers.length === 0) return <span className="text-sm text-muted-foreground" data-testid="sem-professor">Sem professor</span>;
  const shown = teachers.slice(0, MAX_TEACHER_CHIPS);
  const hidden = teachers.slice(MAX_TEACHER_CHIPS);
  return (
    <span className="flex flex-wrap items-center gap-1" data-testid="professores">
      {shown.map((t) => (
        <span key={t.id} className="max-w-[9rem] truncate rounded-full border bg-muted/40 px-2 py-0.5 text-xs" title={t.name}>{t.name}</span>
      ))}
      {hidden.length > 0 && (
        <span className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground" title={hidden.map((t) => t.name).join(', ')} aria-label={`mais ${hidden.length}: ${hidden.map((t) => t.name).join(', ')}`}>
          +{hidden.length}
        </span>
      )}
    </span>
  );
}

function Occupancy({ row }: { row: ClassRow }) {
  if (row.capacity === null || row.occupancyPct === null) {
    return (
      <span className="block text-sm" data-testid="sem-capacidade">
        <span className="text-muted-foreground">Sem capacidade</span>
        <span className="block text-xs text-muted-foreground">{formatInteger(row.activeStudents)} {row.activeStudents === 1 ? 'aluno ativo' : 'alunos ativos'}</span>
      </span>
    );
  }
  const pct = Math.round(row.occupancyPct);
  return (
    <span className="block min-w-[7rem] space-y-1" data-testid="ocupacao">
      <span className="block text-sm font-medium tabular-nums">{`${formatInteger(row.activeStudents)}/${formatInteger(row.capacity)}`}</span>
      <span
        className="block h-2 w-full overflow-hidden rounded-full bg-muted"
        role="img"
        aria-label={row.overCapacity ? `Acima da capacidade: ${pct}% de ocupação` : `${pct}% de ocupação`}
      >
        <span
          className={row.overCapacity ? 'block h-full bg-tone-alerta' : 'block h-full bg-status-previsto'}
          style={{ width: `${Math.min(100, Math.max(0, row.occupancyPct))}%` }}
          data-testid="ocupacao-barra"
          data-alert={row.overCapacity ? 'true' : undefined}
        />
      </span>
      {row.overCapacity && <span className="block text-xs font-medium text-tone-alerta" data-testid="acima-da-capacidade">Acima da capacidade</span>}
    </span>
  );
}

type Confirm = { row: ClassRow } | null;

export function ClassTable({ rows, onEdit, onDelete, sort, onSortChange, loading, emptyMessage }: Props) {
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [busy, setBusy] = useState(false);
  const queued = useRef<Confirm>(null);
  const choose = (next: NonNullable<Confirm>) => {
    queued.current = next;
    setMenuFor(null);
  };
  const openQueued = (e: Event) => {
    if (!queued.current) return;
    e.preventDefault();
    setConfirm(queued.current);
    queued.current = null;
  };
  const run = async () => {
    if (!confirm) return;
    setBusy(true);
    const ok = await onDelete(confirm.row);
    setBusy(false);
    if (ok) setConfirm(null);
  };

  const columns: DataColumn<ClassRow>[] = [
    {
      key: 'turma', header: 'Turma', card: 'title', sortValue: SORT_VALUES.turma,
      cell: (r) => (
        <span className="flex min-w-[5.5rem] items-center gap-2">
          <span className="h-3 w-3 shrink-0 rounded-full border" style={{ backgroundColor: r.color }} aria-hidden="true" />
          <span className="line-clamp-2 font-medium" title={r.name}>{r.name}</span>
        </span>
      ),
    },
    { key: 'professores', header: 'Professores', sortValue: SORT_VALUES.professores, cell: (r) => <TeacherChips teachers={r.teachers} /> },
    { key: 'alunos', header: 'Alunos/vagas', card: 'value', sortValue: SORT_VALUES.alunos, cell: (r) => <Occupancy row={r} /> },
    {
      key: 'inadimplencia', header: `Inadimplência ${ROLLING_DELINQUENCY_MONTHS} meses`, align: 'right', sortValue: SORT_VALUES.inadimplencia,
      cell: (r) => r.defaultRate === null
        ? <span className="text-sm text-muted-foreground" data-testid="inadimplencia">Sem histórico de cobrança</span>
        : <span className={`tabular-nums ${RATE_TEXT[defaultRateLevel(r.defaultRate)]}`} data-testid="inadimplencia">{formatDelinquencyRate(r.defaultRate)}</span>,
    },
    {
      key: 'saude', header: 'Saúde', card: 'status', sortValue: SORT_VALUES.saude, className: 'whitespace-nowrap',
      cell: (r) => <HealthBadges status={r.status} oldOverdueStudents={r.oldOverdueStudents} label={healthLabel(r.status)} />,
    },
    {
      key: 'acoes', header: 'Ações', className: 'w-px whitespace-nowrap',
      cell: (r) => (
        <span className="inline-flex flex-nowrap items-center gap-1 whitespace-nowrap">
          <Button asChild variant="ghost" className="h-11 gap-1 px-2">
            <Link to={`/?turma=${encodeURIComponent(r.id)}`} aria-label={`Ver saúde: ${r.name}`}>
              <Activity className="h-4 w-4" aria-hidden="true" />
              Ver saúde
            </Link>
          </Button>
          <Button type="button" variant="ghost" className="h-11 w-11 p-0" aria-label={`Editar ${r.name}`} onClick={() => onEdit(r)}>
            <Pencil className="h-4 w-4" aria-hidden="true" />
          </Button>
          <DropdownMenu open={menuFor === r.id} onOpenChange={(open) => setMenuFor(open ? r.id : null)}>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="ghost" className="h-11 w-11 p-0" aria-label={`Mais ações: ${r.name}`}>
                <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" onCloseAutoFocus={openQueued}>
              <DropdownMenuItem className="min-h-11 text-destructive" onSelect={() => choose({ row: r })}>Excluir</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </span>
      ),
    },
  ];

  return (
    <>
      <DataTable dense columns={columns} rows={rows} rowKey={(r) => r.id} sort={sort} onSortChange={onSortChange} loading={loading} emptyMessage={emptyMessage} />
      <AlertDialog open={!!confirm} onOpenChange={(open) => !open && !busy && setConfirm(null)}>
        <AlertDialogContent data-testid="confirm-delete">
          {confirm && (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle>{`Excluir ${confirm.row.name}?`}</AlertDialogTitle>
                <AlertDialogDescription>
                  Turma com matrículas, professores ou contratos não é excluída. Esta ação não pode ser desfeita.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel className="h-11" disabled={busy}>Voltar</AlertDialogCancel>
                <Button type="button" className="h-11" variant="destructive" disabled={busy} onClick={run}>
                  {busy ? 'Excluindo…' : 'Excluir'}
                </Button>
              </AlertDialogFooter>
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
