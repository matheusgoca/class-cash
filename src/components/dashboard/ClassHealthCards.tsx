import { useState, useEffect, useCallback, useRef, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { Link } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { useSchool } from "@/contexts/SchoolContext";
import { formatCurrency, formatCurrencyWhole } from "@/lib/calculations";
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
  classHealthAlerts,
  type AlertLevel,
  type ClassHealthMetrics,
  type HealthContract,
  type HealthEnrollment,
  type HealthStudent,
} from "@/lib/classHealth";
import { X } from "lucide-react";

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

/** Percentual em pt-BR com até 1 casa (24,7%; 15%). */
const pctBR = (v: number, digits = 1) =>
  `${(Number.isFinite(v) ? v : 0).toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: digits })}%`;

// Etiquetas: fundo claro e bolinha na cor do patamar; texto em foreground (contraste AA sobre o fundo claro).
const chipBase = "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium text-foreground";
const chipTone: Record<AlertLevel | "ok" | "neutral", { box: string; dot: string }> = {
  warning: { box: "bg-warning-light border-warning/50", dot: "bg-warning" },
  critical: { box: "bg-destructive/10 border-destructive/50", dot: "bg-destructive" },
  ok: { box: "bg-success-light border-success/40", dot: "bg-success" },
  neutral: { box: "bg-muted border-border text-muted-foreground", dot: "bg-muted-foreground/60" },
};

function Chip({ tone, children, testId }: { tone: keyof typeof chipTone; children: ReactNode; testId: string }) {
  return (
    <span className={`${chipBase} ${chipTone[tone].box}`} data-testid={testId} data-tone={tone}>
      <span className={`h-1.5 w-1.5 rounded-full ${chipTone[tone].dot}`} aria-hidden="true" />
      {children}
    </span>
  );
}

function RevenueBlock({ health }: { health: ClassHealth }) {
  const noCapacity = health.capacity === null;
  const bar = composeRevenueBar({
    // Sem capacidade definida não há vagas: a barra vale o contratado (fase 2b).
    potential: health.possibleRevenue ?? health.contractedRevenue,
    contracted: health.contractedRevenue,
    received: health.receivedRevenue,
  });
  return (
    <div className="space-y-2" data-testid="revenue-block">
      <div>
        <p className="text-sm text-muted-foreground">Recebido no mês</p>
        <p className="text-3xl font-bold tracking-tight" data-testid="received-value">
          {formatCurrencyWhole(health.receivedRevenue)}
        </p>
      </div>
      {/* Barra de composição sobre o potencial da turma (100%). Cores fixas: a saúde fica só na borda e no selo. */}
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
  );
}

function AlertChips({ health }: { health: ClassHealth }) {
  const a = classHealthAlerts(health);
  return (
    <div className="flex flex-wrap gap-2" data-testid="alert-chips">
      {a.delinquency && (
        <Chip tone={a.delinquency.level} testId="chip-delinquency">
          Inadimplência {pctBR(a.delinquency.rate)} · {ROLLING_DELINQUENCY_MONTHS} meses
        </Chip>
      )}
      {a.lowOccupancy && (
        <Chip tone={a.lowOccupancy.level} testId="chip-occupancy">
          Ocupação baixa · {Math.round(a.lowOccupancy.pct)}%
        </Chip>
      )}
      {a.noBillingHistory && (
        <Chip tone="neutral" testId="chip-no-billing">
          Sem histórico de cobrança
        </Chip>
      )}
      {a.studentsWithoutContract > 0 && (
        <Chip tone="neutral" testId="chip-without-contract">
          {a.studentsWithoutContract} {a.studentsWithoutContract === 1 ? "aluno sem contrato ativo" : "alunos sem contrato ativo"}
        </Chip>
      )}
      {a.none && (
        <Chip tone="ok" testId="chip-ok">
          Sem alertas
        </Chip>
      )}
    </div>
  );
}

function DetailRow({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-right">
        <span className="font-medium">{value}</span>
        {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
      </dd>
    </div>
  );
}

function ClassHealthDetails({
  health,
  open,
  onOpenChange,
  returnFocusTo,
}: {
  health: ClassHealth;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  returnFocusTo: RefObject<HTMLDivElement>;
}) {
  const config = statusConfig[health.status];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        hideClose
        className="max-w-md"
        // Sem DialogTrigger o Radix não sabe para onde devolver o foco: volta explicitamente para o card.
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          returnFocusTo.current?.focus();
        }}
      >
        <DialogHeader className="pr-12 text-left">
          <DialogTitle>{health.name}</DialogTitle>
          <DialogDescription>Saúde financeira da turma · {config.label}</DialogDescription>
        </DialogHeader>
        <DialogClose
          className="absolute right-2 top-2 inline-flex h-11 w-11 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="Fechar"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </DialogClose>
        <dl className="divide-y" data-testid="class-details">
          <DetailRow
            label="Alunos ativos e ocupação"
            value={
              health.capacity === null || health.occupancyPct === null
                ? `${health.activeStudents} · capacidade não definida`
                : `${health.activeStudents}/${health.capacity} · ${pctBR(health.occupancyPct)}`
            }
          />
          <DetailRow label="Receita contratada" value={formatCurrency(health.contractedRevenue)} />
          <DetailRow label="Recebida no mês" value={formatCurrency(health.receivedRevenue)} />
          <DetailRow
            label="Potencial da turma (turma cheia)"
            value={health.possibleRevenue === null ? "capacidade não definida" : formatCurrency(health.possibleRevenue)}
          />
          <DetailRow
            label="Potencial das vagas ociosas"
            value={health.potentialRevenue === null ? "capacidade não definida" : formatCurrency(health.potentialRevenue)}
            hint={health.potentialPct === null ? undefined : `${pctBR(health.potentialPct)} do potencial`}
          />
          <DetailRow label={`Inadimplência (${ROLLING_DELINQUENCY_MONTHS} meses)`} value={formatDelinquencyRate(health.defaultRate)} />
        </dl>
        <Link
          to={`/relatorios?turma=${encodeURIComponent(health.id)}`}
          className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
        >
          Ver relatório da turma
        </Link>
      </DialogContent>
    </Dialog>
  );
}

function ClassHealthCard({ health }: { health: ClassHealth }) {
  const config = statusConfig[health.status];
  const [open, setOpen] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setOpen(true);
    }
  };

  return (
    <>
      <Card
        ref={cardRef}
        className="cursor-pointer overflow-hidden transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        role="button"
        tabIndex={0}
        aria-haspopup="dialog"
        aria-label={`${health.name}: ${config.label}. Ver detalhes da turma`}
        onClick={() => setOpen(true)}
        onKeyDown={onKeyDown}
        data-testid="class-health-card"
      >
        <div className={`h-[5px] ${config.color}`} data-testid="status-border" />

        <CardHeader className="pb-3">
          <div className="flex items-start justify-between gap-3">
            <CardTitle className="text-lg">{health.name}</CardTitle>
            <Badge variant={config.badgeVariant} className="shrink-0">
              {config.label}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            {health.teacher_names.length === 0
              ? "Sem professor"
              : health.teacher_names.length <= 2
                ? `Prof. ${health.teacher_names.join(", ")}`
                : `Prof. ${health.teacher_names[0]} +${health.teacher_names.length - 1}`}
          </p>
        </CardHeader>

        <CardContent className="space-y-4">
          <RevenueBlock health={health} />

          <div className="flex items-center justify-between border-t pt-3 text-sm" data-testid="active-students-row">
            <span className="text-muted-foreground">Alunos ativos</span>
            <span className="font-medium">
              {health.capacity === null ? `${health.activeStudents} · capacidade não definida` : `${health.activeStudents}/${health.capacity}`}
            </span>
          </div>

          <AlertChips health={health} />
        </CardContent>
      </Card>
      <ClassHealthDetails health={health} open={open} onOpenChange={setOpen} returnFocusTo={cardRef} />
    </>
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
