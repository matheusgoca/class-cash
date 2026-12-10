// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StudentTable, INACTIVATE_WARNING, DELETE_BLOCKED } from './StudentTable';
import type { StudentRow } from '@/lib/studentList';

// Tabela de Alunos (PR 9a). Substitui os testes da tabela antiga: a coluna Mensalidade continua só com o valor do
// contrato vigente (nunca valor legado do cadastro) e Excluir continua liberado só para aluno sem vínculo.
vi.setConfig({ testTimeout: 15_000 });
const TODAY = '2026-12-08';
const row = (over: Partial<StudentRow> = {}): StudentRow => ({
  id: 'a1', name: 'Ana', email: null, phone: null, active: true, classId: 'c1', className: '5º A', contract: null, reason: 'sem',
  hasAnyContract: false, monthly: null, scholarship: false, overdue: null, finance: 'sem-contrato', hasHistory: false, ...over,
});
const withContract = (over: Partial<StudentRow> = {}) =>
  row({ contract: { id: 'k', student_id: 'a1', status: 'active', start_date: '2026-01-01', end_date: '2026-12-31', final_amount: 540, monthly_amount: 600, discount: 10 },
    reason: null, hasAnyContract: true, monthly: 540, finance: 'em-dia', hasHistory: true, ...over });

const renderTable = (rows: StudentRow[], props: { canManage?: boolean; open?: boolean; showFinance?: boolean } = {}) => {
  const handlers = {
    onEdit: vi.fn(), onViewContract: vi.fn(), onRenegotiate: vi.fn(),
    onInactivate: vi.fn(async () => true), onReactivate: vi.fn(async () => true), onDelete: vi.fn(async () => true),
  };
  render(
    <StudentTable rows={rows} today={TODAY} canManage={props.canManage ?? true} showFinance={props.showFinance} hasOpenContract={() => props.open ?? false}
      sort={null} onSortChange={vi.fn()} emptyMessage="Nada" {...handlers} />,
  );
  return handlers;
};
const menu = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByRole('button', { name: 'Mais ações: Ana' }));
  return screen.findAllByRole('menuitem');
};

afterEach(() => cleanup());

describe('StudentTable: Mensalidade e situação', () => {
  it('com contrato vigente: o valor final do contrato', () => {
    renderTable([withContract()]);
    expect(screen.getByText(/R\$\s*540,00/)).toBeTruthy();
    expect(screen.getByText('Em dia')).toBeTruthy();
  });

  it('sem vigente: o motivo no lugar do valor, nunca a referência da turma', () => {
    renderTable([row({ reason: 'agendado', hasAnyContract: true })]);
    expect(screen.getByText('Contrato agendado')).toBeTruthy();
    expect(screen.queryByText(/R\$/)).toBeNull();
    expect(screen.queryByText(/ref\. turma/)).toBeNull();
  });

  it('IGNORA valores legados do cadastro (final_tuition_value e afins)', () => {
    renderTable([{ ...row(), final_tuition_value: 777, full_tuition_value: 800 } as StudentRow]);
    expect(screen.queryByText(/777|800/)).toBeNull();
  });

  it('atrasada: selo e "há N dias"', () => {
    renderTable([withContract({ finance: 'atrasada', overdue: { count: 1, value: 540, oldestDue: '2026-12-07', days: 1 } })]);
    expect(screen.getByText('Atrasada')).toBeTruthy();
    expect(screen.getByText('há 1 dia')).toBeTruthy();
  });

  it('inativo: situação "—" e status Inativo', () => {
    renderTable([row({ active: false, finance: 'inativo' })]);
    const cells = within(screen.getAllByRole('row')[1]).getAllByRole('cell');
    expect(cells[3].textContent).toBe('—');
    expect(screen.getByText('Inativo')).toBeTruthy();
  });

  it('sem e-mail nem telefone: "Sem contato" no texto secundário (token, não cinza solto)', () => {
    renderTable([row()]);
    expect(screen.getByTestId('sem-contato').className).toContain('text-muted-foreground');
  });
});

describe('StudentTable: excluir, inativar e reativar', () => {
  it('sem vínculo: Excluir habilitado, com confirmação', async () => {
    const user = userEvent.setup();
    const { onDelete } = renderTable([row()]);
    await menu(user);
    await user.click(screen.getByRole('menuitem', { name: 'Excluir' }));
    expect(onDelete).not.toHaveBeenCalled();
    await user.click(within(await screen.findByTestId('confirm-delete')).getByRole('button', { name: 'Excluir' }));
    await waitFor(() => expect(onDelete).toHaveBeenCalledWith(expect.objectContaining({ id: 'a1' })));
  });

  it('com vínculo (ou histórico desconhecido): Excluir desabilitado, com "use Inativar"', async () => {
    const user = userEvent.setup();
    renderTable([row({ hasHistory: true })]);
    await menu(user);
    const item = screen.getByTestId('delete-disabled');
    expect(item.getAttribute('aria-disabled')).toBe('true');
    expect(item.textContent).toBe('Excluir');
    // O motivo é um texto de apoio fora do item desabilitado (não herda o esmaecido), ligado ao item por aria-describedby.
    const reason = screen.getByTestId('delete-blocked-reason');
    expect(reason.textContent).toBe(DELETE_BLOCKED);
    expect(item.contains(reason)).toBe(false);
    expect(item.getAttribute('aria-describedby')).toBe(reason.id);
    expect(reason.className).toContain('text-muted-foreground');
    expect(reason.className).not.toMatch(/opacity/);
  });

  it('Inativar sem contrato aberto: aviso de histórico mantido', async () => {
    const user = userEvent.setup();
    const { onInactivate } = renderTable([row({ hasHistory: true })]);
    await menu(user);
    await user.click(screen.getByRole('menuitem', { name: 'Inativar' }));
    const dialog = await screen.findByTestId('confirm-inactivate');
    expect(dialog.textContent).toMatch(/histórico .* é mantido/);
    expect(dialog.textContent).not.toContain(INACTIVATE_WARNING);
    await user.click(within(dialog).getByRole('button', { name: 'Inativar' }));
    await waitFor(() => expect(onInactivate).toHaveBeenCalled());
  });

  it('Inativar com contrato vigente ou agendado: aviso de que o contrato continua', async () => {
    const user = userEvent.setup();
    renderTable([withContract()], { open: true });
    await menu(user);
    await user.click(screen.getByRole('menuitem', { name: 'Inativar' }));
    expect((await screen.findByTestId('confirm-inactivate')).textContent).toContain(INACTIVATE_WARNING);
  });

  it('falha (zero linhas): o diálogo continua aberto', async () => {
    const user = userEvent.setup();
    const handlers = renderTable([row({ active: false, finance: 'inativo', hasHistory: true })]);
    handlers.onReactivate.mockResolvedValueOnce(false);
    const items = await menu(user);
    expect(items.map((i) => i.textContent)).toEqual(['Reativar', 'Excluir']);
    await user.click(screen.getByRole('menuitem', { name: 'Reativar' }));
    const dialog = await screen.findByTestId('confirm-reactivate');
    await user.click(within(dialog).getByRole('button', { name: 'Reativar' }));
    await waitFor(() => expect(handlers.onReactivate).toHaveBeenCalled());
    expect(screen.getByTestId('confirm-reactivate')).toBeTruthy();
  });

  it('perfil sem permissão: nenhuma ação, nem Editar', () => {
    renderTable([withContract({ finance: 'atrasada', overdue: { count: 1, value: 1, oldestDue: '2026-12-01', days: 7 } })], { canManage: false });
    expect(screen.queryByRole('button', { name: /Mais ações/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Renegociar/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Ver contrato/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Editar Ana' })).toBeNull();
  });

  it('ações com 44 px', () => {
    renderTable([withContract({ finance: 'atrasada', overdue: { count: 1, value: 1, oldestDue: '2026-12-01', days: 7 } })]);
    for (const name of ['Ver contrato de Ana', 'Renegociar Ana', 'Editar Ana', 'Mais ações: Ana'])
      expect(screen.getByRole('button', { name }).className).toMatch(/\bh-11\b/);
  });
});

describe('StudentTable: linha (ajustes 1 e 2 do PR 9a)', () => {
  const late = { count: 1, value: 1, oldestDue: '2026-12-01', days: 7 };

  it('Ações numa linha só: sem quebra, e com Renegociar ou sem ele a estrutura é a mesma', () => {
    renderTable([withContract({ finance: 'atrasada', overdue: late })]);
    const wrap = screen.getByRole('button', { name: 'Renegociar Ana' }).parentElement!;
    expect(wrap.className).toContain('whitespace-nowrap');
    expect(wrap.className).toContain('flex-nowrap');
    expect(wrap.className).not.toContain('flex-wrap ');
    expect(within(wrap).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(
      ['Ver contrato de Ana', 'Renegociar Ana', 'Editar Ana', 'Mais ações: Ana']);
  });

  it('e-mail trunca com reticências e mostra o valor completo no title; telefone em linha própria', () => {
    renderTable([row({ email: 'responsavel.com.nome.muito.longo@exemplo.test', phone: '(11) 90000-0000' })]);
    const email = screen.getByText('responsavel.com.nome.muito.longo@exemplo.test');
    expect(email.getAttribute('title')).toBe('responsavel.com.nome.muito.longo@exemplo.test');
    expect(email.className).toContain('truncate');
    expect(email.className).not.toMatch(/overflow-wrap|break-/);
    const phone = screen.getByText('(11) 90000-0000');
    expect(phone.className).toContain('whitespace-nowrap');
    expect(phone.parentElement).toBe(email.parentElement);
    expect(phone).not.toBe(email);
  });

  it('contato real (só telefone, só e-mail ou os dois) usa o texto principal; só "Sem contato" é secundário', () => {
    for (const [over, texts] of [
      [{ phone: '(11) 90000-0000' }, ['(11) 90000-0000']],
      [{ email: 'a@exemplo.test' }, ['a@exemplo.test']],
      [{ email: 'a@exemplo.test', phone: '(11) 91111-1111' }, ['a@exemplo.test', '(11) 91111-1111']],
    ] as const) {
      cleanup();
      renderTable([row(over)]);
      for (const t of texts) expect(screen.getByText(t).className).not.toContain('text-muted-foreground');
      expect(screen.queryByTestId('sem-contato')).toBeNull();
    }
    cleanup();
    renderTable([row()]);
    expect(screen.getByTestId('sem-contato').className).toContain('text-muted-foreground');
  });
});

describe('StudentTable: sem dado financeiro', () => {
  it('sem as colunas Mensalidade e Situação financeira, e sem valores nem selos financeiros', () => {
    renderTable([withContract({ finance: 'atrasada', overdue: { count: 1, value: 1, oldestDue: '2026-12-01', days: 7 } })], { canManage: false, showFinance: false });
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent?.trim())).toEqual(['Aluno', 'Turma', 'Contato', 'Status', 'Ações']);
    expect(document.body.textContent).not.toMatch(/R\$|Atrasada|há \d+ dias?/);
  });
});
