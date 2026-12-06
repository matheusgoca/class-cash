// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { ClassTable } from './ClassTable';

const turma = (over: Record<string, unknown>) => ({ id: 't1', name: 'Turma A', color: '#000', max_capacity: 10, student_count: 0, ...over });
const renderTable = (cls: ReturnType<typeof turma>, onDelete = vi.fn()) =>
  render(<ClassTable classes={[cls] as never} onEdit={vi.fn()} onDelete={onDelete} searchTerm="" onSearchChange={vi.fn()} />);

afterEach(() => cleanup());

describe('ClassTable: status de ocupação', () => {
  it('sem capacidade: "Capacidade não definida", sem "Quase Lotada" nem divisão', () => {
    renderTable(turma({ max_capacity: null, student_count: 5 }));
    expect(screen.getByText('Capacidade não definida')).toBeTruthy();
    expect(screen.queryByText('Quase Lotada')).toBeNull();
    expect(screen.getByText('5/—')).toBeTruthy();
  });

  it('9 de 10: Quase Lotada', () => {
    renderTable(turma({ student_count: 9 }));
    expect(screen.getByText('Quase Lotada')).toBeTruthy();
    expect(screen.getByText('9/10')).toBeTruthy();
  });

  // Tom pela lotação: acima da capacidade, lotada ou quase, boa, baixa ou vazia.
  it.each([
    [11, 'Quase Lotada', 'perigo'],
    [10, 'Quase Lotada', 'informativo'],
    [9, 'Quase Lotada', 'informativo'],
    [8, 'Moderada', 'sucesso'],
    [7, 'Moderada', 'sucesso'],
    [6, 'Disponível', 'atencao'],
    [0, 'Disponível', 'atencao'],
  ])('%i de 10: "%s" em tom %s', (student_count, texto, tom) => {
    renderTable(turma({ student_count }));
    expect(screen.getByText(texto).getAttribute('data-tone')).toBe(tom);
  });

  it('sem capacidade: o selo continua local', () => {
    renderTable(turma({ max_capacity: null, student_count: 5 }));
    expect(screen.getByText('Capacidade não definida').getAttribute('data-tone')).toBeNull();
  });

  it('o botão de excluir tem rótulo e a confirmação sempre chama a verificação', () => {
    const onDelete = vi.fn();
    renderTable(turma({ student_count: 3 }), onDelete);
    fireEvent.click(screen.getByRole('button', { name: 'Excluir turma Turma A' }));
    fireEvent.click(screen.getByRole('button', { name: 'Excluir' }));
    expect(onDelete).toHaveBeenCalledWith('t1');
  });
});
