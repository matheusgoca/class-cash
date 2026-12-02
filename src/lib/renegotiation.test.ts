import { describe, it, expect } from 'vitest';
import { MAX_INSTALLMENTS, MAX_INSTALLMENT_AMOUNT, parseRenegotiation, renegotiationErrors, sumPenalties } from './renegotiation';

const base = { amount: '500', installments: '2', firstDueDate: '2026-12-10', debt: 1000, today: '2026-12-02' };
const errors = (o: Partial<typeof base> = {}) => renegotiationErrors({ ...base, ...o });

describe('renegociação: mesmas regras do servidor', () => {
  it('constantes: até 12 parcelas de até R$ 30.000', () => {
    expect(MAX_INSTALLMENTS).toBe(12);
    expect(MAX_INSTALLMENT_AMOUNT).toBe(30000);
  });

  it('acordo válido não tem erro (total igual à dívida e primeira parcela hoje)', () => {
    expect(errors()).toEqual([]);
    expect(errors({ firstDueDate: '2026-12-02' })).toEqual([]);
  });

  it.each(['0', '-5', '', 'abc'])('parcela %j é recusada', (amount) => {
    expect(errors({ amount }).join(' ')).toContain('maior que zero');
  });

  it('parcela acima de R$ 30.000 é recusada; exatamente 30.000 passa', () => {
    expect(errors({ amount: '30000.01' }).join(' ')).toContain('30.000');
    expect(errors({ amount: '30000' })).toEqual([]);
  });

  it.each(['0', '13', '1.5', ''])('número de parcelas %j é recusado', (installments) => {
    expect(errors({ amount: '1000', installments }).join(' ')).toContain('de 1 a 12');
  });

  it('1 e 12 parcelas passam', () => {
    expect(errors({ amount: '1000', installments: '1' })).toEqual([]);
    expect(errors({ amount: '100', installments: '12' })).toEqual([]);
  });

  it('total menor que a dívida é recusado, inclusive por um centavo', () => {
    expect(errors({ amount: '499.99' }).join(' ')).toContain('deve ser ≥');
  });

  it('compara em centavos: soma com sobra de ponto flutuante não recusa o total exato', () => {
    expect(errors({ amount: '0.3', installments: '1', debt: 0.1 + 0.2 })).toEqual([]);
  });

  it('arredonda a parcela para centavos antes de somar, como o servidor', () => {
    expect(parseRenegotiation('333.334', '3').amount).toBe(333.33);
    expect(errors({ amount: '333.334', installments: '3' }).join(' ')).toContain('deve ser ≥');
  });

  it('data no passado ou vazia é recusada', () => {
    expect(errors({ firstDueDate: '2026-12-01' }).join(' ')).toContain('hoje ou futura');
    expect(errors({ firstDueDate: '' }).join(' ')).toContain('hoje ou futura');
  });

  it('soma as multas, ignorando vazias', () => {
    expect(sumPenalties([{ penalty_amount: 20 }, { penalty_amount: null }, { penalty_amount: '5.5' }, {}])).toBe(25.5);
  });
});
