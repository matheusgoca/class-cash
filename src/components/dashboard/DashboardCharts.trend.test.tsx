// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, cleanup, waitFor } from '@testing-library/react';

let trendProp: any[] | null = null;
vi.mock('recharts', () => {
  const Pass = ({ children }: any) => <div>{children}</div>;
  return {
    ResponsiveContainer: Pass, BarChart: ({ data, children }: any) => { if (data && data[0] && 'receita' in data[0]) trendProp = data; return <div>{children}</div>; },
    LineChart: ({ data, children }: any) => { if (data && data[0] && 'receita' in data[0]) trendProp = data; return <div>{children}</div>; },
    ComposedChart: ({ data, children }: any) => { if (data && data[0] && 'receita' in data[0]) trendProp = data; return <div>{children}</div>; },
    AreaChart: ({ data, children }: any) => { if (data && data[0] && 'receita' in data[0]) trendProp = data; return <div>{children}</div>; },
    Bar: Pass, Line: Pass, Area: Pass, XAxis: Pass, YAxis: Pass, CartesianGrid: Pass, Tooltip: Pass, Legend: Pass, Cell: Pass, PieChart: Pass, Pie: Pass, ReferenceLine: Pass,
  };
});

const now = new Date();
const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const dia = `${ym(now)}-02`;
const tables: Record<string, unknown[]> = {
  classes: [], enrollments: [],
  tuitions: [{ amount: 1000, final_amount: 985, status: 'paid', due_date: dia, paid_date: dia }],
  service_charges: [{ amount: 300, status: 'paid', due_date: dia, paid_date: dia }],
  expenses: [{ amount: 200, status: 'paid', due_date: dia, paid_date: dia }],
};
// Servidor PostgREST falso com o corte de 1.000 linhas do Supabase (ver fakePostgrest.ts).
vi.mock('@/integrations/supabase/client', async () => {
  const { createFakePostgrest } = await vi.importActual<typeof import('@/lib/fakePostgrest')>('@/lib/fakePostgrest');
  const withSchool = (rows: unknown[]) => rows.map((r, i) => ({ id: `id${String(i).padStart(6, '0')}`, school_id: 'escola-1', ...(r as object) }));
  return {
    supabase: {
      from: (t: string) => createFakePostgrest(Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, withSchool(v)]))).client.from(t),
      rpc: () => Promise.resolve({ data: 1000, error: null }),
    },
  };
});
vi.mock('@/contexts/SchoolContext', () => ({ useSchool: () => ({ schoolId: 'escola-1' }) }));

import { DashboardCharts } from './DashboardCharts';

beforeEach(() => { trendProp = null; });
afterEach(() => cleanup());

describe('DashboardCharts: gráfico de 6 meses inclui serviços pagos (bloco F2)', () => {
  it('a receita do mês atual = mensalidade paga (985) + serviço pago (300); custo = salário (1000) + despesa (200)', async () => {
    render(<DashboardCharts />);
    await waitFor(() => expect(trendProp).not.toBeNull());
    const last = trendProp![trendProp!.length - 1];
    expect(last.receita).toBe(1285);
    expect(last.custo).toBe(1200);
    expect(last.resultado).toBe(85);
  });

  it('mais de 1.000 mensalidades pagas no mês: o gráfico soma todas (sem o corte de 1.000 linhas)', async () => {
    const original = tables.tuitions;
    tables.tuitions = Array.from({ length: 2500 }, () => ({ amount: 10, final_amount: 10, status: 'paid', due_date: dia, paid_date: dia }));
    try {
      render(<DashboardCharts />);
      await waitFor(() => expect(trendProp).not.toBeNull());
      const last = trendProp![trendProp!.length - 1];
      expect(last.receita).toBe(2500 * 10 + 300);
    } finally {
      tables.tuitions = original;
    }
  });
});
