// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Dialog } from '@/components/ui/dialog';
import { ClassForm } from './ClassForm';

vi.mock('@/contexts/SchoolContext', () => ({ useSchool: () => ({ school: { id: 's1', segments: [] } }) }));
vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });

const turma = (max_capacity: number | null) => ({ id: 'c1', name: 'Turma A', color: '#3B82F6', grade: null, max_capacity, class_teachers: [] });

const open = (classData?: ReturnType<typeof turma>) => {
  const onSubmit = vi.fn().mockResolvedValue(undefined);
  render(
    <Dialog open>
      <ClassForm classData={classData} onSubmit={onSubmit} onCancel={vi.fn()} teachers={[]} />
    </Dialog>,
  );
  return onSubmit;
};
const field = () => screen.getByLabelText('Capacidade máxima') as HTMLInputElement;
const save = () => fireEvent.submit(field().closest('form')!);
const type = (value: string) => {
  fireEvent.change(field(), { target: { value } });
  fireEvent.blur(field());
};

afterEach(() => cleanup());

describe('ClassForm: capacidade', () => {
  it('turma sem capacidade: campo vazio com placeholder, e salvar mantém null', async () => {
    const onSubmit = open(turma(null));
    expect(field().value).toBe('');
    expect(field().placeholder).toBe('Não definida');
    fireEvent.blur(field());
    expect(field().value).toBe('');
    save();
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0].max_capacity).toBeNull();
  });

  it('turma nova sem preencher: null, sem valor inventado', async () => {
    const onSubmit = open();
    expect(field().value).toBe('');
    fireEvent.change(screen.getByLabelText(/Nome da [Tt]urma/), { target: { value: 'Turma B' } });
    save();
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0].max_capacity).toBeNull();
  });

  it('com capacidade: mostra e grava o número', async () => {
    const onSubmit = open(turma(25));
    expect(field().value).toBe('25');
    type('32');
    save();
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0].max_capacity).toBe(32);
  });

  it('apagar a capacidade grava null', async () => {
    const onSubmit = open(turma(25));
    type('');
    save();
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0].max_capacity).toBeNull();
  });

  it.each(['0', '-3', '1.5', '2,5', 'abc'])('"%s" é recusado com mensagem clara', async (value) => {
    const onSubmit = open(turma(25));
    type(value);
    save();
    expect(await screen.findByText('A capacidade precisa ser um número inteiro maior que zero.')).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('acima do limite do formulário também explica', async () => {
    const onSubmit = open(turma(25));
    type('51');
    save();
    expect(await screen.findByText('A capacidade máxima é 50. Deixe em branco se não houver limite definido.')).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
