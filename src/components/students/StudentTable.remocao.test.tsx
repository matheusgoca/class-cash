// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { StudentTable } from './StudentTable';

const aluno = (over: Record<string, unknown>) => ({ id: 'a1', full_name: 'Ana', birth_date: '2015-03-10', status: 'active', ...over });
const renderTable = (s: ReturnType<typeof aluno>, props: { canRemove?: boolean } = {}) => {
  const onDelete = vi.fn();
  const onInactivate = vi.fn();
  render(
    <StudentTable students={[s] as never} classes={[]} onEdit={vi.fn()} onDelete={onDelete} onInactivate={onInactivate}
      searchTerm="" onSearchChange={vi.fn()} classFilter="all" onClassFilterChange={vi.fn()} {...props} />,
  );
  return { onDelete, onInactivate };
};
const excluir = () => screen.queryByRole('button', { name: 'Excluir aluno Ana' });
const inativar = () => screen.queryByRole('button', { name: 'Inativar aluno Ana' });

afterEach(() => cleanup());

describe('StudentTable: excluir ou inativar', () => {
  it('sem vínculo: oferece Excluir, não Inativar', () => {
    const { onDelete } = renderTable(aluno({ hasHistory: false }));
    expect(inativar()).toBeNull();
    fireEvent.click(excluir()!);
    fireEvent.click(screen.getByRole('button', { name: 'Excluir' }));
    expect(onDelete).toHaveBeenCalledWith('a1');
  });

  it('com vínculo: Inativar no lugar, com confirmação', () => {
    const { onInactivate, onDelete } = renderTable(aluno({ hasHistory: true }));
    expect(excluir()).toBeNull();
    fireEvent.click(inativar()!);
    expect(onInactivate).not.toHaveBeenCalled();
    expect(screen.getByText(/Contratos e mensalidades não são alterados/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Inativar' }));
    expect(onInactivate).toHaveBeenCalledWith('a1');
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('histórico desconhecido (verificação falhou): nunca oferece Excluir', () => {
    renderTable(aluno({}));
    expect(excluir()).toBeNull();
    expect(inativar()).toBeTruthy();
  });

  it('aluno já inativo com histórico: nenhuma das duas ações', () => {
    renderTable(aluno({ hasHistory: true, status: 'inactive' }));
    expect(excluir()).toBeNull();
    expect(inativar()).toBeNull();
  });

  it('perfil sem permissão: nenhuma das duas ações', () => {
    renderTable(aluno({ hasHistory: false }), { canRemove: false });
    expect(excluir()).toBeNull();
    expect(inativar()).toBeNull();
  });
});
