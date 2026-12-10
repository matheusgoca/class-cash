import { useState, useEffect, useCallback, useRef, type RefObject } from "react";
import { Link } from "react-router-dom";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { useSchool } from "@/contexts/SchoolContext";
import { formatCurrency, formatCurrencyWhole } from "@/lib/calculations";
import { computeClassReceivedRevenue, monthBounds } from "@/lib/classRevenue";
import { fetchClassDelinquencyRates, fetchClassOldOverdue } from "@/lib/classHealthData";
import { LoadError } from "@/components/base/LoadError";
import { HEALTH_VIEW, oldOverdueLabel } from "@/lib/classHealthView";
import { StatusBadge } from "@/components/base/StatusBadge";
import { FilterChips } from "@/components/base/FilterChips";
import { fetchAllRows, checkRowCap, isIncompleteDataError } from "@/lib/fetchAllRows";
import { delinquencyPeriod, formatDelinquencyRate, ROLLING_DELINQUENCY_MONTHS } from "@/lib/delinquency";
import { IncompleteDataNotice } from "@/components/common/IncompleteDataNotice";
import {
  computeClassHealthMetrics,
  OLD_OVERDUE_DAYS,
  composeRevenueBar,
  type ClassHealthMetrics,
  type HealthContract,
  type HealthEnrollment,
  type HealthStudent,
} from "@/lib/classHealth";
import { classHealthChips, pctBR, studentsWithoutContractLabel, type ChipTone, type HealthChip } from "@/lib/classHealthChips";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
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
  contracts: { class_id: string | null } | null;
}

// Saúde: rótulo, tom do selo e cor da borda vêm de classHealthView.ts (a mesma apresentação da tela Turmas).
// Barra de composição: tokens fixos, a saúde não entra aqui.
const BAR = { received: "bg-status-previsto", toReceive: "bg-status-a-vencer", idle: "bg-muted" } as const;

// Etiquetas do card: o tom do chip vira o tom do StatusBadge (mesmo significado, sem cor própria).
const CHIP_BADGE_TONE: Record<ChipTone, "perigo" | "atencao" | "neutro" | "sucesso"> = {
  critical: "perigo",
  warning: "atencao",
  neutral: "neutro",
  ok: "sucesso",
};

const teachersLine = (names: string[]) => (names.length === 0 ? "Sem professor" : `Prof. ${names.join(", ")}`);

/** 'yyyy-MM' → "novembro de 2026". */
const monthLabel = (selectedMonth: string) => {
  const [y, m] = selectedMonth.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
};

function HealthBadge({ status }: { status: ClassHealth["status"] }) {
  return (
    <StatusBadge tone={HEALTH_VIEW[status].tone} className="shrink-0 px-2.5 font-semibold" data-testid="status-badge">
      {HEALTH_VIEW[status].label}
    </StatusBadge>
  );
}

function Chip({ chip }: { chip: HealthChip }) {
  return (
    <span data-testid={`chip-${chip.kind}`} data-tone={chip.tone}>
      <StatusBadge tone={CHIP_BADGE_TONE[chip.tone]} className="whitespace-nowrap px-2.5 font-medium">
        {chip.label}
      </StatusBadge>
    </span>
  );
}

function LegendItem({ color, label, value, title, testId }: { color: string; label: string; value: string; title?: string; testId: string }) {
  return (
    <span className="block min-w-0" title={title} data-testid={testId}>
      <span className="flex items-center gap-1.5 whitespace-nowrap text-xs text-muted-foreground">
        <span className={cn("inline-block h-2 w-2 shrink-0 rounded-full", color)} aria-hidden="true" />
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
        className={cn("flex h-[10px] w-full overflow-hidden rounded-full", BAR.idle)}
        role="img"
        aria-label={`Recebido ${formatCurrencyWhole(bar.received)}, a receber ${formatCurrencyWhole(bar.toReceive)}, vagas ${formatCurrencyWhole(bar.idle)}, de ${formatCurrencyWhole(bar.potential)} de potencial`}
        data-testid="revenue-bar"
      >
        <span className={cn("block h-full", BAR.received)} style={{ width: `${bar.receivedPct}%` }} data-testid="bar-received" />
        <span className={cn("block h-full", BAR.toReceive)} style={{ width: `${bar.toReceivePct}%` }} data-testid="bar-to-receive" />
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
  returnFocusTo: RefObject<HTMLButtonElement | null>;
}) {
  const noCapacity = health.capacity === null || health.occupancyPct === null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        hideClose
        className={cn("max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-lg border-t-[5px]", HEALTH_VIEW[health.status].borderClass)}
        data-testid="class-health-dialog"
        // Sem DialogTrigger o Radix não sabe para onde devolver o foco: volta explicitamente para o card (aberto pelo link
        // ?turma= não há card clicado: o foco segue o padrão do Radix).
        onCloseAutoFocus={(e) => {
          if (!returnFocusTo.current) return;
          e.preventDefault();
          returnFocusTo.current.focus();
        }}
      >
        <DialogHeader className="space-y-1 pr-12 text-left">
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle>{health.name}</DialogTitle>
            <HealthBadge status={health.status} />
          </div>
          <DialogDescription>
            <span className="block">{teachersLine(health.teacher_names)}</span>
            <span className="block" data-testid="details-month">
              Referência: {monthLabel(selectedMonth)}
            </span>
          </DialogDescription>
        </DialogHeader>
        <DialogClose
          className="absolute right-2 top-2 inline-flex h-11 w-11 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="Fechar"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </DialogClose>
        <dl className="divide-y" data-testid="class-details">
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
          <DetailRow label={`Inadimplência (${ROLLING_DELINQUENCY_MONTHS} meses, ${delinquencyPeriod(selectedMonth).label})`} value={formatDelinquencyRate(health.defaultRate)} />
          {health.oldOverdueStudents > 0 && (
            <div className="py-2 text-sm font-medium">
              <dt className="sr-only">Atraso antigo</dt>
              <dd data-testid="details-old-overdue">
                {oldOverdueLabel(health.oldOverdueStudents)} com mensalidade vencida há mais de {OLD_OVERDUE_DAYS} dias. Situação de hoje,
                qualquer que seja o mês escolhido.
              </dd>
            </div>
          )}
          {health.studentsWithoutContract > 0 && (
            <div className="py-2 text-sm font-medium" data-testid="details-without-contract">
              <dt className="sr-only">Contratos</dt>
              <dd>{studentsWithoutContractLabel(health.studentsWithoutContract)}</dd>
            </div>
          )}
        </dl>
        <Link
          to={`/relatorios?turma=${encodeURIComponent(health.id)}`}
          className="inline-flex min-h-11 items-center rounded-sm text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Ver relatório da turma
        </Link>
      </DialogContent>
    </Dialog>
  );
}

function ClassHealthCard({ health, onOpen }: { health: ClassHealth; onOpen: (trigger: HTMLButtonElement) => void }) {
  const chips = classHealthChips(health);
  const teachers = teachersLine(health.teacher_names);

  // <button> nativo: clique, Enter e Espaço abrem o modal sem tratamento de teclado próprio.
  return (
      <button
        type="button"
        className="flex h-full w-full flex-col overflow-hidden rounded-lg border bg-card text-left text-card-foreground shadow-sm transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        aria-haspopup="dialog"
        aria-label={`${health.name}: ${HEALTH_VIEW[health.status].label}. Ver detalhes da turma`}
        onClick={(e) => onOpen(e.currentTarget)}
        data-testid="class-health-card"
      >
        <span className={cn("block h-[5px] w-full shrink-0 border-t-[5px]", HEALTH_VIEW[health.status].borderClass)} data-testid="status-border" />

        <span className="block w-full p-6 pb-3" data-testid="card-header">
          <span className="flex items-start justify-between gap-3">
            <span className="min-w-0 text-lg font-semibold leading-tight" data-testid="card-title">
              {health.name}
            </span>
            <HealthBadge status={health.status} />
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
  );
}

const COLORS = ["#3B82F6", "#10B981", "#F59E0B", "#EF4444", "#8B5CF6", "#F97316", "#06B6D4", "#84CC16"];

/** `selectedMonth` no formato 'yyyy-MM' (o mesmo seletor do topo do Dashboard). */
export function ClassHealthCards({ selectedMonth, openClassId, onDetailsClosed }: { selectedMonth: string; openClassId?: string | null; onDetailsClosed?: () => void }) {
  const { schoolId } = useSchool();
  const [classes, setClasses] = useState<ClassHealth[]>([]);
  const [loading, setLoading] = useState(true);
  const [incomplete, setIncomplete] = useState(false);
  const [failed, setFailed] = useState(false);

  const fetchClassData = useCallback(async () => {
    setIncomplete(false);
    setFailed(false);
    try {
      const [yearNum, monthNum] = selectedMonth.split("-").map(Number);
      const year = yearNum;
      const month = monthNum - 1; // 0-indexed
      const { start, end } = monthBounds(year, month);

      // Os tipos gerados do Supabase estão desatualizados em relação ao schema real (ver CLAUDE.md).
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const db = supabase as any;
      // Listas que crescem com a escola vêm paginadas (fetchAllRows), sem o corte de 1.000 linhas da API.
      // A inadimplência por turma vem de fetchClassDelinquencyRates (a mesma busca e a mesma conta da tela Turmas).
      const [
        { data: classData, error: classError },
        studentsData,
        enrollmentsData,
        contractsData,
        defaultRateByClass,
        oldOverdueStudentsByClass,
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
        fetchClassDelinquencyRates(db, schoolId, year, month),
        fetchClassOldOverdue(db, schoolId),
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
      const metrics = computeClassHealthMetrics({
        classes: classRows,
        students: studentsData,
        enrollments,
        contracts: contractsData,
        receivedByClass,
        defaultRateByClass,
        oldOverdueStudentsByClass,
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
      // Sem os atrasos não há teto: melhor não mostrar saúde nenhuma.
      else setFailed(true);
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
  if (failed) {
    return (
      <LoadError
        message="Não carregou a saúde das turmas. Verifique a conexão e tente de novo."
        onRetry={() => {
          setLoading(true);
          void fetchClassData();
        }}
      />
    );
  }

  return <ClassHealthGrid classes={classes} selectedMonth={selectedMonth} openClassId={openClassId} onDetailsClosed={onDetailsClosed} />;
}

/** Turmas da mais crítica para a melhor, com filtro por status (só no cliente) e os primeiros cartões visíveis. */
function ClassHealthGrid({ classes, selectedMonth, openClassId, onDetailsClosed }: {
  classes: ClassHealth[];
  selectedMonth: string;
  /** Turma que abre o modal logo ao montar (link ?turma= da tela Turmas); id que não existe é ignorado. */
  openClassId?: string | null;
  onDetailsClosed?: () => void;
}) {
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [expanded, setExpanded] = useState(false);
  const [openId, setOpenId] = useState<string | null>(() => (openClassId && classes.some((c) => c.id === openClassId) ? openClassId : null));
  // O botão do card clicado: o foco volta para ele ao fechar o modal. O modal é único e fica fora dos cartões, para abrir
  // também uma turma que está escondida atrás de "Ver as N turmas".
  const trigger = useRef<HTMLButtonElement | null>(null);
  const sorted = sortWorstFirst(classes);
  const filtered = filterByStatus(sorted, filter);
  const shown = expanded ? filtered : filtered.slice(0, VISIBLE_CLASS_CARDS);
  const hidden = filtered.length - VISIBLE_CLASS_CARDS;
  const detail = classes.find((c) => c.id === openId) ?? null;

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground" data-testid="class-health-summary">
        Da mais crítica para a melhor · {classes.length} {classes.length === 1 ? "turma" : "turmas"} · inadimplência:{" "}
        {ROLLING_DELINQUENCY_MONTHS} últimos meses fechados até o mês escolhido ({delinquencyPeriod(selectedMonth).label}) · atraso de mais de{" "}
        {OLD_OVERDUE_DAYS} dias (situação de hoje) limita a saúde a Atenção
      </p>
      <FilterChips
        label="Filtrar turmas por status"
        chips={statusFilterChips(classes).map((c) => ({ value: c.value, label: c.label, count: c.count }))}
        selected={filter}
        hasActiveFilters={filter !== "all"}
        onChange={(value) => {
          setFilter((value || "all") as StatusFilter);
          setExpanded(false);
        }}
        onClear={() => {
          setFilter("all");
          setExpanded(false);
        }}
      />
      {filtered.length === 0 && filter !== "all" ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground" role="status">
          {emptyFilterMessage(filter)}
        </p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6" id="class-health-grid">
          {shown.map((health) => (
            <ClassHealthCard
              key={health.id}
              health={health}
              onOpen={(el) => {
                trigger.current = el;
                setOpenId(health.id);
              }}
            />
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
      {detail && (
        <ClassHealthDetails
          health={detail}
          selectedMonth={selectedMonth}
          open
          onOpenChange={(o) => {
            if (o) return;
            setOpenId(null);
            onDetailsClosed?.();
          }}
          returnFocusTo={trigger}
        />
      )}
    </div>
  );
}
