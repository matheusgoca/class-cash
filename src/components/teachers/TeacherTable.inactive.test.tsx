// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { TeacherTable } from './TeacherTable';
import { buildTeacherRows } from '@/lib/teacherList';

afterEach(cleanup);

const prof = (over: Record<string, unknown>) => ({
  id: 'p', full_name: 'Professor', email: 'p@exemplo.test', salary: 1000, status: 'active', created_at: '2026-01-01T00:00:00Z', inactive_since: null, ...over,
});
const renderTable = (teachers: ReturnType<typeof prof>[], links: { teacher_id: string; classes: { id: string; name: string } }[] = []) =>
  render(
    <TeacherTable rows={buildTeacherRows({ teachers: teachers as never, links, today: '2026-12-08' })} onEdit={vi.fn()} onInactivate={vi.fn()} onReactivate={vi.fn()}
      onDelete={vi.fn()} sort={null} onSortChange={vi.fn()} emptyMessage="vazio" />,
  );

describe('TeacherTable: situação do professor', () => {
  it('inativo com data: "Inativo desde dd/mm/aaaa" em tom neutro', () => {
    renderTable([prof({ id: '1', status: 'inactive', inactive_since: '2026-12-15' })]);
    expect(screen.getByText('Inativo desde 15/12/2026').getAttribute('data-tone')).toBe('neutro');
  });

  it('inativo antigo, sem data: "Inativo (sem data)"', () => {
    renderTable([prof({ id: '1', status: 'inactive', inactive_since: null })]);
    expect(screen.getByText('Inativo (sem data)').getAttribute('data-tone')).toBe('neutro');
  });

  it('ativo continua "Ativo" em sucesso, sem data', () => {
    renderTable([prof({ id: '1', status: 'active', inactive_since: '2026-12-15' })]);
    const badge = screen.getByText('Ativo');
    expect(badge.getAttribute('data-tone')).toBe('sucesso');
    expect(screen.queryByText(/Inativo/)).toBeNull();
  });
});

describe('TeacherTable: turmas, salário e nota', () => {
  it('turmas viram chips, com "+N" quando passam de duas', () => {
    const links = ['1', '2', '3', '4'].map((c) => ({ teacher_id: '1', classes: { id: c, name: `Turma ${c}` } }));
    renderTable([prof({ id: '1' })], links);
    expect(screen.getByText('Turma 1')).toBeTruthy();
    expect(screen.getByText('Turma 2')).toBeTruthy();
    expect(screen.queryByText('Turma 3')).toBeNull();
    expect(screen.getByText('+2').getAttribute('title')).toBe('Turma 3, Turma 4');
  });

  it('sem turma mostra o texto "Sem turma"', () => {
    renderTable([prof({ id: '1' })]);
    expect(screen.getAllByText('Sem turma').length).toBeGreaterThan(0);
  });

  it('cabeçalho "Salário atual"; inativo com valor esmaecido; nota da folha aparece', () => {
    renderTable([prof({ id: '1', salary: 2500 }), prof({ id: '2', full_name: 'Outro', status: 'inactive', inactive_since: '2026-11-02', salary: 1800 })]);
    expect(screen.getAllByText('Salário atual').length).toBeGreaterThan(0);
    expect(screen.queryByText('Salário')).toBeNull();
    expect(screen.getByTestId('salario-fora-da-folha').textContent).toMatch(/1\.800,00/);
    // Sem negrito próprio: no cartão estreito o valor herda font-bold, e o inativo precisa ficar secundário como na tabela.
    expect(screen.getByTestId('salario-fora-da-folha').className).toContain('font-normal');
    expect(screen.getByTestId('salario-fora-da-folha').className).toContain('text-muted-foreground');
    expect(screen.getByTestId('nota-folha').textContent).toBe('A folha considera só professores ativos.');
  });
});
