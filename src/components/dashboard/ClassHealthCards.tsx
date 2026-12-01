import { useState, useEffect, useCallback, useRef, type RefObject } from "react";
import { Link } from "react-router-dom";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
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
  type ClassHealthMetrics,
  type HealthContract,
  type HealthEnrollment,
  type HealthStudent,
} from "@/lib/classHealth";
import { classHealthChips, pctBR, studentsWithoutContractLabel, type ChipTone, type HealthChip } from "@/lib/classHealthChips";
import { BAR_COLORS, STATUS_COLORS } from "@/lib/classHealthColors";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  emptyFilterMessage,
  filterByStatus,
  sortWorstFirst,
  statusFilterChips,
  VISIBLE_CLASS_CARDS,
  type StatusFilter,
} from "@/lib/classHealthOrder";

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

// Cor da saúde: só na borda superior (card e modal) e no selo; tons e contraste em classHealthColors.ts.
const statusLabel: Record<ClassHealth["status"], string> = {
  excellent: "Excelente",
  good: "Bom",
  warning: "Atenção",
  critical: "Crítico",
  nodata: "Sem dados",
};
const BAR = BAR_COLORS;

// Classes literais para o Tailwind gerar; os mesmos hex de CHIP_COLORS (o teste do card confere).
const chipTone: Record<ChipTone, { box: string; dot: string }> = {
  critical: { box: "bg-[#FBE8E5] border-[#D64533]", dot: "bg-[#D64533]" },
  warning: { box: "bg-[#FCF2DF] border-[#E0A030]", dot: "bg-[#E0A030]" },
  neutral: { box: "bg-[#F1F3F2] border-[#C5CCC9]", dot: "bg-[#8A948F]" },
  ok: { box: "bg-[#E7F4EA] border-[#5FB871]", dot: "bg-[#5FB871]" },
};

const teachersLine = (names: string[]) => (names.length === 0 ? "Sem professor" : `Prof. ${names.join(", ")}`);

/** 'yyyy-MM' → "novembro de 2026". */
const monthLabel = (selectedMonth: string) => {
  const [y, m] = selectedMonth.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
};

function StatusBadge({ status }: { status: ClassHealth["status"] }) {
  const s = STATUS_COLORS[status];
  return (
    <span
      className="inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-semibold"
      style={{ backgroundColor: s.badgeBg, color: s.badgeText }}
      data-testid="status-badge"
    >
      {statusLabel[status]}
    </span>
  );
}

function Chip({ chip }: { chip: HealthChip }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium text-[#14201C] ${chipTone[chip.tone].box}`}
      data-testid={`chip-${chip.kind}`}
      data-tone={chip.tone}
    >
      <span className={`h-[7px] w-[7px] shrink-0 rounded-full ${chipTone[chip.tone].dot}`} aria-hidden="true" />
      {chip.label}
    </span>
  );
}

function LegendItem({ color, label, value, title, testId }: { color: string; label: string; value: string; title?: string; testId: string }) {
  return (
    <span className="block min-w-0" title={title} data-testid={testId}>
      <span className="flex items-center gap-1.5 whitespace-nowrap text-xs text-muted-foreground">
        <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: color }} aria-hidden="true" />
        {label}
      </span>
      <span className="block whitespace-nowrap text-sm font-bold">{value}</span>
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
  // Recebido no mês pode incluir serviços e atrasados: o segmento da barra fica limitado ao contratado.
  const capped = health.receivedRevenue - bar.received > 0.005;
  return (
    <span className="block space-y-2" data-testid="revenue-block">
      <span className="block">
        <span className="block text-sm text-muted-foreground">Recebido no mês</span>
        <span className="block text-3xl font-bold tracking-tight" data-testid="received-value">
          {formatCurrencyWhole(health.receivedRevenue)}
        </span>
      </span>
      {/* Barra de composição sobre o potencial da turma (100%); o fundo é a parte das vagas. */}
      <span
        className="flex h-[10px] w-full overflow-hidden rounded-full"
        style={{ backgroundColor: BAR.idle }}
        role="img"
        aria-label={`Recebido ${formatCurrencyWhole(bar.received)}, a receber ${formatCurrencyWhole(bar.toReceive)}, vagas ${formatCurrencyWhole(bar.idle)}, de ${formatCurrencyWhole(bar.potential)} de potencial`}
        data-testid="revenue-bar"
      >
        <span className="block h-full" style={{ width: `${bar.receivedPct}%`, backgroundColor: BAR.received }} data-testid="bar-received" />
        <span className="block h-full" style={{ width: `${bar.toReceivePct}%`, backgroundColor: BAR.toReceive }} data-testid="bar-to-receive" />
      </span>
      <span className="block text-sm" data-testid="potential-line">
        <span className="font-medium">{Math.round(bar.receivedPct)}%</span>{" "}
        {noCapacity
          ? "do contratado (capacidade não definida)"
          : `do potencial da turma (${formatCurrencyWhole(bar.potential)})`}
      </span>
      <span className="grid grid-cols-[repeat(3,minmax(0,1fr))] gap-2" data-testid="bar-legend">
        <LegendItem
          color={BAR.received}
          label="Recebido"
          value={formatCurrencyWhole(bar.received)}
          title={capped ? "limitado ao contratado" : undefined}
          testId="legend-received"
        />
        <LegendItem color={BAR.toReceive} label="A receber" value={formatCurrencyWhole(bar.toReceive)} testId="legend-to-receive" />
        <LegendItem
          color={BAR.idle}
          label="Vagas"
          value={noCapacity ? "—" : formatCurrencyWhole(bar.idle)}
          title={noCapacity ? "capacidade não definida" : undefined}
          testId="legend-idle"
        />
      </span>
    </span>
  );
}

function DetailRow({ label, value, testId }: { label: string; value: string; testId?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2" data-testid={testId}>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium">{value}</dd>
    </div>
  );
}

function ClassHealthDetails({
  health,
  selectedMonth,
  open,
  onOpenChange,
  returnFocusTo,
}: {
  health: ClassHealth;
  selectedMonth: string;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  returnFocusTo: RefObject<HTMLButtonElement>;
}) {
  const config = { label: statusLabel[health.status], hex: STATUS_COLORS[health.status].border };
  const noCapacity = health.capacity === null || health.occupancyPct === null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        hideClose
        className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-lg border-t-[5px] bg-white text-[#14201C]"
        style={{ borderTopColor: config.hex }}
        data-testid="class-health-dialog"
        // Sem DialogTrigger o Radix não sabe para onde devolver o foco: volta explicitamente para o card.
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          returnFocusTo.current?.focus();
        }}
      >
        <DialogHeader className="space-y-1 pr-12 text-left">
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle>{health.name}</DialogTitle>
            <StatusBadge status={health.status} />
          </div>
          <DialogDescription className="text-[#4A5652]">
            <span className="block">{teachersLine(health.teacher_names)}</span>
            <span className="block" data-testid="details-month">
              Referência: {monthLabel(selectedMonth)}
            </span>
          </DialogDescription>
        </DialogHeader>
        <DialogClose
          className="absolute right-2 top-2 inline-flex h-11 w-11 items-center justify-center rounded-md text-[#4A5652] hover:bg-[#F1F3F2] hover:text-[#14201C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="Fechar"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </DialogClose>
        <dl className="divide-y [&_dt]:text-[#4A5652]" data-testid="class-details">
          <DetailRow
            label="Alunos ativos"
            value={
              noCapacity
                ? `${health.activeStudents} · capacidade não definida`
                : `${health.activeStudents} de ${health.capacity} · ${pctBR(health.occupancyPct as number)}`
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
            value={
              health.potentialRevenue === null
                ? "capacidade não definida"
                : `${formatCurrency(health.potentialRevenue)} · ${pctBR(health.potentialPct ?? 0)}`
            }
          />
          <DetailRow label={`Inadimplência (${ROLLING_DELINQUENCY_MONTHS} meses)`} value={formatDelinquencyRate(health.defaultRate)} />
          {health.studentsWithoutContract > 0 && (
            <div className="py-2 text-sm font-medium" data-testid="details-without-contract">
              <dt className="sr-only">Contratos</dt>
              <dd>{studentsWithoutContractLabel(health.studentsWithoutContract)}</dd>
            </div>
          )}
        </dl>
        <Link
          to={`/relatorios?turma=${encodeURIComponent(health.id)}`}
          className="inline-flex min-h-11 items-center rounded-sm text-sm font-medium text-[#2F6B5F] underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Ver relatório da turma
        </Link>
      </DialogContent>
    </Dialog>
  );
}

function ClassHealthCard({ health, selectedMonth }: { health: ClassHealth; selectedMonth: string }) {
  const config = { label: statusLabel[health.status], hex: STATUS_COLORS[health.status].border };
  const [open, setOpen] = useState(false);
  const cardRef = useRef<HTMLButtonElement>(null);
  const chips = classHealthChips(health);
  const teachers = teachersLine(health.teacher_names);

  // <button> nativo: clique, Enter e Espaço abrem o modal sem tratamento de teclado próprio.
  return (
    <>
      <button
        type="button"
        ref={cardRef}
        className="flex h-full w-full flex-col overflow-hidden rounded-lg border bg-card text-left text-card-foreground shadow-sm transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        aria-haspopup="dialog"
        aria-label={`${health.name}: ${config.label}. Ver detalhes da turma`}
        onClick={() => setOpen(true)}
        data-testid="class-health-card"
      >
        <span className="block h-[5px] w-full shrink-0" style={{ backgroundColor: config.hex }} data-testid="status-border" />

        <span className="block w-full p-6 pb-3" data-testid="card-header">
          <span className="flex items-start justify-between gap-3">
            <span className="min-w-0 text-lg font-semibold leading-tight" data-testid="card-title">
              {health.name}
            </span>
            <StatusBadge status={health.status} />
          </span>
          <span className="mt-1 block truncate whitespace-nowrap text-sm text-muted-foreground" title={teachers} data-testid="card-teachers">
            {teachers}
          </span>
        </span>

        <span className="flex w-full flex-1 flex-col gap-4 px-6 pb-6">
          <RevenueBlock health={health} />

          <span className="flex items-center justify-between border-t pt-3 text-sm" data-testid="active-students-row">
            <span className="text-muted-foreground">Alunos ativos</span>
            <span className="font-medium">
              {health.capacity === null ? `${health.activeStudents} · capacidade não definida` : `${health.activeStudents}/${health.capacity}`}
            </span>
          </span>

          {/* Fixada no fim (mt-auto): alinha a linha de etiquetas dos cards da mesma fileira. */}
          <span className="mt-auto flex flex-wrap gap-2" data-testid="alert-chips">
            {chips.map((chip) => (
              <Chip key={chip.kind} chip={chip} />
            ))}
          </span>
        </span>
      </button>
      <ClassHealthDetails health={health} selectedMonth={selectedMonth} open={open} onOpenChange={setOpen} returnFocusTo={cardRef} />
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

  return <ClassHealthGrid classes={classes} selectedMonth={selectedMonth} />;
}

/** Turmas da mais crítica para a melhor, com filtro por status (só no cliente) e os primeiros cartões visíveis. */
function ClassHealthGrid({ classes, selectedMonth }: { classes: ClassHealth[]; selectedMonth: string }) {
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [expanded, setExpanded] = useState(false);
  const sorted = sortWorstFirst(classes);
  const filtered = filterByStatus(sorted, filter);
  const shown = expanded ? filtered : filtered.slice(0, VISIBLE_CLASS_CARDS);
  const hidden = filtered.length - VISIBLE_CLASS_CARDS;

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground" data-testid="class-health-summary">
        Da mais crítica para a melhor · {classes.length} {classes.length === 1 ? "turma" : "turmas"} · inadimplência em{" "}
        {ROLLING_DELINQUENCY_MONTHS} meses
      </p>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar turmas por status">
        {statusFilterChips(classes).map((chip) => (
          <Button
            key={chip.value}
            type="button"
            variant={filter === chip.value ? "default" : "outline"}
            className="h-11 rounded-full px-4"
            aria-pressed={filter === chip.value}
            onClick={() => {
              setFilter(chip.value);
              setExpanded(false);
            }}
          >
            {chip.label} <span className="ml-1 tabular-nums">{chip.count}</span>
          </Button>
        ))}
      </div>
      {filtered.length === 0 && filter !== "all" ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground" role="status">
          {emptyFilterMessage(filter)}
        </p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6" id="class-health-grid">
          {shown.map((health) => (
            <ClassHealthCard key={health.id} health={health} selectedMonth={selectedMonth} />
          ))}
        </div>
      )}
      {hidden > 0 && (
        <Button
          type="button"
          variant="outline"
          className="h-11"
          aria-expanded={expanded}
          aria-controls="class-health-grid"
          onClick={() => setExpanded((e) => !e)}
        >
          {expanded ? "Mostrar menos" : `Ver as ${filtered.length} turmas`}
        </Button>
      )}
    </div>
  );
}
