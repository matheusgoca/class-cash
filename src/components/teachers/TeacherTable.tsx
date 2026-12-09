// Tabela de Professores no padrão (PR 9b): DataTable (cartão abaixo de 640 px), turmas em chips, "Salário atual" esmaecido para
// inativo (fora da folha), editar e menu "…" com Inativar/Reativar e Excluir. O menu é controlado: a confirmação só abre depois que
// o menu fechou (onCloseAutoFocus), como em Alunos e Contratos.
import { useRef, useState } from 'react';
import { MoreHorizontal, Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { StatusBadge } from '@/components/base/StatusBadge';
import { DataTable, type DataColumn } from '@/components/base/DataTable';
import { formatMoney } from '@/lib/format';
import { teacherStatusLabel } from '@/lib/payroll';
import { SORT_VALUES, type TeacherRow } from '@/lib/teacherList';
import type { SortState } from '@/lib/tableState';

export const PAYROLL_FOOTNOTE = 'A folha considera só professores ativos.';
const MAX_CLASS_CHIPS = 2;

type Confirm = { kind: 'inactivate' | 'reactivate' | 'delete'; row: TeacherRow } | null;

interface Props {
  rows: TeacherRow[];
  onEdit: (row: TeacherRow) => void;
  onInactivate: (row: TeacherRow) => Promise<boolean>;
  onReactivate: (row: TeacherRow) => Promise<boolean>;
  onDelete: (row: TeacherRow) => Promise<boolean>;
  sort: SortState | null;
  onSortChange: (sort: SortState | null) => void;
  loading?: boolean;
  emptyMessage: string;
}

function ClassChips({ classes }: { classes: TeacherRow['classes'] }) {
  if (classes.length === 0) return <span className="text-sm text-muted-foreground">Sem turma</span>;
  const shown = classes.slice(0, MAX_CLASS_CHIPS);
  const hidden = classes.slice(MAX_CLASS_CHIPS);
  return (
    <span className="flex flex-wrap items-center gap-1" data-testid="turmas">
      {shown.map((c) => (
        <span key={c.id} className="max-w-[9rem] truncate rounded-full border bg-muted/40 px-2 py-0.5 text-xs" title={c.name}>{c.name}</span>
      ))}
      {hidden.length > 0 && (
        <span className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground" title={hidden.map((c) => c.name).join(', ')} aria-label={`mais ${hidden.length}: ${hidden.map((c) => c.name).join(', ')}`}>
          +{hidden.length}
        </span>
      )}
    </span>
  );
}

export function TeacherTable({ rows, onEdit, onInactivate, onReactivate, onDelete, sort, onSortChange, loading, emptyMessage }: Props) {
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
    const action = confirm.kind === 'inactivate' ? onInactivate : confirm.kind === 'reactivate' ? onReactivate : onDelete;
    const ok = await action(confirm.row);
    setBusy(false);
    if (ok) setConfirm(null);
  };

  const columns: DataColumn<TeacherRow>[] = [
    {
      key: 'professor', header: 'Professor', card: 'title', sortValue: SORT_VALUES.professor,
      cell: (r) => <span className={r.active ? 'line-clamp-2 min-w-[5.5rem] font-medium' : 'line-clamp-2 min-w-[5.5rem] font-medium text-muted-foreground'} title={r.name}>{r.name}</span>,
    },
    {
      key: 'contato', header: 'Contato',
      cell: (r) => r.email || r.phone ? (
        <span className="flex min-w-0 flex-col text-sm leading-tight">
          {r.email && <span className="block max-w-[9rem] truncate min-[1400px]:max-w-[13rem] 2xl:max-w-[18rem]" title={r.email}>{r.email}</span>}
          {r.phone && <span className="block whitespace-nowrap">{r.phone}</span>}
        </span>
      ) : <span className="text-sm text-muted-foreground" data-testid="sem-contato">Sem contato</span>,
    },
    { key: 'turmas', header: 'Turmas', sortValue: SORT_VALUES.turmas, cell: (r) => <ClassChips classes={r.classes} /> },
    {
      key: 'salario', header: 'Salário atual', align: 'right', card: 'value', sortValue: SORT_VALUES.salario,
      cell: (r) => r.active
        ? <span className="font-medium">{formatMoney(r.salary)}</span>
        // Inativo está fora da folha: valor esmaecido (a nota abaixo da tabela explica). Texto secundário mantém o contraste.
        : <span className="font-normal text-muted-foreground" data-testid="salario-fora-da-folha">{formatMoney(r.salary)}</span>,
    },
    {
      key: 'status', header: 'Status', card: 'status', sortValue: SORT_VALUES.status, className: 'whitespace-nowrap',
      cell: (r) => <StatusBadge tone={r.active ? 'sucesso' : 'neutro'}>{teacherStatusLabel(r.status, r.inactiveSince)}</StatusBadge>,
    },
    {
      key: 'acoes', header: 'Ações', className: 'w-px whitespace-nowrap',
      cell: (r) => (
        <span className="inline-flex flex-nowrap items-center gap-1 whitespace-nowrap">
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
              {r.active
                ? <DropdownMenuItem className="min-h-11" onSelect={() => choose({ kind: 'inactivate', row: r })}>Inativar</DropdownMenuItem>
                : <DropdownMenuItem className="min-h-11" onSelect={() => choose({ kind: 'reactivate', row: r })}>Reativar</DropdownMenuItem>}
              {r.deleteBlock ? (
                <>
                  <DropdownMenuItem className="min-h-11" disabled data-testid="delete-disabled" aria-describedby={`delete-blocked-${r.id}`}>Excluir</DropdownMenuItem>
                  {/* O motivo fica fora do item desabilitado, que esmaece o texto: aqui ele usa o texto secundário legível. */}
                  <p id={`delete-blocked-${r.id}`} className="-mt-1 max-w-[16rem] px-2 pb-2 text-xs text-muted-foreground" data-testid="delete-blocked-reason">{r.deleteBlock}</p>
                </>
              ) : (
                <DropdownMenuItem className="min-h-11 text-destructive" onSelect={() => choose({ kind: 'delete', row: r })}>Excluir</DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </span>
      ),
    },
  ];

  const texts = confirm && {
    inactivate: { title: `Inativar ${confirm.row.name}?`, body: 'O professor sai da lista de ativos e da folha a partir do mês seguinte à saída. O cadastro é mantido.', action: 'Inativar' },
    reactivate: { title: `Reativar ${confirm.row.name}?`, body: 'O professor volta para a lista de ativos e para a folha.', action: 'Reativar' },
    delete: { title: `Excluir ${confirm.row.name}?`, body: 'O cadastro do professor será apagado. Esta ação não pode ser desfeita.', action: 'Excluir' },
  }[confirm.kind];

  return (
    <>
      <DataTable dense columns={columns} rows={rows} rowKey={(r) => r.id} sort={sort} onSortChange={onSortChange} loading={loading} emptyMessage={emptyMessage} />
      {!loading && rows.length > 0 && <p className="text-xs text-muted-foreground" data-testid="nota-folha">{PAYROLL_FOOTNOTE}</p>}
      <AlertDialog open={!!confirm} onOpenChange={(open) => !open && !busy && setConfirm(null)}>
        <AlertDialogContent data-testid={confirm ? `confirm-${confirm.kind}` : undefined}>
          {texts && (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle>{texts.title}</AlertDialogTitle>
                <AlertDialogDescription>{texts.body}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel className="h-11" disabled={busy}>Voltar</AlertDialogCancel>
                <Button type="button" className="h-11" variant={confirm?.kind === 'reactivate' ? 'default' : 'destructive'} disabled={busy} onClick={run}>
                  {busy ? 'Salvando…' : texts.action}
                </Button>
              </AlertDialogFooter>
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
