// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Dialog } from '@/components/ui/dialog';
import { TeacherForm } from './TeacherForm';

vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });

// Hoje fixo (São Paulo): 06/12/2026. Só o Date, para não travar o userEvent nem o Radix.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-06T15:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const professor = (over: Record<string, unknown> = {}) => ({
  id: 'p1', full_name: 'Professor Teste', email: 'prof@exemplo.test', phone: '', salary: 3000, status: 'inactive', inactive_since: null, ...over,
});

const open = (teacher?: ReturnType<typeof professor>) => {
  const onSubmit = vi.fn().mockResolvedValue(undefined);
  render(
    <Dialog open>
      <TeacherForm teacher={teacher} onSubmit={onSubmit} onCancel={vi.fn()} />
    </Dialog>,
  );
  return onSubmit;
};
const field = () => screen.getByLabelText('Inativo desde') as HTMLInputElement;
const save = () => fireEvent.submit(screen.getByLabelText('Email').closest('form')!);
const setDate = (value: string) => fireEvent.change(field(), { target: { value } });

describe('TeacherForm: campo "Inativo desde"', () => {
  it('professor novo (ativo) e professor ativo não mostram o campo', () => {
    open();
    expect(screen.queryByLabelText('Inativo desde')).toBeNull();
    cleanup();
    open(professor({ status: 'active' }));
    expect(screen.queryByLabelText('Inativo desde')).toBeNull();
  });

  it('professor inativo mostra o campo, com a data gravada e sem aceitar o futuro no seletor', () => {
    open(professor({ inactive_since: '2026-11-20' }));
    expect(field().value).toBe('2026-11-20');
    expect(field().max).toBe('2026-12-06');
  });

  it('vazio é permitido: salva com inactive_since nulo (o banco grava hoje)', async () => {
    const onSubmit = open(professor());
    expect(field().value).toBe('');
    save();
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ status: 'inactive', inactive_since: null });
  });

  it('data passada é aceita e vai no envio', async () => {
    const onSubmit = open(professor());
    setDate('2026-10-15');
    save();
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0].inactive_since).toBe('2026-10-15');
  });

  it('a data de hoje é aceita', async () => {
    const onSubmit = open(professor());
    setDate('2026-12-06');
    save();
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
  });

  it('data futura é bloqueada, com mensagem, e nada é enviado', async () => {
    const onSubmit = open(professor());
    setDate('2026-12-07');
    save();
    expect(await screen.findByText('A data não pode ser no futuro.')).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('professor ativo salva sem data de inativação, mesmo que o registro tenha uma data antiga', async () => {
    const onSubmit = open(professor({ status: 'active', inactive_since: '2026-01-10' }));
    save();
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0].inactive_since).toBeNull();
  });
});
