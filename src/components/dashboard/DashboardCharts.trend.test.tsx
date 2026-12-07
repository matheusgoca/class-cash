// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, cleanup, waitFor } from '@testing-library/react';
import { currentMonthSaoPaulo } from '@/lib/dateUtils';
import { shiftMonth } from '@/lib/dashboardMonth';

let trendProp: any[] | null = null;
let distProp: Record<string, unknown>[] | null = null;
vi.mock('recharts', () => {
  const Pass = ({ children }: any) => <div>{children}</div>;
  return {
    ResponsiveContainer: Pass, BarChart: ({ data, children }: any) => { if (data && data[0] && 'receita' in data[0]) trendProp = data; if (data && data[0] && 'alunos' in data[0]) distProp = data; return <div>{children}</div>; },
    LineChart: ({ data, children }: any) => { if (data && data[0] && 'receita' in data[0]) trendProp = data; return <div>{children}</div>; },
    ComposedChart: ({ data, children }: any) => { if (data && data[0] && 'receita' in data[0]) trendProp = data; return <div>{children}</div>; },
    AreaChart: ({ data, children }: any) => { if (data && data[0] && 'receita' in data[0]) trendProp = data; return <div>{children}</div>; },
    Bar: Pass, Line: Pass, Area: Pass, XAxis: Pass, YAxis: Pass, CartesianGrid: Pass, Tooltip: Pass, Legend: Pass, Cell: Pass, PieChart: Pass, Pie: Pass, ReferenceLine: Pass, LabelList: Pass,
  };
});

// Mês corrente pela mesma função do app (São Paulo), não pelo fuso da máquina: às 02:30 UTC do dia 1º o UTC já virou o
// mês e São Paulo ainda não (no runner em UTC o teste falhava nessas datas).
const CURRENT = currentMonthSaoPaulo();
// A Análise usa meses fechados: com o mês anterior no seletor, ele é o último ponto do gráfico.
const P = shiftMonth(CURRENT, -1);
const dia = `${P}-02`;
const tables: Record<string, unknown[]> = {
  classes: [], enrollments: [], students: [],
  tuitions: [{ amount: 1000, final_amount: 985, status: 'paid', due_date: dia, paid_date: dia }],
  service_charges: [{ amount: 300, status: 'paid', due_date: dia, paid_date: dia }],
  expenses: [{ amount: 200, status: 'paid', due_date: dia, paid_date: dia }],
};
// Servidor PostgREST falso com o corte de 1.000 linhas do Supabase (ver fakePostgrest.ts).
vi.mock('@/integrations/supabase/client', async () => {
  const { createFakePostgrest } = await vi.importActual<typeof import('@/lib/fakePostgrest')>('@/lib/fakePostgrest');
  const { fakePayrollRpc } = await vi.importActual<typeof import('@/lib/fakePayroll')>('@/lib/fakePayroll');
  const withSchool = (rows: unknown[]) => rows.map((r, i) => ({ id: `id${String(i).padStart(6, '0')}`, school_id: 'escola-1', ...(r as object) }));
  return {
    supabase: {
      from: (t: string) => createFakePostgrest(Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, withSchool(v)]))).client.from(t),
      rpc: fakePayrollRpc(1000),
    },
  };
});
vi.mock('@/contexts/SchoolContext', () => ({ useSchool: () => ({ schoolId: 'escola-1' }) }));

import { DashboardCharts } from './DashboardCharts';

beforeEach(() => { trendProp = null; });
afterEach(() => cleanup());

describe('DashboardCharts: gráfico de 6 meses inclui serviços pagos (bloco F2)', () => {
  it('a receita do último mês = mensalidade paga (985) + serviço pago (300); custo = salário (1000) + despesa (200)', async () => {
    render(<DashboardCharts selectedMonth={P} />);
    await waitFor(() => expect(trendProp).not.toBeNull());
    const last = trendProp![trendProp!.length - 1];
    expect(last.receita).toBe(1285);
    expect(last.custo).toBe(1200);
    expect(last.resultado).toBe(85);
  });

  it('mês em andamento no seletor: 6 meses fechados, o último é o mês anterior (o corrente, parcial, fica de fora)', async () => {
    const extra = { amount: 7777, status: 'paid', due_date: `${CURRENT}-01`, paid_date: `${CURRENT}-01` };
    tables.service_charges.push(extra);
    try {
      render(<DashboardCharts selectedMonth={CURRENT} />);
      await waitFor(() => expect(trendProp).not.toBeNull());
      expect(trendProp!).toHaveLength(6);
      expect(trendProp![5].receita).toBe(1285);
    } finally {
      tables.service_charges.pop();
    }
  });

  it('mais de 1.000 mensalidades pagas no mês: o gráfico soma todas (sem o corte de 1.000 linhas)', async () => {
    const original = tables.tuitions;
    tables.tuitions = Array.from({ length: 2500 }, () => ({ amount: 10, final_amount: 10, status: 'paid', due_date: dia, paid_date: dia }));
    try {
      render(<DashboardCharts selectedMonth={P} />);
      await waitFor(() => expect(trendProp).not.toBeNull());
      const last = trendProp![trendProp!.length - 1];
      expect(last.receita).toBe(2500 * 10 + 300);
    } finally {
      tables.tuitions = original;
    }
  });

  it('Ocupação por turma conta só alunos ativos e não inventa capacidade', async () => {
    const saved = { classes: tables.classes, enrollments: tables.enrollments, students: tables.students };
    tables.classes = [{ id: 'A', name: '1º Ano', color: null, max_capacity: 10 }, { id: 'B', name: '2º Ano', color: null, max_capacity: null }];
    tables.students = [{ id: 's1', status: 'active' }, { id: 's2', status: 'inactive' }, { id: 's3', status: 'active' }];
    tables.enrollments = [{ student_id: 's1', class_id: 'A' }, { student_id: 's2', class_id: 'A' }, { student_id: 's3', class_id: 'B' }];
    try {
      distProp = null;
      render(<DashboardCharts selectedMonth={P} />);
      await waitFor(() => expect(distProp).not.toBeNull());
      expect(distProp!.map((d) => [d.name, d.alunos, d.capacidade])).toEqual([['1º Ano', 1, 10], ['2º Ano', 1, 0]]);
    } finally {
      Object.assign(tables, saved);
    }
  });
});
