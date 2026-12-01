import { useState, useEffect, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useSchool } from "@/contexts/SchoolContext";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TrendingUp, TrendingDown, Minus } from "lucide-react";
import { formatCurrency } from "@/lib/calculations";
import { computeClassCosts } from "@/lib/classCost";
import { computeClassReceivedRevenue, monthBounds, type ReceivedTuition } from "@/lib/classRevenue";
import { fetchAllRows, checkRowCap, isIncompleteDataError } from "@/lib/fetchAllRows";
import { IncompleteDataNotice } from "@/components/common/IncompleteDataNotice";

interface ClassRow {
  id: string;
  name: string;
  level: string;
  studentCount: number;
  revenue: number;       // recebida no mês (classRevenue.ts: mesmo critério do Saldo Realizado e da Saúde das Turmas)
  salaryCost: number;    // salário de professor, dividido entre as turmas dele
  expenseCost: number;   // despesas diretas + rateadas da turma
  cost: number;          // salaryCost + expenseCost
  profit: number;
  margin: number;        // %
}

/** `selectedMonth` 'yyyy-MM': o seletor de mês da página de Relatórios (fase 2b; antes era sempre o mês corrente). */
export function ClassProfitability({ selectedMonth }: { selectedMonth: string }) {
  const { schoolId } = useSchool();
  const [rows, setRows] = useState<ClassRow[]>([]);
  const [unallocatedCost, setUnallocatedCost] = useState(0);
  const [loading, setLoading] = useState(true);
  const [incomplete, setIncomplete] = useState(false);
  // Link "Ver relatório da turma" do card Saúde das Turmas: /relatorios?turma=<id> destaca e rola até a linha.
  const [searchParams] = useSearchParams();
  const focusClassId = searchParams.get("turma");
  const focusRowRef = useRef<HTMLTableRowElement | null>(null);

  useEffect(() => {
    if (schoolId) fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schoolId, selectedMonth]);

  const fetchData = async () => {
    try {
      // Custo de salário vem de teachers.salary, que é um valor MENSAL — sem
      // limitar receita/despesa/serviço ao mesmo mês, a comparação mistura
      // unidades (ex: 24 meses de mensalidade paga contra 1 mês de salário),
      // fazendo toda turma parecer cada vez mais lucrativa quanto mais tempo
      // a escola usa o sistema.
      const [yearNum, monthNum] = selectedMonth.split("-").map(Number);
      const year = yearNum;
      const month = monthNum - 1; // 0-indexed
      const { start: monthStart, end: monthEnd } = monthBounds(year, month);

      const [
        { data: classes, error: classErr },
        tuitions,
        enrollments,
        studentRows,
        expensesData,
        serviceCharges,
      ] = await Promise.all([
        // Classes with embedded teacher salary info
        (supabase as any)
          .from("classes")
          .select(`id, name, level, class_teachers ( teacher_id, weekly_hours, teachers ( salary ) )`)
          .eq("school_id", schoolId),
        // Paid tuitions joined to class via contracts — só o mês corrente,
        // pra bater com o salário (mensal) usado no custo. Listas paginadas (fetchAllRows): sem o corte de 1.000 linhas.
        fetchAllRows<Omit<ReceivedTuition, "class_id"> & { contracts: { class_id: string | null } | null }>(
          () =>
            (supabase as any)
              .from("tuitions")
              .select("final_amount, amount, status, paid_date, contracts(class_id)")
              .eq("school_id", schoolId)
              .eq("status", "paid")
              .gte("paid_date", monthStart)
              .lte("paid_date", monthEnd),
          { label: "mensalidades pagas no mês" },
        ),
        // Student counts per class, and student→class attribution for service
        // revenue below — enrollments has no school_id, scoped via class_id
        fetchAllRows<{ student_id: string; class_id: string }>(
          () => (supabase as any).from("enrollments").select("student_id, class_id"),
          { label: "matrículas" },
        ),
        // Fase 2b: a contagem de alunos e o rateio per_student usam só alunos ATIVOS.
        fetchAllRows<{ id: string; status: string | null }>(
          () => supabase.from("students").select("id, status").eq("school_id", schoolId),
          { label: "alunos" },
        ),
        // Paid expenses with allocation method for cost apportionment — só o mês corrente
        fetchAllRows<{ amount: number | string; class_id: string | null; expense_categories: { allocation_method: "school" | "per_class" | "per_student" } | null }>(
          () =>
            (supabase as any)
              .from("expenses")
              .select("amount, class_id, expense_categories(allocation_method)")
              .eq("school_id", schoolId)
              .eq("status", "paid")
              .gte("paid_date", monthStart)
              .lte("paid_date", monthEnd),
          { label: "despesas pagas no mês" },
        ),
        // Paid service charges (alimentação, cursos extras...), attributed via
        // student's enrollment — só o mês corrente
        fetchAllRows<{ amount: number | string; student_id: string; status: string; paid_date: string | null }>(
          () =>
            (supabase as any)
              .from("service_charges")
              .select("amount, student_id, status, paid_date")
              .eq("school_id", schoolId)
              .eq("status", "paid")
              .gte("paid_date", monthStart)
              .lte("paid_date", monthEnd),
          { label: "serviços pagos no mês" },
        ),
      ]);

      if (classErr) throw classErr;
      if (checkRowCap("turmas", classes)) {
        setIncomplete(true);
        return;
      }

      // Recebida no mês por turma: mesmo cálculo do card "Saúde das Turmas" do Dashboard (classRevenue.ts).
      const revenueByClass = computeClassReceivedRevenue({
        tuitions: tuitions.map((t) => ({
          ...t,
          class_id: t.contracts?.class_id ?? null,
        })),
        serviceCharges,
        enrollments,
        year,
        month,
      });

      const activeIds = new Set(studentRows.filter((st) => st.status === "active").map((st) => st.id));
      const studentsByClass: Record<string, number> = {};
      for (const e of enrollments) {
        if (!activeIds.has(e.student_id)) continue;
        studentsByClass[e.class_id] = (studentsByClass[e.class_id] || 0) + 1;
      }

      // One row per class-teacher link, for salary apportionment
      const teacherAssignments = (classes || []).flatMap((cls: any) =>
        (cls.class_teachers || [])
          .filter((ct: any) => ct.teacher_id)
          .map((ct: any) => ({
            classId: cls.id,
            teacherId: ct.teacher_id,
            salary: Number(ct.teachers?.salary || 0),
            weeklyHours: ct.weekly_hours ?? null,
          }))
      );

      const expenseInputs = expensesData.map((e) => ({
        amount: Number(e.amount || 0),
        classId: e.class_id ?? null,
        allocationMethod: e.expense_categories?.allocation_method || 'school',
      }));

      const classInputs = (classes || []).map((cls: any) => ({
        id: cls.id,
        studentCount: studentsByClass[cls.id] || 0,
      }));

      const { salaryCost, expenseCost, totalCost, unallocatedSchoolCost } = computeClassCosts(
        classInputs,
        teacherAssignments,
        expenseInputs
      );
      setUnallocatedCost(unallocatedSchoolCost);

      const result: ClassRow[] = (classes || []).map((cls: any) => {
        const revenue = revenueByClass[cls.id] || 0;
        const cost = totalCost[cls.id] || 0;
        const profit = revenue - cost;
        // revenue=0 com custo>0 é prejuízo total (-100%), não "neutro" (0%)
        const margin = revenue > 0 ? (profit / revenue) * 100 : (cost > 0 ? -100 : 0);
        return {
          id: cls.id,
          name: cls.name,
          level: cls.level,
          studentCount: studentsByClass[cls.id] || 0,
          revenue,
          salaryCost: salaryCost[cls.id] || 0,
          expenseCost: expenseCost[cls.id] || 0,
          cost,
          profit,
          margin,
        };
      });

      result.sort((a, b) => b.profit - a.profit);
      setRows(result);
    } catch (err) {
      console.error("ClassProfitability error:", err);
      if (isIncompleteDataError(err)) setIncomplete(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!loading && focusClassId) focusRowRef.current?.scrollIntoView?.({ block: "center", behavior: "smooth" });
  }, [loading, focusClassId, rows]);

  const totRevenue  = rows.reduce((s, r) => s + r.revenue, 0);
  const totClassCost = rows.reduce((s, r) => s + r.cost, 0);
  // Custo total real da escola: custo por turma + despesas allocation_method
  // 'school', que por desenho não entram em nenhuma turma (ver classCost.ts).
  // Sem essa linha, o total da tabela por turma não fecha com o gasto real.
  const totCost     = totClassCost + unallocatedCost;
  const totProfit   = totRevenue - totCost;
  const maxProfit   = Math.max(...rows.map(r => Math.abs(r.profit)), 1);

  if (loading) {
    return (
      <Card>
        <CardContent className="p-6 flex justify-center">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
        </CardContent>
      </Card>
    );
  }

  if (incomplete) return <IncompleteDataNotice area="Rentabilidade por turma" />;

  return (
    <div className="space-y-4">
      {/* Totals */}
      <div className="grid grid-cols-3 gap-4">
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-sm font-medium text-muted-foreground">Receita do Mês (paga)</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold text-success">{formatCurrency(totRevenue)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-sm font-medium text-muted-foreground">Custo Total (turmas + gerais não rateados)</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold text-warning">{formatCurrency(totCost)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardTitle className="text-sm font-medium text-muted-foreground">Resultado</CardTitle>
          </CardHeader>
          <CardContent>
            <p className={`text-2xl font-bold ${totProfit >= 0 ? "text-success" : "text-destructive"}`}>
              {formatCurrency(totProfit)}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Table */}
      <Card>
        <CardHeader>
          <CardTitle>Rentabilidade por Turma</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Turma</TableHead>
                <TableHead>Nível</TableHead>
                <TableHead className="text-right">Alunos</TableHead>
                <TableHead className="text-right">Receita</TableHead>
                <TableHead className="text-right">Custo</TableHead>
                <TableHead className="text-right">Resultado</TableHead>
                <TableHead className="w-40">Margem</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => {
                const positive = row.profit >= 0;
                const Icon = row.profit > 0 ? TrendingUp : row.profit < 0 ? TrendingDown : Minus;
                const progressVal = Math.min((Math.abs(row.profit) / maxProfit) * 100, 100);
                return (
                  <TableRow
                    key={row.id}
                    ref={row.id === focusClassId ? focusRowRef : undefined}
                    aria-current={row.id === focusClassId ? "true" : undefined}
                    className={row.id === focusClassId ? "bg-primary/10 hover:bg-primary/10" : undefined}
                    data-testid={`profitability-row-${row.id}`}
                  >
                    <TableCell className="font-medium">{row.name}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className="text-xs">{row.level}</Badge>
                    </TableCell>
                    <TableCell className="text-right">{row.studentCount}</TableCell>
                    <TableCell className="text-right">{formatCurrency(row.revenue)}</TableCell>
                    <TableCell className="text-right">
                      <div>{formatCurrency(row.cost)}</div>
                      <p className="text-xs text-muted-foreground">
                        {formatCurrency(row.salaryCost)} salário + {formatCurrency(row.expenseCost)} despesas
                      </p>
                    </TableCell>
                    <TableCell className="text-right">
                      <span className={`flex items-center justify-end gap-1 font-semibold ${positive ? "text-success" : "text-destructive"}`}>
                        <Icon className="h-3.5 w-3.5" />
                        {formatCurrency(row.profit)}
                      </span>
                    </TableCell>
                    <TableCell>
                      <div className="space-y-1">
                        <Progress
                          value={progressVal}
                          className={`h-2 ${positive ? "[&>div]:bg-green-500" : "[&>div]:bg-red-500"}`}
                        />
                        <p className={`text-xs ${positive ? "text-success" : "text-destructive"}`}>
                          {row.margin.toFixed(1)}%
                        </p>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
              {unallocatedCost > 0 && (
                <TableRow className="bg-muted/30 hover:bg-muted/30">
                  <TableCell colSpan={4} className="text-muted-foreground italic">
                    Custos gerais da escola (não rateados)
                  </TableCell>
                  <TableCell className="text-right text-muted-foreground italic">
                    {formatCurrency(unallocatedCost)}
                  </TableCell>
                  <TableCell />
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
