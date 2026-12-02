import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { summarizeTuitions } from './tuitionSummary';

const T = (o: Record<string, unknown> = {}) => ({
  amount: 1000, final_amount: null as number | null, status: 'pending', due_date: '2099-01-10', payment_method: null as string | null, ...o,
});

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 10, 25, 12, 0, 0)); });
afterEach(() => vi.useRealTimers());

describe('summarizeTuitions (bloco H)', () => {
  it('bolsa não conta como "paga": vai para o contador separado de bolsistas e não soma valor', () => {
    const s = summarizeTuitions([
      T({ status: 'paid', due_date: '2026-11-01', final_amount: 985, payment_method: 'PIX' }),
      T({ status: 'paid', due_date: '2026-11-01', amount: 0, final_amount: 0, payment_method: 'bolsa' }),
      T({ status: 'paid', due_date: '2027-03-01', amount: 0, final_amount: 0, payment_method: 'bolsa' }),
      T({ status: 'pending' }),
      T({ status: 'overdue', due_date: '2026-10-01', amount: 400 }),
      T({ status: 'cancelled' }),
    ]);
    expect(s.paid).toBe(1);
    expect(s.paidAmount).toBe(985);
    expect(s.scholarship).toBe(2);
    expect(s.pending).toBe(1);
    expect(s.overdue).toBe(1);
    expect(s.overdueAmount).toBe(400);
    expect(s.cancelled).toBe(1);
    expect(s.total).toBe(5);
  });

  it('pendente com vencimento passado vira vencida', () => {
    const s = summarizeTuitions([T({ status: 'pending', due_date: '2026-11-10' })]);
    expect(s.overdue).toBe(1);
    expect(s.pending).toBe(0);
  });
});

describe('summarizeTuitions: definição única de Total e Pagos', () => {
  it('cancelada fica fora da quantidade e do valor do Total, mesmo com valor final preenchido', () => {
    const s = summarizeTuitions([
      T({ amount: 100 }),
      T({ status: 'cancelled', amount: 500 }),
      T({ status: 'cancelled', amount: 500, final_amount: 500 }),
    ]);
    expect(s.total).toBe(1);
    expect(s.totalAmount).toBe(100);
    expect(s.cancelled).toBe(2);
    expect(s.paid).toBe(0);
  });

  it('bolsa 100% conta na quantidade do Total, vale R$ 0 e não entra em Pagos', () => {
    const s = summarizeTuitions([T({ status: 'paid', amount: 800, final_amount: 0, payment_method: 'bolsa' })]);
    expect(s.total).toBe(1);
    expect(s.totalAmount).toBe(0);
    expect(s.paid).toBe(0);
    expect(s.paidAmount).toBe(0);
    expect(s.scholarship).toBe(1);
  });

  it('multa entra em Pagos e no Total', () => {
    const s = summarizeTuitions([T({ status: 'paid', amount: 1000, final_amount: 1020 })]);
    expect(s.paidAmount).toBe(1020);
    expect(s.totalAmount).toBe(1020);
  });

  it('paga com valor final menor que o base vale o valor final', () => {
    const s = summarizeTuitions([T({ status: 'paid', amount: 1000, final_amount: 970 })]);
    expect(s.paidAmount).toBe(970);
    expect(s.totalAmount).toBe(970);
  });
});
