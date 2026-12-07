// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { TeacherTable } from './TeacherTable';

afterEach(cleanup);

const prof = (over: Record<string, unknown>) => ({
  id: 'p', full_name: 'Professor', email: 'p@exemplo.test', salary: 1000, status: 'active', created_at: '2026-01-01T00:00:00Z', inactive_since: null, ...over,
});
const renderTable = (teachers: ReturnType<typeof prof>[]) =>
  render(<TeacherTable teachers={teachers as never} onEdit={vi.fn()} onDelete={vi.fn()} searchTerm="" onSearchChange={vi.fn()} />);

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
