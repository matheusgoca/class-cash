// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const toast = vi.fn();
const updates: Record<string, unknown>[] = [];
vi.mock('@/integrations/supabase/client', () => {
  const chain = () => {
    const c: Record<string, unknown> = new Proxy({}, { get: (_t, prop: string) => {
      if (prop === 'then') return (res: (v: unknown) => unknown) => res({ data: [], error: null });
      return (...args: unknown[]) => {
        if (prop === 'update') updates.push(args[0] as Record<string, unknown>);
        return c;
      };
    } });
    return c;
  };
  return { supabase: { rpc: vi.fn(), from: () => chain() } };
});
vi.mock('@/contexts/SchoolContext', () => ({ useSchool: () => ({ schoolId: 'escola-1' }) }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }));
vi.mock('@/lib/generateTuitions', () => ({ generateTuitions: vi.fn().mockResolvedValue({ inserted: 0 }) }));

import { ContractForm } from './ContractForm';

// O Select do Radix usa APIs de ponteiro e rolagem que o jsdom não tem.
Element.prototype.hasPointerCapture = () => false;
Element.prototype.scrollIntoView = () => {};

const contract = (status: string) => ({
  id: 'k1', student_id: 's1', class_id: null, period: 'meio_periodo', start_date: '2031-01-01', end_date: '2031-12-31',
  monthly_amount: 1000, discount: 0, due_day: 10, status,
});

beforeEach(() => { toast.mockReset(); updates.length = 0; });
afterEach(() => cleanup());

const renderForm = (status?: string) =>
  render(<ContractForm contract={status ? contract(status) : undefined} onSubmit={vi.fn()} onCancel={vi.fn()} />);
const statusField = () => screen.getByTestId('contract-status');
const salvar = async () => {
  fireEvent.click(screen.getByRole('button', { name: /Atualizar Contrato/ }));
  await waitFor(() => expect(updates.length).toBe(1));
};

describe('ContractForm: cancelar e suspender só pelo menu', () => {
  it('contrato novo: status só de leitura "Ativo"', () => {
    renderForm();
    expect(statusField().textContent).toContain('Ativo');
    expect(within(statusField()).queryByRole('combobox')).toBeNull();
  });

  it.each([['active', 'Ativo'], ['cancelled', 'Cancelado']])('edição de contrato %s: status só de leitura', (status, label) => {
    renderForm(status);
    expect(statusField().textContent).toContain(label);
    expect(within(statusField()).queryByRole('combobox')).toBeNull();
  });

  it('contrato suspenso: pode voltar para Ativo, sem a opção Cancelado', async () => {
    const user = userEvent.setup();
    renderForm('suspended');
    await user.click(within(statusField()).getByRole('combobox'));
    expect((await screen.findAllByRole('option')).map((o) => o.textContent)).toEqual(['Suspenso', 'Ativo']);
  });

  it.each(['active', 'suspended', 'cancelled'])('salvar contrato %s sem mudar o status não regrava o status', async (status) => {
    renderForm(status);
    await salvar();
    expect(updates[0]).not.toHaveProperty('status');
  });

  it('reativar pelo formulário grava status active', async () => {
    const user = userEvent.setup();
    renderForm('suspended');
    await user.click(within(statusField()).getByRole('combobox'));
    await user.click(await screen.findByRole('option', { name: 'Ativo' }));
    await salvar();
    expect(updates[0]).toMatchObject({ status: 'active' });
  });
});
