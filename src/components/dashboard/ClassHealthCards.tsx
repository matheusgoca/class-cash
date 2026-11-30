import { useState, useEffect, useCallback } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { supabase } from "@/integrations/supabase/client";
import { useSchool } from "@/contexts/SchoolContext";
import { formatCurrency } from "@/lib/calculations";
import { computeClassReceivedRevenue, monthBounds } from "@/lib/classRevenue";
import { fetchAllRows, checkRowCap, isIncompleteDataError } from "@/lib/fetchAllRows";
import { todaySaoPaulo } from "@/lib/dateUtils";
import {
  computeDelinquencyBy,
  delinquencyServerRange,
  formatDelinquencyRate,
  rollingMonthsWindow,
  ROLLING_DELINQUENCY_MONTHS,
} from "@/lib/delinquency";
import { IncompleteDataNotice } from "@/components/common/IncompleteDataNotice";
import {
  computeClassHealthMetrics,
  composeRevenueBar,
  isOccupancyStatusFactor,
  type ClassHealthMetrics,
  type HealthContract,
  type HealthEnrollment,
  type HealthStudent,
} from "@/lib/classHealth";
import { Users, DollarSign, AlertTriangle, Wallet, FileWarning } from "lucide-react";

interface ClassHealth extends ClassHealthMetrics {
  id: string;
  name: string;
  color: string;
  teacher_names: string[];
}

interface ClassRow {
  id: string;
  name: string;
  color: string | null;
  max_capacity: number | null;
  monthly_fee: number | string | null;
  class_teachers: { teacher_id: string | null }[] | null;
}

interface TuitionWithClass {
  amount: number | string;
  final_amount: number | string | null;
  status: string;
  due_date: string;
  paid_date?: string | null;
  payment_method?: string | null;
  contracts: { class_id: string | null } | null;
}

const statusConfig = {
  excellent: { label: "Excelente", color: "bg-success", badgeVariant: "default" as const },
  good: { label: "Bom", color: "bg-success", badgeVariant: "secondary" as const },
  warning: { label: "Atenção", color: "bg-warning", badgeVariant: "secondary" as const },
  critical: { label: "Crítico", color: "bg-destructive", badgeVariant: "destructive" as const },
  nodata: { label: "Sem dados", color: "bg-muted-foreground/40", badgeVariant: "outline" as const },
};

const pct = (v: number) => (Number.isFinite(v) ? v : 0).toFixed(1);

function ClassHealthCard({ health }: { health: ClassHealth }) {
  const config = statusConfig[health.status];
  const occupancyBar = health.occupancyPct === null ? 0 : Math.min(health.occupancyPct, 100);
  const noCapacity = health.capacity === null;
  const bar = composeRevenueBar({
    // Sem capacidade definida não há vagas: a barra vale o contratado.
    potential: health.possibleRevenue ?? health.contractedRevenue,
    contracted: health.contractedRevenue,
    received: health.receivedRevenue,
  });
  const lowOccupancy = isOccupancyStatusFactor(health.occupancyPct, health.defaultRate);

  return (
    <Card className="overflow-hidden">
      <div className={`h-2 ${config.color}`} />

      <CardHeader className="pb-3">
        <div className="flex items-start justify-between">
          <div>
            <CardTitle className="text-lg flex items-center gap-2">
              <div className="w-3 h-3 rounded-full" style={{ backgroundColor: health.color }} />
              {health.name}
            </CardTitle>
            <p className="text-sm text-muted-foreground">
              {health.teacher_names.length === 0
                ? "Sem professor"
                : health.teacher_names.length <= 2
                  ? `Prof. ${health.teacher_names.join(", ")}`
                  : `Prof. ${health.teacher_names[0]} +${health.teacher_names.length - 1}`}
            </p>
          </div>
          <div className="flex flex-col items-end gap-1">
            <Badge variant={config.badgeVariant}>{config.label}</Badge>
            {lowOccupancy && health.occupancyPct !== null && (
              <Badge variant="outline" className="font-normal" data-testid="low-occupancy">
                Ocupação baixa · {Math.round(health.occupancyPct)}%
              </Badge>
            )}
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="space-y-2">
          <div className="flex justify-between text-sm">
            <span>Ocupação da turma</span>
            <span className="font-medium" data-testid="occupancy-value">
              {noCapacity ? "capacidade não definida" : `${pct(occupancyBar)}%`}
            </span>
          </div>
          <Progress value={occupancyBar} className="h-2" />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-1 text-sm text-muted-foreground">
              <Users className="h-3 w-3" />
              <span>Alunos ativos</span>
            </div>
            <p className="text-lg font-semibold">
              {noCapacity ? health.activeStudents : `${health.activeStudents}/${health.capacity}`}
            </p>
          </div>

          <div className="space-y-1">
            <div className="flex items-center gap-1 text-sm text-muted-foreground">
              <DollarSign className="h-3 w-3" />
              <span>Receita contratada</span>
            </div>
            <p className="text-lg font-semibold">{formatCurrency(health.contractedRevenue)}</p>
            {health.possibleRevenue !== null && (
              <p className="text-xs text-muted-foreground">de {formatCurrency(health.possibleRevenue)} possível</p>
            )}
          </div>
        </div>

        {/* Barra de composição sobre o potencial da turma (100%). Cores fixas: a saúde fica só na faixa do topo e no selo. */}
        <div className="space-y-1.5">
          <div
            className="flex h-3 w-full overflow-hidden rounded-full bg-muted-foreground/20"
            role="img"
            aria-label={`Recebido ${formatCurrency(bar.received)}, a receber ${formatCurrency(bar.toReceive)}, vagas ${formatCurrency(bar.idle)}, de ${formatCurrency(bar.potential)} de potencial`}
            data-testid="revenue-bar"
          >
            <div className="h-full bg-primary" style={{ width: `${bar.receivedPct}%` }} data-testid="bar-received" />
            <div className="h-full bg-success/40" style={{ width: `${bar.toReceivePct}%` }} data-testid="bar-to-receive" />
          </div>
          <p className="text-sm" data-testid="potential-line">
            {noCapacity ? (
              <>
                <span className="font-medium">{Math.round(bar.receivedPct)}%</span> do contratado (capacidade não definida)
              </>
            ) : (
              <>
                <span className="font-medium">{Math.round(bar.receivedPct)}%</span> do potencial da turma ({formatCurrency(bar.potential)})
              </>
            )}
          </p>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground" data-testid="bar-legend">
            <span className="flex items-center gap-1">
              <span className="inline-block h-2 w-2 rounded-full bg-primary" aria-hidden="true" />
              Recebido
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block h-2 w-2 rounded-full bg-success/40" aria-hidden="true" />
              A receber {formatCurrency(bar.toReceive)}
            </span>
            {!noCapacity && (
              <span className="flex items-center gap-1">
                <span className="inline-block h-2 w-2 rounded-full bg-muted-foreground/20" aria-hidden="true" />
                Vagas {formatCurrency(bar.idle)}
              </span>
            )}
          </p>
        </div>

        <div className="flex items-center justify-between text-sm">
          <span className="flex items-center gap-1 text-muted-foreground">
            <Wallet className="h-3 w-3" />
            Recebida no mês
          </span>
          <span className="font-medium">{formatCurrency(health.receivedRevenue)}</span>
        </div>

        <div className="pt-2 border-t space-y-2">
          <div className="flex items-center gap-2 text-sm">
            <AlertTriangle
              className={`h-4 w-4 ${
                health.defaultRate === null
                  ? "text-muted-foreground"
                  : health.defaultRate >= 15
                    ? "text-destructive"
                    : health.defaultRate > 0
                      ? "text-warning"
                      : "text-muted-foreground"
              }`}
            />
            <span className="text-muted-foreground" data-testid="delinquency-line">
              Inadimplência da turma ({ROLLING_DELINQUENCY_MONTHS} meses):{" "}
              <span className="font-medium">{formatDelinquencyRate(health.defaultRate)}</span>
            </span>
          </div>
          {health.studentsWithoutContract > 0 && (
            <div className="flex items-center gap-2 text-sm" data-testid="students-without-contract">
              <FileWarning className="h-4 w-4 text-warning" />
              <span className="text-muted-foreground">
                {health.studentsWithoutContract}{" "}
                {health.studentsWithoutContract === 1 ? "aluno sem contrato ativo" : "alunos sem contrato ativo"}
              </span>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

const COLORS = ["#3B82F6", "#10B981", "#F59E0B", "#EF4444", "#8B5CF6", "#F97316", "#06B6D4", "#84CC16"];

/** `selectedMonth` no formato 'yyyy-MM' (o mesmo seletor do topo do Dashboard). */
export function ClassHealthCards({ selectedMonth }: { selectedMonth: string }) {
  const { schoolId } = useSchool();
  const [classes, setClasses] = useState<ClassHealth[]>([]);
  const [loading, setLoading] = useState(true);
  const [incomplete, setIncomplete] = useState(false);

  const fetchClassData = useCallback(async () => {
    setIncomplete(false);
    try {
      const [yearNum, monthNum] = selectedMonth.split("-").map(Number);
      const year = yearNum;
      const month = monthNum - 1; // 0-indexed
      const { start, end } = monthBounds(year, month);

      // Inadimplência (delinquency.ts): 3 meses móveis terminando no mês do seletor, data de hoje em São Paulo.
      const today = todaySaoPaulo();
      const delinquencyWindow = rollingMonthsWindow(year, month, ROLLING_DELINQUENCY_MONTHS);
      const delinquencyRange = delinquencyServerRange(delinquencyWindow, today);

      // Os tipos gerados do Supabase estão desatualizados em relação ao schema real (ver CLAUDE.md).
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const db = supabase as any;
      // Listas que crescem com a escola vêm paginadas (fetchAllRows), sem o corte de 1.000 linhas da API.
      // A inadimplência só baixa o que pode ter vencido na janela (vencimento até ontem); a conta é a de delinquency.ts.
      const [
        { data: classData, error: classError },
        studentsData,
        enrollmentsData,
        contractsData,
        delinquencyData,
        paidData,
        servicesData,
        { data: teachersData },
      ] = await Promise.all([
        db.from("classes")
          .select("id, name, color, max_capacity, monthly_fee, class_teachers ( teacher_id )")
          .eq("school_id", schoolId)
          .order("name"),
        fetchAllRows<HealthStudent>(() => db.from("students").select("id, status").eq("school_id", schoolId), {
          label: "alunos",
        }),
        // enrollments não tem school_id: o cálculo só considera alunos da lista acima (da escola).
        fetchAllRows<HealthEnrollment>(() => db.from("enrollments").select("student_id, class_id"), { label: "matrículas" }),
        fetchAllRows<HealthContract>(
          () =>
            db.from("contracts")
              .select("student_id, class_id, status, start_date, end_date, final_amount")
              .eq("school_id", schoolId)
              .eq("status", "active")
              .lte("start_date", end)
              .gte("end_date", start),
          { label: "contratos em vigor" },
        ),
        delinquencyRange
          ? fetchAllRows<TuitionWithClass>(
              () =>
                db.from("tuitions")
                  .select("final_amount, amount, status, due_date, payment_method, contracts(class_id)")
                  .eq("school_id", schoolId)
                  .neq("status", "cancelled")
                  .gte("due_date", delinquencyRange.start)
                  .lte("due_date", delinquencyRange.end),
              { label: "mensalidades da janela de inadimplência" },
            )
          : Promise.resolve([] as TuitionWithClass[]),
        fetchAllRows<TuitionWithClass>(
          () =>
            db.from("tuitions")
              .select("final_amount, amount, status, due_date, paid_date, contracts(class_id)")
              .eq("school_id", schoolId)
              .eq("status", "paid")
              .gte("paid_date", start)
              .lte("paid_date", end),
          { label: "mensalidades pagas no mês" },
        ),
        fetchAllRows<{ amount: number | string; student_id: string; status: string; paid_date: string | null }>(
          () =>
            db.from("service_charges")
              .select("amount, student_id, status, paid_date")
              .eq("school_id", schoolId)
              .eq("status", "paid")
              .gte("paid_date", start)
              .lte("paid_date", end),
          { label: "serviços pagos no mês" },
        ),
        // teachers.salary é restrito a admin/financial no RLS: o nome vem da view sem salário.
        db.from("teachers_directory").select("id, full_name").eq("school_id", schoolId),
      ]);

      if (classError) throw classError;
      // Turmas e professores vêm numa resposta só: se vier exatamente no limite, pode ter sido cortada.
      if (checkRowCap("turmas", classData) || checkRowCap("professores", teachersData)) {
        setIncomplete(true);
        return;
      }

      const classRows = (classData || []) as ClassRow[];
      const enrollments = enrollmentsData;
      const withClass = (rows: TuitionWithClass[]) =>
        rows.map((t) => ({ ...t, paid_date: t.paid_date ?? null, class_id: t.contracts?.class_id ?? null }));

      const receivedByClass = computeClassReceivedRevenue({
        tuitions: withClass(paidData),
        serviceCharges: servicesData,
        enrollments,
        year,
        month,
      });
      const delinquencyByClass = computeDelinquencyBy(
        withClass(delinquencyData).map((t) => ({ ...t, key: t.class_id })),
        delinquencyWindow,
        today,
      );
      const defaultRateByClass: Record<string, number | null> = Object.fromEntries(
        Object.entries(delinquencyByClass).map(([k, r]) => [k, r.rate]),
      );

      const metrics = computeClassHealthMetrics({
        classes: classRows,
        students: studentsData,
        enrollments,
        contracts: contractsData,
        receivedByClass,
        defaultRateByClass,
        year,
        month,
      });

      const teacherNameById = new Map<string, string>(
        ((teachersData || []) as { id: string; full_name: string }[]).map((t) => [t.id, t.full_name]),
      );

      setClasses(
        classRows.map((cls, i) => ({
          ...metrics[cls.id],
          id: cls.id,
          name: cls.name,
          color: cls.color || COLORS[i % COLORS.length],
          teacher_names: (cls.class_teachers || [])
            .map((ct) => (ct.teacher_id ? teacherNameById.get(ct.teacher_id) : undefined))
            .filter((n): n is string => !!n),
        })),
      );
    } catch (error) {
      console.error("Error fetching class data:", error);
      if (isIncompleteDataError(error)) setIncomplete(true);
    } finally {
      setLoading(false);
    }
  }, [schoolId, selectedMonth]);

  useEffect(() => {
    if (schoolId) fetchClassData();
  }, [schoolId, fetchClassData]);

  if (loading) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {[1, 2, 3].map((i) => (
          <Card key={i} className="animate-pulse">
            <div className="h-2 bg-muted" />
            <CardHeader className="pb-3">
              <div className="h-6 bg-muted rounded w-32 mb-2" />
              <div className="h-4 bg-muted rounded w-24" />
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="h-4 bg-muted rounded w-full" />
              <div className="h-2 bg-muted rounded" />
              <div className="grid grid-cols-2 gap-4">
                <div className="h-12 bg-muted rounded" />
                <div className="h-12 bg-muted rounded" />
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    );
  }

  if (incomplete) return <IncompleteDataNotice area="Saúde das turmas" />;

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
      {classes.map((health) => (
        <ClassHealthCard key={health.id} health={health} />
      ))}
    </div>
  );
}
