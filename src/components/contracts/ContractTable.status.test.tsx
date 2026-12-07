// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const toast = vi.fn();
const rpc = vi.fn();
const writes: string[] = [];
let updateError: { message: string } | null = null;
vi.mock('@/integrations/supabase/client', () => {
  const chain = (table: string) => {
    const c: Record<string, unknown> = new Proxy({}, { get: (_t, prop: string) => {
      if (prop === 'then') return (res: (v: unknown) => unknown) => res({ data: [], error: updateError });
      return (...args: unknown[]) => {
        if (prop === 'update') writes.push(`${table}.update:${JSON.stringify(args[0])}`);
        return c;
      };
    } });
    return c;
  };
  return { supabase: { rpc: (...a: unknown[]) => rpc(...a), from: (t: string) => chain(t) } };
});
vi.mock('@/contexts/SchoolContext', () => ({ useSchool: () => ({ schoolId: 'escola-1' }) }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }));

import { ContractTable } from './ContractTable';

// Vigente em qualquer data real de execução (Agendado não oferece Suspender desde o #112).
const ativo = {
  id: 'k1', student_id: 's1', class_id: null, start_date: '2020-01-01', end_date: '2099-12-31', monthly_amount: 1000, discount: 0,
  status: 'active' as const, created_at: '', updated_at: '', students: { full_name: 'Ana' }, classes: null,
};

const onRefresh = vi.fn();
beforeEach(() => {
  toast.mockReset(); onRefresh.mockReset(); writes.length = 0; updateError = null;
  rpc.mockReset(); rpc.mockResolvedValue({ data: { cancelled_tuitions: 3 }, error: null });
});
afterEach(() => cleanup());

async function abrir(acao: 'Cancelar' | 'Suspender') {
  const user = userEvent.setup();
  render(<ContractTable data={[ativo]} loading={false} onEdit={vi.fn()} onRefresh={onRefresh} />);
  const buttons = (screen.getByText('Ana').closest('tr') as HTMLElement).querySelectorAll('button');
  await user.click(buttons[buttons.length - 1] as HTMLElement);
  await user.click(await screen.findByRole('menuitem', { name: acao }));
  return user;
}

describe('ContractTable: cancelar pede confirmação e usa a RPC transacional', () => {
  it('abre a confirmação com o efeito sobre as mensalidades e não grava nada antes', async () => {
    await abrir('Cancelar');
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog.textContent).toContain('mensalidades pendentes com vencimento futuro');
    expect(dialog.textContent).toContain('As atrasadas e as parcelas de renegociação permanecem');
    expect(rpc).not.toHaveBeenCalled();
    expect(writes).toEqual([]);
  });

  it('"Voltar" fecha sem gravar e a página continua clicável', async () => {
    const user = await abrir('Cancelar');
    await user.click(await screen.findByRole('button', { name: 'Voltar' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(rpc).not.toHaveBeenCalled();
    expect(writes).toEqual([]);
    expect(document.body.style.pointerEvents).not.toBe('none');
  });

  it('confirmar chama só a RPC (nenhum update direto) e informa quantas mensalidades foram canceladas', async () => {
    const user = await abrir('Cancelar');
    await user.click(await screen.findByRole('button', { name: 'Cancelar contrato' }));
    await waitFor(() => expect(onRefresh).toHaveBeenCalled());
    expect(rpc).toHaveBeenCalledWith('cancel_contract', { p_school_id: 'escola-1', p_contract_id: 'k1' });
    expect(writes).toEqual([]);
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringContaining('3 mensalidades futuras canceladas') }));
  });

  it('erro da RPC aparece como erro, sem aviso de sucesso', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'CONTRACT_ALREADY_CANCELLED' } });
    const user = await abrir('Cancelar');
    await user.click(await screen.findByRole('button', { name: 'Cancelar contrato' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({
      variant: 'destructive', description: expect.stringContaining('já está cancelado'),
    })));
    expect(toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: 'Sucesso' }));
  });
});

describe('ContractTable: suspender pede confirmação e não mexe em mensalidades', () => {
  it('abre a confirmação dizendo que as mensalidades não mudam; "Voltar" não grava', async () => {
    const user = await abrir('Suspender');
    expect((await screen.findByRole('alertdialog')).textContent).toContain('não altera as mensalidades');
    expect(writes).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(writes).toEqual([]);
  });

  it('confirmar grava só o status do contrato', async () => {
    const user = await abrir('Suspender');
    await user.click(await screen.findByRole('button', { name: 'Suspender contrato' }));
    await waitFor(() => expect(onRefresh).toHaveBeenCalled());
    expect(writes).toEqual(['contracts.update:{"status":"suspended"}']);
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('ContractTable: o menu fecha quando a confirmação abre (#112)', () => {
  it.each(['Cancelar', 'Suspender'] as const)('%s: o menu some e só o diálogo fica', async (acao) => {
    await abrir(acao);
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toBeTruthy();
    await waitFor(() => expect(screen.queryAllByRole('menuitem')).toHaveLength(0));
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
