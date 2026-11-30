import { describe, it, expect } from 'vitest';
import { countExecutedTests, checkTestCount, checkBaselineChange, JUSTIFICATION_PREFIX } from './ci-ratchet-lib.mjs';

describe('countExecutedTests', () => {
  it('conta só os testes executados: pulados (.skip) e .todo não entram', () => {
    expect(countExecutedTests({ numTotalTests: 650, numPendingTests: 0, numTodoTests: 0 })).toBe(650);
    expect(countExecutedTests({ numTotalTests: 650, numPendingTests: 3, numTodoTests: 2 })).toBe(645);
  });
  it('relatório sem os campos: falha explícita', () => {
    expect(() => countExecutedTests({})).toThrow(/relatório do vitest/i);
    expect(() => countExecutedTests(null)).toThrow(/relatório do vitest/i);
  });
});

describe('checkTestCount', () => {
  it('abaixo da linha de base: falha', () => {
    const r = checkTestCount(640, 650);
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/caiu.*640.*650/);
  });
  it('um teste a menos já falha', () => {
    expect(checkTestCount(649, 650).ok).toBe(false);
  });
  it('igual: passa sem aviso de ajuste', () => {
    expect(checkTestCount(650, 650)).toEqual({ ok: true, message: 'tests: 650 executado(s); linha de base: 650' });
  });
  it('acima: passa e pede para subir a linha de base', () => {
    const r = checkTestCount(663, 650);
    expect(r.ok).toBe(true);
    expect(r.message).toMatch(/Suba "tests" para 663/);
  });
  it('sem linha de base: falha explícita', () => {
    expect(checkTestCount(10, undefined).ok).toBe(false);
  });
});

describe('checkBaselineChange (baixar a linha de base de testes exige justificativa no PR)', () => {
  const base = { tsc: 6, eslint: 230, tests: 650 };
  it('linha de base igual ou maior: passa', () => {
    expect(checkBaselineChange(base, { ...base }, '').ok).toBe(true);
    expect(checkBaselineChange(base, { ...base, tests: 663 }, '').ok).toBe(true);
  });
  it('baixou sem justificativa: falha', () => {
    const r = checkBaselineChange(base, { ...base, tests: 640 }, 'Corrige o card.');
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/650.*640/);
    expect(r.message).toContain(JUSTIFICATION_PREFIX);
  });
  it('baixar 1 já exige justificativa', () => {
    expect(checkBaselineChange(base, { ...base, tests: 649 }, '').ok).toBe(false);
  });
  it('baixou com a linha de justificativa preenchida: passa', () => {
    const body = `Resumo.\n\n${JUSTIFICATION_PREFIX} os 10 testes de calculateMonthlyDelinquency foram substituídos por delinquency.test.ts.\n`;
    expect(checkBaselineChange(base, { ...base, tests: 640 }, body).ok).toBe(true);
  });
  it('linha de justificativa vazia não vale', () => {
    expect(checkBaselineChange(base, { ...base, tests: 640 }, `${JUSTIFICATION_PREFIX}   \n`).ok).toBe(false);
    expect(checkBaselineChange(base, { ...base, tests: 640 }, null).ok).toBe(false);
  });
  it('base sem "tests" (primeiro PR da catraca): passa', () => {
    expect(checkBaselineChange({ tsc: 6, eslint: 230 }, base, '').ok).toBe(true);
  });
  it('baixar tsc ou eslint é melhora e não exige justificativa', () => {
    expect(checkBaselineChange(base, { ...base, tsc: 5, eslint: 200 }, '').ok).toBe(true);
  });
});
