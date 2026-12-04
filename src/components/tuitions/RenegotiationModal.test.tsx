// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';

const rpc = vi.fn();
const toast = vi.fn();
let rows: Record<string, unknown>[] = [];
vi.mock('@/integrations/supabase/client', () => {
  const chain = () => {
    const c: Record<string, unknown> = new Proxy({}, { get: (_t, prop: string) => {
      if (prop === 'then') return (res: (v: unknown) => unknown) => res({ data: rows, error: null });
      return () => c;
    } });
    return c;
  };
  return { supabase: { rpc: (...a: unknown[]) => rpc(...a), from: () => chain() } };
});
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }));

import { RenegotiationModal } from './RenegotiationModal';

const atrasada = (id: string, penalty = 0) => ({
  id, amount: 500, final_amount: null, penalty_amount: penalty, due_date: '2026-10-10', contract_id: 'k1', status: 'overdue',
});

beforeEach(() => {
  // 02:30 UTC de 02/12 ainda é 01/12 em São Paulo.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-02T02:30:00Z'));
  rows = [atrasada('t1', 20), atrasada('t2', 15)];
  rpc.mockReset(); rpc.mockResolvedValue({ data: 'r1', error: null });
  toast.mockReset();
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

const abrir = async () => {
  render(<RenegotiationModal studentId="s1" studentName="Ana" schoolId="escola-1" onSuccess={vi.fn()} onClose={vi.fn()} />);
  await screen.findByLabelText('Valor por parcela (R$)');
};
const preencher = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const confirmar = () => screen.getByRole('button', { name: 'Confirmar renegociação' }) as HTMLButtonElement;

describe('RenegotiationModal', () => {
  it('mostra a multa já aplicada como fora do acordo, sem somá-la à dívida', async () => {
    await abrir();
    expect(screen.getByTestId('penalty-excluded').textContent).toMatch(/Multa já aplicada: R\$\s35,00.*não entra no acordo/);
    expect(screen.getByText(/R\$\s1\.000,00/)).toBeTruthy();
  });

  it('sem multa, o aviso não aparece', async () => {
    rows = [atrasada('t1')];
    await abrir();
    expect(screen.queryByTestId('penalty-excluded')).toBeNull();
  });

  it('13 parcelas: avisa o máximo e não deixa confirmar', async () => {
    await abrir();
    preencher('Valor por parcela (R$)', '100');
    preencher('Número de parcelas', '13');
    expect(screen.getByText(/de 1 a 12/)).toBeTruthy();
    expect(confirmar().disabled).toBe(true);
    expect((screen.getByLabelText('Número de parcelas') as HTMLInputElement).max).toBe('12');
  });

  const apoio = 'Informe o valor de cada parcela.';
  const erroValor = /valor por parcela deve ser maior que zero/i;

  it('ao abrir: texto de apoio neutro, sem erro em vermelho', async () => {
    await abrir();
    expect(screen.getByText(apoio).className).toContain('text-muted-foreground');
    expect(screen.queryByText(erroValor)).toBeNull();
    expect(confirmar().disabled).toBe(false);
  });

  it('o erro aparece depois de mexer no campo, no lugar do texto de apoio', async () => {
    await abrir();
    preencher('Valor por parcela (R$)', '0');
    expect(screen.getByText(erroValor)).toBeTruthy();
    expect(screen.queryByText(apoio)).toBeNull();
    expect(confirmar().disabled).toBe(true);
  });

  it('tentar confirmar sem mexer mostra o erro e não chama o servidor', async () => {
    await abrir();
    fireEvent.click(confirmar());
    expect(screen.getByText(erroValor)).toBeTruthy();
    expect(confirmar().disabled).toBe(true);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('confirmar usa o roxo da ação de renegociar', async () => {
    await abrir();
    expect(confirmar().className).toContain('bg-acao-renegociar');
    expect(confirmar().className).toContain('focus-visible:ring-acao-renegociar');
  });

  it('o botão de fechar tem alvo de 44 px', async () => {
    await abrir();
    const close = screen.getByRole('button', { name: 'Close' });
    expect(close.parentElement!.className).toContain('[&>button]:h-11');
    expect(close.parentElement!.className).toContain('[&>button]:w-11');
    expect(close.parentElement).toBe(screen.getByRole('dialog'));
  });

  it('a primeira data padrão é o hoje de São Paulo', async () => {
    await abrir();
    expect((screen.getByLabelText('Data da primeira parcela') as HTMLInputElement).value).toBe('2026-12-01');
  });

  it('envia o acordo válido com a parcela em centavos', async () => {
    await abrir();
    preencher('Valor por parcela (R$)', '500');
    preencher('Número de parcelas', '2');
    fireEvent.click(confirmar());
    await waitFor(() => expect(rpc).toHaveBeenCalled());
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_new_installment_amount: 500, p_installments: 2, p_first_due_date: '2026-12-01', p_tuition_ids: ['t1', 't2'] });
  });

  it('erro do servidor aparece com a mensagem clara', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'RENEG_TOTAL_BELOW_DEBT' } });
    await abrir();
    preencher('Valor por parcela (R$)', '1000');
    fireEvent.click(confirmar());
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({
      variant: 'destructive', description: expect.stringContaining('menor que o valor em atraso'),
    })));
  });
});
