// Tabela de Alunos no padrão (PR 9a): DataTable (cartão abaixo de 640 px), situação financeira pela regra única
// (src/lib/studentList.ts), ações com texto, editar e menu "…" com Inativar/Reativar e Excluir.
// O menu é controlado: a confirmação só abre depois que o menu fechou (onCloseAutoFocus), como em Contratos e Serviços.
import { useRef, useState } from 'react';
import { MoreHorizontal, Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { StatusBadge, type StatusTone } from '@/components/base/StatusBadge';
import { DataTable, type DataColumn } from '@/components/base/DataTable';
import { RENEGOTIATE_BUTTON } from '@/lib/actionStyles';
import { formatMoney } from '@/lib/format';
import { NO_CONTRACT_LABEL, SORT_VALUES, lateLabel, type FinanceKind, type StudentRow } from '@/lib/studentList';
import type { SortState } from '@/lib/tableState';
import { cn } from '@/lib/utils';

const FINANCE: Record<Exclude<FinanceKind, 'inativo'>, { label: string; tone: StatusTone }> = {
  'em-dia': { label: 'Em dia', tone: 'sucesso' },
  atrasada: { label: 'Atrasada', tone: 'perigo' },
  bolsa: { label: 'Bolsa 100%', tone: 'informativo' },
  'sem-contrato': { label: 'Sem contrato', tone: 'atencao' },
};

export const INACTIVATE_WARNING =
  'O contrato continua vigente e as mensalidades futuras continuam sendo geradas. Para encerrar, cancele o contrato em Contratos.';
export const DELETE_BLOCKED = 'Aluno com histórico: use Inativar';

type Confirm = { kind: 'inactivate' | 'reactivate' | 'delete'; row: StudentRow } | null;

interface Props {
  rows: StudentRow[];
  today: string;
  /** Perfil que pode inativar, excluir, renegociar e abrir Contratos (owner, admin, financeiro). */
  canManage: boolean;
  /** Contrato vigente ou agendado: o aviso do Inativar. */
  hasOpenContract: (row: StudentRow) => boolean;
  onEdit: (row: StudentRow) => void;
  onViewContract: (row: StudentRow) => void;
  onRenegotiate: (row: StudentRow) => void;
  onInactivate: (row: StudentRow) => Promise<boolean>;
  onReactivate: (row: StudentRow) => Promise<boolean>;
  onDelete: (row: StudentRow) => Promise<boolean>;
  sort: SortState | null;
  onSortChange: (sort: SortState | null) => void;
  loading?: boolean;
  emptyMessage: string;
}

export function StudentTable({
  rows, today, canManage, hasOpenContract, onEdit, onViewContract, onRenegotiate, onInactivate, onReactivate, onDelete,
  sort, onSortChange, loading, emptyMessage,
}: Props) {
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

  const columns: DataColumn<StudentRow>[] = [
    { key: 'aluno', header: 'Aluno', card: 'title', sortValue: SORT_VALUES.aluno, cell: (r) => <span className="font-medium">{r.name}</span> },
    { key: 'turma', header: 'Turma', sortValue: SORT_VALUES.turma, cell: (r) => r.className ?? <span className="text-muted-foreground">Sem turma</span> },
    {
      key: 'mensalidade',
      header: 'Mensalidade',
      align: 'right',
      card: 'value',
      sortValue: SORT_VALUES.mensalidade,
      cell: (r) =>
        r.monthly !== null ? formatMoney(r.monthly) : <span className="text-sm font-normal text-muted-foreground">{r.reason ? NO_CONTRACT_LABEL[r.reason] : '—'}</span>,
    },
    {
      key: 'situacao',
      header: 'Situação financeira',
      card: 'status',
      sortValue: SORT_VALUES.situacao,
      cell: (r) =>
        r.finance === 'inativo' ? (
          <span className="text-muted-foreground">—</span>
        ) : (
          <span className="inline-flex flex-col items-start gap-0.5">
            <StatusBadge tone={FINANCE[r.finance].tone}>{FINANCE[r.finance].label}</StatusBadge>
            {r.overdue && <span className="text-xs text-tone-alerta">{lateLabel(r.overdue.oldestDue, today)}</span>}
          </span>
        ),
    },
    {
      key: 'contato',
      header: 'Contato',
      cell: (r) =>
        r.email || r.phone ? (
          <span className="inline-flex flex-col text-sm leading-tight">
            {r.email && <span className="[overflow-wrap:anywhere]">{r.email}</span>}
            {r.phone && <span className="text-muted-foreground">{r.phone}</span>}
          </span>
        ) : (
          <span className="text-sm text-muted-foreground" data-testid="sem-contato">Sem contato</span>
        ),
    },
    {
      key: 'status',
      header: 'Status',
      sortValue: SORT_VALUES.status,
      cell: (r) => <StatusBadge tone={r.active ? 'sucesso' : 'neutro'}>{r.active ? 'Ativo' : 'Inativo'}</StatusBadge>,
    },
    {
      key: 'acoes',
      header: 'Ações',
      cell: (r) => (
        <span className="inline-flex flex-wrap items-center gap-1">
          {canManage && r.hasAnyContract && (
            <Button type="button" variant="outline" className="h-11" aria-label={`Ver contrato de ${r.name}`} onClick={() => onViewContract(r)}>
              Ver contrato
            </Button>
          )}
          {canManage && r.overdue && (
            <Button type="button" className={cn('h-11', RENEGOTIATE_BUTTON)} aria-label={`Renegociar ${r.name}`} onClick={() => onRenegotiate(r)}>
              Renegociar
            </Button>
          )}
          <Button type="button" variant="ghost" className="h-11 w-11 p-0" aria-label={`Editar ${r.name}`} onClick={() => onEdit(r)}>
            <Pencil className="h-4 w-4" aria-hidden="true" />
          </Button>
          {canManage && (
            <DropdownMenu open={menuFor === r.id} onOpenChange={(open) => setMenuFor(open ? r.id : null)}>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="ghost" className="h-11 w-11 p-0" aria-label={`Mais ações: ${r.name}`}>
                  <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" onCloseAutoFocus={openQueued}>
                {r.active ? (
                  <DropdownMenuItem className="min-h-11" onSelect={() => choose({ kind: 'inactivate', row: r })}>Inativar</DropdownMenuItem>
                ) : (
                  <DropdownMenuItem className="min-h-11" onSelect={() => choose({ kind: 'reactivate', row: r })}>Reativar</DropdownMenuItem>
                )}
                {r.hasHistory ? (
                  <DropdownMenuItem className="min-h-11 flex-col items-start gap-0" disabled data-testid="delete-disabled">
                    <span>Excluir</span>
                    <span className="text-xs text-muted-foreground">{DELETE_BLOCKED}</span>
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem className="min-h-11 text-destructive" onSelect={() => choose({ kind: 'delete', row: r })}>Excluir</DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </span>
      ),
    },
  ];

  const texts = confirm && {
    inactivate: {
      title: `Inativar ${confirm.row.name}?`,
      body: hasOpenContract(confirm.row)
        ? INACTIVATE_WARNING
        : 'O aluno sai da lista de ativos. O histórico (contratos, mensalidades e cobranças) é mantido.',
      action: 'Inativar',
    },
    reactivate: { title: `Reativar ${confirm.row.name}?`, body: 'O aluno volta para a lista de ativos.', action: 'Reativar' },
    delete: { title: `Excluir ${confirm.row.name}?`, body: 'O cadastro do aluno será apagado. Esta ação não pode ser desfeita.', action: 'Excluir' },
  }[confirm.kind];

  return (
    <>
      <DataTable columns={columns} rows={rows} rowKey={(r) => r.id} sort={sort} onSortChange={onSortChange} loading={loading} emptyMessage={emptyMessage} />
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
