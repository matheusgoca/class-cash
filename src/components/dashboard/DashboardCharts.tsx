import { useState, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { useSchool } from "@/contexts/SchoolContext";
import { formatCurrency } from "@/lib/calculations";
import { buildCashTrend } from "@/lib/cashTrend";
import { currentMonthSaoPaulo } from "@/lib/dateUtils";
import { fetchAllRows, checkRowCap, isIncompleteDataError } from "@/lib/fetchAllRows";
import { IncompleteDataNotice } from "@/components/common/IncompleteDataNotice";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  Cell, LineChart, Line, Legend, ReferenceLine,
} from "recharts";
import { Users } from "lucide-react";

const COLORS = ["#3B82F6","#10B981","#F59E0B","#EF4444","#8B5CF6","#F97316","#06B6D4","#84CC16","#EC4899","#14B8A6","#6366F1","#A78BFA"];

export function DashboardCharts() {
  const { schoolId } = useSchool();
  const [studentDist, setStudentDist]   = useState<any[]>([]);
  const [monthlyTrend, setMonthlyTrend] = useState<any[]>([]);
  const [loading, setLoading]           = useState(true);
  const [incomplete, setIncomplete]     = useState(false);

  useEffect(() => {
    if (schoolId) fetchChartData();
  }, [schoolId]);

  const fetchChartData = async () => {
    try {
      // Build 6-month window once — used for both queries and bucketing. Mês corrente pela data de São Paulo (não UTC).
      const [nowYear, nowMonth] = currentMonthSaoPaulo().split("-").map(Number);
      const months: { key: string; name: string }[] = [];
      for (let i = 5; i >= 0; i--) {
        const d = new Date(nowYear, nowMonth - 1 - i, 1);
        months.push({
          key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
          name: d.toLocaleDateString("pt-BR", { month: "short", year: "2-digit" }),
        });
      }
      const sixMonthsAgo = months[0].key + "-01";

      // Os tipos gerados do Supabase estão desatualizados em relação ao schema real (ver CLAUDE.md).
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const db = supabase as any;
      type PaidRow = { amount: number | string; final_amount?: number | string | null; status: string; due_date: string; paid_date: string | null };
      // Listas que crescem com a escola vêm paginadas (fetchAllRows): sem o corte de 1.000 linhas da API, que deixava o
      // gráfico de 6 meses com parte das pagas (ex.: 1.300 pagas em 6 meses).
      const paidSince = (table: string, columns: string, label: string) =>
        fetchAllRows<PaidRow>(
          () => db.from(table).select(columns).eq("school_id", schoolId).eq("status", "paid").not("paid_date", "is", null).gte("paid_date", sixMonthsAgo),
          { label },
        );
      const [
        { data: classes, error: classesError },
        enrollments,
        studentRows,
        tuitions,
        { data: totalSalaryData },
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
        // agregado, sem expor salário individual.
        db.rpc("get_active_teachers_salary_sum", { p_school_id: schoolId }),
        paidSince("expenses", "amount, status, due_date, paid_date", "despesas pagas em 6 meses"),
        // Serviços pagos (bloco F2): o cartão "Receita Recebida" soma serviços, então o gráfico também soma.
        paidSince("service_charges", "amount, status, due_date, paid_date", "serviços pagos em 6 meses"),
      ]);
      if (classesError) throw classesError;
      if (checkRowCap("turmas", classes)) {
        setIncomplete(true);
        return;
      }

      // ── 1. Student distribution per class ──────────────────
      const activeIds = new Set(studentRows.filter((st) => st.status === "active").map((st) => st.id));
      const countByClass: Record<string, number> = {};
      for (const e of enrollments) {
        if (!activeIds.has(e.student_id)) continue;
        countByClass[e.class_id] = (countByClass[e.class_id] || 0) + 1;
      }
      // Include all classes (even empty ones) so the admin sees gaps
      const dist = (classes || []).map((c: any, i: number) => ({
        name: c.name,
        alunos: countByClass[c.id] || 0,
        // Sem capacidade definida: 0 no gráfico e fora da ocupação total (fase 2b, sem 30 inventado).
        capacidade: c.max_capacity && c.max_capacity > 0 ? c.max_capacity : 0,
        color: c.color || COLORS[i % COLORS.length],
      }));
      setStudentDist(dist);

      // ── 2. Receita x custo por mês do pagamento (últimos 6 meses) ────
      // Mesma conta do Saldo Realizado do cartão (calculateMonthlyBalance): mensalidades + serviços pagos, menos salários e despesas.
      // Salário não tem histórico mês a mês: o total atual se repete (como no cartão).
      const trend = buildCashTrend(months, {
        tuitions,
        serviceCharges,
        expenses,
        monthlySalaries: Number(totalSalaryData || 0),
      });
      setMonthlyTrend(trend);
    } catch (err) {
      console.error("DashboardCharts error:", err);
      if (isIncompleteDataError(err)) setIncomplete(true);
    } finally {
      setLoading(false);
    }
  };

  // Ocupação total só sobre turmas com capacidade definida (alunos e vagas das mesmas turmas).
  const withCapacity = studentDist.filter((c) => c.capacidade > 0);
  const studentsInCapacity = withCapacity.reduce((s, c) => s + c.alunos, 0);
  const totalCapacity = withCapacity.reduce((s, c) => s + c.capacidade, 0);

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

  // Chart height scales with number of classes so bars don't get squished
  const distChartHeight = Math.max(200, studentDist.length * 52);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

      {/* Distribuição de alunos por turma */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <CardTitle>Alunos por Turma</CardTitle>
            {totalCapacity > 0 && (
              <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                <Users className="h-4 w-4" />
                {studentsInCapacity}/{totalCapacity}
                <span className="text-xs">({Math.round(studentsInCapacity / totalCapacity * 100)}% ocupado)</span>
              </span>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {studentDist.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-48 text-muted-foreground gap-2">
              <Users className="h-8 w-8 opacity-30" />
              <p className="text-sm">Nenhuma turma cadastrada</p>
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={distChartHeight}>
              <BarChart
                data={studentDist}
                layout="vertical"
                margin={{ left: 8, right: 32, top: 4, bottom: 4 }}
                barSize={18}
              >
                <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                <XAxis
                  type="number"
                  allowDecimals={false}
                  tick={{ fontSize: 11 }}
                  tickLine={false}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={110}
                  tick={{ fontSize: 12 }}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }}
                  formatter={(value: any, name: string) => [
                    `${value} alunos`,
                    name === "alunos" ? "Matriculados" : "Capacidade",
                  ]}
                />
                {/* Capacity shown as a faint background bar */}
                <Bar dataKey="capacidade" fill="hsl(var(--muted))" radius={[0, 4, 4, 0]} opacity={0.4} />
                <Bar dataKey="alunos" radius={[0, 4, 4, 0]} label={{ position: "right", fontSize: 11, fill: "hsl(var(--muted-foreground))" }}>
                  {studentDist.map((entry, i) => (
                    <Cell key={i} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>

      {/* Receita vs Custo — últimos 6 meses */}
      <Card className="lg:col-span-1">
        <CardHeader>
          <CardTitle>Receita vs Custo (Últimos 6 Meses)</CardTitle>
          <p className="text-xs text-muted-foreground">O salário de hoje se repete nos meses anteriores (não há histórico de salário).</p>
        </CardHeader>
        <CardContent>
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={monthlyTrend} barGap={4}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="name" tick={{ fontSize: 12 }} />
              <YAxis tickFormatter={v => formatCurrency(v)} width={90} tick={{ fontSize: 11 }} />
              <Tooltip formatter={(v: any, name: string) => [formatCurrency(Number(v)), name === "receita" ? "Receita" : "Custo"]} />
              <Legend formatter={v => v === "receita" ? "Receita" : "Custo (salário atual + despesas)"} />
              <Bar dataKey="receita" fill="#10B981" radius={[4, 4, 0, 0]} />
              <Bar dataKey="custo"   fill="#EF4444" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </CardContent>
      </Card>

      {/* Evolução do resultado líquido */}
      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle>Evolução do Resultado Líquido (Últimos 6 Meses)</CardTitle>
          <p className="text-xs text-muted-foreground">Calculado com o salário atual em todos os meses.</p>
        </CardHeader>
        <CardContent>
          <ResponsiveContainer width="100%" height={300}>
            <LineChart data={monthlyTrend}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="name" tick={{ fontSize: 12 }} />
              <YAxis tickFormatter={v => formatCurrency(v)} width={90} tick={{ fontSize: 11 }} />
              <Tooltip formatter={(v: any) => [formatCurrency(Number(v)), "Resultado (receita − custo)"]} />
              <ReferenceLine y={0} stroke="hsl(var(--muted-foreground))" strokeDasharray="4 4" />
              <Line
                type="monotone"
                dataKey="resultado"
                stroke="#3B82F6"
                strokeWidth={2}
                dot={{ fill: "#3B82F6", r: 4 }}
                activeDot={{ r: 6 }}
              />
            </LineChart>
          </ResponsiveContainer>
        </CardContent>
      </Card>

    </div>
  );
}
