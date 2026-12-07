// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';

// Erros da edição de contrato: a mensagem de permissão é a do contrato (não a das preferências de notificação) e a
// falha ao gerar mensalidades depois de salvar aparece ao usuário (antes era ignorada e a tela dizia "sucesso").
const rpc = vi.fn();
const toast = vi.fn();
const generate = vi.fn();
vi.mock('@/integrations/supabase/client', () => {
  // Qualquer encadeamento devolve a mesma cadeia; o await responde lista vazia sem erro.
  const chain = (): unknown => new Proxy({}, {
    get: (_t, prop: string) => (prop === 'then' ? (res: (v: unknown) => unknown) => res({ data: [], error: null }) : () => chain()),
  });
  return { supabase: { rpc: (...a: unknown[]) => rpc(...a), from: () => chain() } };
});
vi.mock('@/contexts/SchoolContext', () => ({ useSchool: () => ({ schoolId: 'escola-1' }) }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }));
vi.mock('@/lib/generateTuitions', () => ({ generateTuitions: (...a: unknown[]) => generate(...a) }));

import { ContractForm } from './ContractForm';

const base = {
  id: 'k1', student_id: 's1', class_id: null, period: 'meio_periodo', start_date: '2031-01-01', end_date: '2031-12-31',
  monthly_amount: 1000, discount: 0, due_day: 10,
};

beforeEach(() => { rpc.mockReset(); toast.mockReset(); generate.mockReset(); generate.mockResolvedValue({ inserted: 0 }); });
afterEach(() => cleanup());

describe('ContractForm: erros que o usuário precisa ver', () => {
  it('sem permissão para mudar o valor: mensagem de contrato, não a das preferências de notificação', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'NOT_ALLOWED', code: '42501' } });
    const onSubmit = vi.fn();
    render(<ContractForm contract={{ ...base, status: 'active' }} onSubmit={onSubmit} onCancel={vi.fn()} />);
    fireEvent.change(document.getElementById('monthly_amount') as HTMLInputElement, { target: { value: '1100' } });
    fireEvent.click(screen.getByRole('button', { name: /Atualizar Contrato/ }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' })));
    const description = toast.mock.calls.at(-1)![0].description as string;
    expect(description).toMatch(/permissão para alterar o valor de contratos/);
    expect(description).not.toMatch(/notificação/);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('contrato salvo mas mensalidades não geradas: aviso de erro, sem "sucesso"', async () => {
    generate.mockResolvedValue({ inserted: 0, error: 'falha ao inserir' });
    const onSubmit = vi.fn();
    render(<ContractForm contract={{ ...base, status: 'active' }} onSubmit={onSubmit} onCancel={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Atualizar Contrato/ }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Contrato salvo, mensalidades não geradas', variant: 'destructive',
    })));
    expect(toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: 'Sucesso' }));
    expect(onSubmit).toHaveBeenCalled();
  });
});
