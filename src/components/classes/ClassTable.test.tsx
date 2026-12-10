// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { ClassTable } from './ClassTable';
import type { ClassRow } from '@/lib/classList';

const row = (over: Partial<ClassRow> = {}): ClassRow => ({
  id: 't1', name: 'Turma A', color: '#112233', teachers: [], activeStudents: 5, capacity: 10, occupancyPct: 50,
  overCapacity: false, defaultRate: null, oldOverdueStudents: 0, status: 'warning', ...over,
});
const renderTable = (rows: ClassRow[], onDelete = vi.fn().mockResolvedValue(true), onEdit = vi.fn()) =>
  render(
    <MemoryRouter>
      <ClassTable rows={rows} onEdit={onEdit} onDelete={onDelete} sort={null} onSortChange={vi.fn()} emptyMessage="Nenhuma turma" />
    </MemoryRouter>,
  );

afterEach(() => cleanup());

describe('ClassTable: Alunos/vagas', () => {
  it('capacidade vazia ou zero: "Sem capacidade", nunca "15/—"', () => {
    renderTable([row({ capacity: null, occupancyPct: null, activeStudents: 15, status: 'nodata' })]);
    expect(screen.getByTestId('sem-capacidade').textContent).toContain('Sem capacidade');
    expect(screen.getByTestId('sem-capacidade').textContent).toContain('15 alunos ativos');
    expect(document.body.textContent).not.toMatch(/\d+\s*\/\s*—/);
    expect(screen.queryByTestId('ocupacao-barra')).toBeNull();
  });

  it('com capacidade: "N/M" e barra proporcional', () => {
    renderTable([row({ activeStudents: 9, occupancyPct: 90 })]);
    expect(screen.getByTestId('ocupacao').textContent).toContain('9/10');
    expect(screen.getByTestId('ocupacao-barra').style.width).toBe('90%');
    expect(screen.getByTestId('ocupacao-barra').getAttribute('data-alert')).toBeNull();
  });

  it('acima da capacidade: barra cheia em cor de alerta e texto, com o selo de saúde do Dashboard', () => {
    renderTable([row({ activeStudents: 12, occupancyPct: 120, overCapacity: true, status: 'excellent' })]);
    const bar = screen.getByTestId('ocupacao-barra');
    expect(bar.style.width).toBe('100%');
    expect(bar.getAttribute('data-alert')).toBe('true');
    expect(bar.className).toContain('bg-tone-alerta');
    expect(screen.getByTestId('acima-da-capacidade').textContent).toBe('Acima da capacidade');
    expect(screen.getByText('Excelente').getAttribute('data-tone')).toBe('excelente');
  });
});

describe('ClassTable: saúde, professores e inadimplência', () => {
  it.each([
    ['critical', 'Crítico', 'perigo'],
    ['warning', 'Atenção', 'atencao'],
    ['good', 'Bom', 'sucesso'],
    ['excellent', 'Excelente', 'excelente'],
    ['nodata', 'Sem dados', 'neutro'],
  ] as const)('%s: selo "%s" em tom %s (o do Dashboard)', (status, texto, tom) => {
    renderTable([row({ status })]);
    expect(screen.getByText(texto).getAttribute('data-tone')).toBe(tom);
  });

  it('turma sem professor', () => {
    renderTable([row()]);
    expect(screen.getByTestId('sem-professor').textContent).toBe('Sem professor');
  });

  it('um professor e vários professores (+N com os nomes escondidos)', () => {
    renderTable([
      row({ id: 'a', name: 'Uma', teachers: [{ id: 't', name: 'Ana' }] }),
      row({ id: 'b', name: 'Várias', teachers: [{ id: 'x', name: 'Ana' }, { id: 'y', name: 'Bia' }, { id: 'z', name: 'Caio' }, { id: 'w', name: 'Dora' }] }),
    ]);
    const chips = screen.getAllByTestId('professores');
    expect(chips[0].textContent).toBe('Ana');
    expect(chips[1].textContent).toBe('AnaBia+2');
    expect(within(chips[1]).getByLabelText('mais 2: Caio, Dora')).toBeTruthy();
  });

  it('inadimplência: percentual com tom de alerta; sem histórico nunca vira 0%', () => {
    renderTable([row({ id: 'a', defaultRate: 40 }), row({ id: 'b', defaultRate: 20 }), row({ id: 'c', defaultRate: 2 }), row({ id: 'd', defaultRate: null })]);
    const cells = screen.getAllByTestId('inadimplencia');
    expect(cells.map((c) => c.textContent)).toEqual(['40,0%', '20,0%', '2,0%', 'Sem histórico de cobrança']);
    expect(cells[0].className).toContain('text-tone-alerta');
    expect(cells[1].className).toContain('text-tone-hoje');
    expect(cells[2].className).not.toMatch(/text-tone/);
  });

  it('o cabeçalho diz 3 meses', () => {
    renderTable([row()]);
    expect(screen.getByRole('columnheader', { name: /Inadimplência 3 meses/ })).toBeTruthy();
  });
});

describe('ClassTable: ações', () => {
  it('"Ver saúde" leva ao Dashboard com a turma na URL; Editar chama onEdit', () => {
    const onEdit = vi.fn();
    renderTable([row({ id: 'abc 1' })], undefined, onEdit);
    expect(screen.getByRole('link', { name: 'Ver saúde: Turma A' }).getAttribute('href')).toBe('/?turma=abc%201');
    fireEvent.click(screen.getByRole('button', { name: 'Editar Turma A' }));
    expect(onEdit).toHaveBeenCalledTimes(1);
  });

  it('Excluir fica no menu "…" e só exclui depois da confirmação', async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn().mockResolvedValue(true);
    renderTable([row()], onDelete);
    await user.click(screen.getByRole('button', { name: 'Mais ações: Turma A' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Excluir' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(onDelete).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Excluir' }));
    expect(onDelete).toHaveBeenCalledWith(expect.objectContaining({ id: 't1' }));
  });

  it('botões com 44 px de altura', () => {
    renderTable([row()]);
    for (const name of ['Editar Turma A', 'Mais ações: Turma A']) {
      expect(screen.getByRole('button', { name }).className).toContain('h-11');
    }
    expect(screen.getByRole('link', { name: 'Ver saúde: Turma A' }).className).toContain('h-11');
  });
});
