import { useState, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { useSchool } from "@/contexts/SchoolContext";
import { formatCurrency } from "@/lib/calculations";
import { buildCashTrend } from "@/lib/cashTrend";
import { fetchPayrollByMonth } from "@/lib/payroll";
import { todaySaoPaulo } from "@/lib/dateUtils";
import { analysisMonths, formatThousands, occupancyBars, type OccupancyBar } from "@/lib/dashboardAnalysis";
import { monthBounds } from "@/lib/classRevenue";
import { parseMonthKey } from "@/lib/dashboardMonth";
import { fetchAllRows, checkRowCap, isIncompleteDataError } from "@/lib/fetchAllRows";
import { IncompleteDataNotice } from "@/components/common/IncompleteDataNotice";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  LineChart, Line, Legend, ReferenceLine, LabelList,
} from "recharts";
import type { CashTrendPoint } from "@/lib/cashTrend";

// Gráficos neutros: verde-escuro da marca e cinza (cor de gravidade só nos cartões das turmas).
const BRAND = "hsl(var(--primary))";
const NEUTRAL = "#6B7280";

/** Análise: 6 meses fechados (ver analysisMonths) e ocupação por turma. `selectedMonth` = mês do seletor ('yyyy-MM'). */
export function DashboardCharts({ selectedMonth }: { selectedMonth: string }) {
  const { schoolId } = useSchool();
  const [studentDist, setStudentDist]   = useState<OccupancyBar[]>([]);
  const [monthlyTrend, setMonthlyTrend] = useState<CashTrendPoint[]>([]);
  const [loading, setLoading]           = useState(true);
  const [incomplete, setIncomplete]     = useState(false);

  useEffect(() => {
    if (schoolId) fetchChartData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schoolId, selectedMonth]);

  const fetchChartData = async () => {
    try {
      // 6 meses fechados (mês fechado no seletor: terminando nele; em andamento: os anteriores). Datas de São Paulo.
      const months = analysisMonths(selectedMonth, todaySaoPaulo());
      const sixMonthsAgo = months[0].key + "-01";
      const last = parseMonthKey(months[months.length - 1].key);
      const windowEnd = monthBounds(last.year, last.month).end;

      // Os tipos gerados do Supabase estão desatualizados em relação ao schema real (ver CLAUDE.md).
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const db = supabase as any;
      type PaidRow = { amount: number | string; final_amount?: number | string | null; status: string; due_date: string; paid_date: string | null };
      // Listas que crescem com a escola vêm paginadas (fetchAllRows): sem o corte de 1.000 linhas da API, que deixava o
      // gráfico de 6 meses com parte das pagas (ex.: 1.300 pagas em 6 meses).
      const paidSince = (table: string, columns: string, label: string) =>
        fetchAllRows<PaidRow>(
          () => db.from(table).select(columns).eq("school_id", schoolId).eq("status", "paid").not("paid_date", "is", null).gte("paid_date", sixMonthsAgo).lte("paid_date", windowEnd),
          { label },
        );
      const [
        { data: classes, error: classesError },
        enrollments,
        studentRows,
        tuitions,
        payrollByMonth,
        expenses,
        serviceCharges,
      ] = await Promise.all([
        db.from("classes").select("id, name, color, max_capacity").eq("school_id", schoolId).order("name"),
        // enrollments has no school_id — scoped implicitly via class_id cross-reference
        fetchAllRows<{ class_id: string; student_id: string }>(() => db.from("enrollments").select("class_id, student_id"), {
          label: "matrículas",
        }),
        // Fase 2b: o gráfico conta só alunos ATIVOS (como o KPI "Alunos ativos" e o card das turmas).
        fetchAllRows<{ id: string; status: string | null }>(() => db.from("students").select("id, status").eq("school_id", schoolId), {
          label: "alunos",
        }),
        paidSince("tuitions", "final_amount, amount, status, due_date, paid_date", "mensalidades pagas em 6 meses"),
        // teachers.salary é restrito a admin/financial no RLS — o Dashboard é
        // aberto a qualquer role, então usamos uma função que só retorna o
        // agregado por mês (regra mensal, D6), sem expor salário individual.
        fetchPayrollByMonth(db, schoolId, months[0].key, months[months.length - 1].key),
        paidSince("expenses", "amount, status, due_date, paid_date", "despesas pagas em 6 meses"),
        // Serviços pagos (bloco F2): o cartão "Receita Recebida" soma serviços, então o gráfico também soma.
        paidSince("service_charges", "amount, status, due_date, paid_date", "serviços pagos em 6 meses"),
      ]);
      if (classesError) throw classesError;
      if (checkRowCap("turmas", classes)) {
        setIncomplete(true);
        return;
      }

      // ── 1. Ocupação por turma: só alunos ATIVOS; sem capacidade definida, sem ocupação (fase 2b, sem capacidade inventada)
      const activeIds = new Set(studentRows.filter((st) => st.status === "active").map((st) => st.id));
      const countByClass: Record<string, number> = {};
      for (const e of enrollments) {
        if (!activeIds.has(e.student_id)) continue;
        countByClass[e.class_id] = (countByClass[e.class_id] || 0) + 1;
      }
      setStudentDist(occupancyBars(classes || [], countByClass));

      // ── 2. Receita x custo por mês do pagamento (6 meses fechados) ────
      // Mesma conta do Saldo Realizado do cartão (calculateMonthlyBalance): mensalidades + serviços pagos, menos salários e despesas.
      // Salário: a folha de cada mês, pela regra mensal (payroll.ts), a mesma do cartão.
      const trend = buildCashTrend(months, {
        tuitions,
        serviceCharges,
        expenses,
        payrollByMonth,
      });
      setMonthlyTrend(trend);
    } catch (err) {
      console.error("DashboardCharts error:", err);
      if (isIncompleteDataError(err)) setIncomplete(true);
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {[1, 2, 3].map(i => (
          <Card key={i} className="animate-pulse">
            <CardHeader><div className="h-6 bg-muted rounded w-48" /></CardHeader>
            <CardContent><div className="h-64 bg-muted rounded" /></CardContent>
          </Card>
        ))}
      </div>
    );
  }

  if (incomplete) return <IncompleteDataNotice area="Gráficos" />;

  const period = monthlyTrend.length ? `${monthlyTrend[0].name} a ${monthlyTrend[monthlyTrend.length - 1].name}` : "";
  const trendSummary = monthlyTrend.map((p) => `${p.name}: receita ${formatCurrency(p.receita)}, custo ${formatCurrency(p.custo)}`).join("; ");
  const resultSummary = monthlyTrend.map((p) => `${p.name}: ${formatCurrency(p.resultado)}`).join("; ");
  const occupancySummary = studentDist.map((c) => `${c.name}: ${c.rotulo}`).join("; ");
  const occupancyHeight = Math.max(200, studentDist.length * 44);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Receita × custo</CardTitle>
            <p className="text-xs text-muted-foreground">{period} · em milhares de reais · pela data do pagamento</p>
          </CardHeader>
          <CardContent>
            <div role="img" aria-label={`Receita e custo por mês, de ${period}. ${trendSummary}.`}>
              <ResponsiveContainer width="100%" height={280}>
                <BarChart data={monthlyTrend} barGap={4} margin={{ left: 0, right: 8, top: 8, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                  <YAxis tickFormatter={formatThousands} width={72} tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(v: number | string, name: string) => [formatCurrency(Number(v)), name === "receita" ? "Receita" : "Custo"]} />
                  <Legend formatter={(v) => (v === "receita" ? "Receita" : "Custo (salários + despesas)")} />
                  <Bar dataKey="receita" fill={BRAND} radius={[4, 4, 0, 0]} />
                  <Bar dataKey="custo" fill={NEUTRAL} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <ValuesTable
              caption="Receita e custo por mês"
              headers={["Mês", "Receita", "Custo"]}
              rows={monthlyTrend.map((p) => [p.name, formatCurrency(p.receita), formatCurrency(p.custo)])}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Resultado líquido por mês</CardTitle>
            <p className="text-xs text-muted-foreground">{period} · receita − custo</p>
          </CardHeader>
          <CardContent>
            <div role="img" aria-label={`Resultado líquido por mês, de ${period}. ${resultSummary}.`}>
              <ResponsiveContainer width="100%" height={280}>
                <LineChart data={monthlyTrend} margin={{ left: 0, right: 24, top: 24, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                  <YAxis tickFormatter={formatThousands} width={72} tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(v: number | string) => [formatCurrency(Number(v)), "Resultado (receita − custo)"]} />
                  <ReferenceLine y={0} stroke={NEUTRAL} strokeDasharray="4 4" />
                  <Line type="monotone" dataKey="resultado" stroke={BRAND} strokeWidth={2} dot={{ fill: BRAND, r: 4 }} activeDot={{ r: 6 }}>
                    <LabelList dataKey="resultado" position="top" formatter={(v: number) => formatThousands(v)} style={{ fontSize: 11, fill: "hsl(var(--foreground))" }} />
                  </Line>
                </LineChart>
              </ResponsiveContainer>
            </div>
            <ValuesTable
              caption="Resultado líquido por mês"
              headers={["Mês", "Resultado"]}
              rows={monthlyTrend.map((p) => [p.name, formatCurrency(p.resultado)])}
            />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Ocupação por turma</CardTitle>
          <p className="text-xs text-muted-foreground">Alunos ativos ÷ capacidade, da menor ocupação para a maior · situação de hoje</p>
        </CardHeader>
        <CardContent>
          {studentDist.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">Nenhuma turma cadastrada</p>
          ) : (
            <>
              <div role="img" aria-label={`Ocupação por turma, da menor para a maior. ${occupancySummary}.`}>
                <ResponsiveContainer width="100%" height={occupancyHeight}>
                  <BarChart data={studentDist} layout="vertical" margin={{ left: 0, right: 120, top: 4, bottom: 4 }} barSize={18}>
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                    <XAxis type="number" domain={[0, (max: number) => Math.max(100, Math.ceil(max / 10) * 10)]} tickFormatter={(v) => `${v}%`} tick={{ fontSize: 11 }} />
                    <YAxis type="category" dataKey="name" width={100} tick={{ fontSize: 12 }} tickLine={false} />
                    <Tooltip formatter={(_v: number | string, _n: string, item: { payload?: OccupancyBar }) => [item.payload?.rotulo ?? "", "Ocupação"]} />
                    <Bar dataKey={(d: OccupancyBar) => d.ocupacao ?? 0} name="Ocupação" fill={BRAND} radius={[0, 4, 4, 0]}>
                      <LabelList dataKey="rotulo" position="right" style={{ fontSize: 11, fill: "hsl(var(--foreground))" }} />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <ValuesTable
                caption="Ocupação por turma"
                headers={["Turma", "Ocupação"]}
                rows={studentDist.map((c) => [c.name, c.rotulo])}
              />
            </>
          )}
        </CardContent>
      </Card>

      <p className="text-xs text-muted-foreground">
        Salários: a folha de cada mês, pela data de inativação do professor. Receita = mensalidades e serviços pagos no
        mês; custo = salários + despesas pagas no mês.
      </p>
    </div>
  );
}

/** Valores do gráfico em texto (abre sob demanda; leitores de tela também leem o aria-label do gráfico). */
function ValuesTable({ caption, headers, rows }: { caption: string; headers: string[]; rows: string[][] }) {
  return (
    <details className="mt-2 text-sm">
      <summary className="inline-flex min-h-11 cursor-pointer items-center text-muted-foreground">Ver valores</summary>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              {headers.map((h, i) => (
                <th key={h} scope="col" className={`py-1 font-medium text-muted-foreground ${i ? "text-right" : "text-left"}`}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r[0]} className="border-t">
                <th scope="row" className="py-1 text-left font-normal">
                  {r[0]}
                </th>
                {r.slice(1).map((v, i) => (
                  <td key={i} className="py-1 text-right tabular-nums">
                    {v}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
