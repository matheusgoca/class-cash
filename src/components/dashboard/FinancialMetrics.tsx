import { fetchPayrollByMonth, payrollOf } from "@/lib/payroll";
import { useState, useEffect, type ReactNode } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { useSchool } from "@/contexts/SchoolContext";
import { formatCurrency } from "@/lib/calculations";
import { dueOrPaidBetween } from "@/lib/financialBalance";
import {
  computeDelinquency,
  formatDelinquencyRate,
  monthWindow,
  rollingMonthsWindow,
  ROLLING_DELINQUENCY_MONTHS,
  type DelinquencyResult,
} from "@/lib/delinquency";
import { todaySaoPaulo } from "@/lib/dateUtils";
import { monthBounds } from "@/lib/classRevenue";
import { fetchAllRows, isIncompleteDataError } from "@/lib/fetchAllRows";
import { IncompleteDataNotice } from "@/components/common/IncompleteDataNotice";
import {
  computeMonthValues,
  computeSchoolBase,
  monthKind,
  monthName,
  parseMonthKey,
  percentChange,
  projectedMonthResult,
  receivedShareOfForecast,
  shiftMonth,
  type MonthKind,
  type MonthValues,
  type SchoolBase,
} from "@/lib/dashboardMonth";
import { DollarSign } from "lucide-react";

interface AmountRow {
  amount: number | string;
  status: string;
  due_date: string;
  paid_date: string | null;
}
interface TuitionRow extends AmountRow {
  final_amount: number | string | null;
  payment_method: string | null;
}

interface Loaded {
  hasData: boolean;
  current: MonthValues;
  previous: MonthValues;
  delinquencyMonth: DelinquencyResult;
  delinquency3m: DelinquencyResult;
  base: SchoolBase;
}

// Variação só em texto (com sinal, nunca só pela cor). Contraste ≥ 4,5:1 nos dois temas.
const GOOD = "text-green-800 dark:text-green-400";
const BAD = "text-red-700 dark:text-red-400";

function formatPct(v: number): string {
  const s = Math.abs(v).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return `${v > 0 ? "+" : v < 0 ? "−" : ""}${s}%`;
}

/** Variação vs o mês anterior. `higherIsBetter`: receita e resultado (alta em verde); despesa é o contrário (alta em vermelho). */
function Change({ value, higherIsBetter, suffix }: { value: number | null; higherIsBetter: boolean; suffix?: string }) {
  if (value === null) return <span className="text-muted-foreground">sem base de comparação</span>;
  const good = value === 0 ? null : value > 0 === higherIsBetter;
  return (
    <span className={good === null ? "text-muted-foreground" : good ? GOOD : BAD}>
      {formatPct(value)}
      {suffix ? ` ${suffix}` : ""}
    </span>
  );
}

export function FinancialMetrics({
  selectedMonth,
}: {
  selectedMonth: string;
  /** Mantido por compatibilidade: o seletor de mês agora fica no cabeçalho do Dashboard. */
  onMonthChange?: (month: string) => void;
}) {
  const { schoolId } = useSchool();
  const [incomplete, setIncomplete] = useState(false);
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<Loaded | null>(null);

  useEffect(() => {
    if (!schoolId) return;
    let cancelled = false;
    setLoading(true);
    setIncomplete(false);
    load(schoolId, selectedMonth)
      .then((d) => {
        if (!cancelled) setData(d);
      })
      .catch((error) => {
        console.error("Error fetching metrics:", error);
        if (!cancelled && isIncompleteDataError(error)) setIncomplete(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [schoolId, selectedMonth]);

  if (loading) {
    return (
      <div className="space-y-4" aria-busy="true">
        <div className="h-32 rounded-lg bg-muted animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-24 rounded-lg bg-muted animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (incomplete) return <IncompleteDataNotice area="Valores do mês" />;
  if (!data) return null;

  if (!data.hasData) {
    return (
      <div className="rounded-lg border border-dashed p-10 text-center text-muted-foreground">
        <DollarSign className="mx-auto h-10 w-10 mb-3 opacity-30" aria-hidden="true" />
        <p className="text-base font-medium">Nenhum dado financeiro ainda</p>
        <p className="text-sm mt-1">Cadastre alunos, crie contratos e gere mensalidades para ver as métricas aqui.</p>
      </div>
    );
  }

  const kind = monthKind(selectedMonth, todaySaoPaulo());
  return <MonthValuesView month={selectedMonth} kind={kind} data={data} />;
}

async function load(schoolId: string, selectedMonth: string): Promise<Loaded> {
  const { year, month } = parseMonthKey(selectedMonth);
  const prev = parseMonthKey(shiftMonth(selectedMonth, -1));
  const today = todaySaoPaulo();
  // Mensalidades: M−2..M (a inadimplência de 3 meses precisa da janela inteira); serviços e despesas: M−1..M.
  // Só linhas com vencimento OU pagamento na janela, filtradas no servidor e paginadas (fetchAllRows).
  const first = parseMonthKey(shiftMonth(selectedMonth, -(ROLLING_DELINQUENCY_MONTHS - 1)));
  const end = monthBounds(year, month).end;
  const tuitionWindow = dueOrPaidBetween(monthBounds(first.year, first.month).start, end);
  const moneyWindow = dueOrPaidBetween(monthBounds(prev.year, prev.month).start, end);
  // Os tipos gerados do Supabase estão desatualizados em relação ao schema real (ver CLAUDE.md).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = supabase as any;

  const [
    // teachers.salary é restrito a admin/financial no RLS: a contagem vem da view sem salário e a folha, de uma função
    // que só devolve o agregado por mês (regra mensal, D6: quem saiu entra só até o mês da saída).
    { count: teachersCount, error: teachersError },
    payrollWindow,
    activePayroll,
    // Só para o "sem dados ainda": existe alguma mensalidade não cancelada com valor? (contagem no servidor)
    { count: tuitionsWithValue, error: anyTuitionError },
    tuitions,
    expenses,
    serviceCharges,
    students,
    contracts,
    classes,
  ] = await Promise.all([
    db.from("teachers_directory").select("id", { count: "exact", head: true }).eq("school_id", schoolId).eq("status", "active"),
    fetchPayrollByMonth(db, schoolId, shiftMonth(selectedMonth, -1), selectedMonth),
    // "Base da escola" é a situação de HOJE: folha de quem está ativo agora (RPC antiga, um número). A folha do mês
    // (que inclui quem saiu no mês) fica só nos blocos do mês selecionado.
    db.rpc("get_active_teachers_salary_sum", { p_school_id: schoolId }),
    db.from("tuitions").select("id", { count: "exact", head: true }).eq("school_id", schoolId).neq("status", "cancelled")
      .or("final_amount.gt.0,and(final_amount.is.null,amount.gt.0)"),
    fetchAllRows<TuitionRow>(
      () => db.from("tuitions").select("id, amount, final_amount, status, due_date, paid_date, payment_method").eq("school_id", schoolId).or(tuitionWindow),
      { label: "mensalidades do mês" },
    ),
    fetchAllRows<AmountRow>(
      () => db.from("expenses").select("id, amount, status, due_date, paid_date").eq("school_id", schoolId).or(moneyWindow),
      { label: "despesas do mês" },
    ),
    fetchAllRows<AmountRow>(
      () => db.from("service_charges").select("id, amount, status, due_date, paid_date").eq("school_id", schoolId).or(moneyWindow),
      { label: "serviços do mês" },
    ),
    fetchAllRows<{ id: string; status: string | null }>(() => db.from("students").select("id, status").eq("school_id", schoolId), {
      label: "alunos",
    }),
    fetchAllRows<{ student_id: string; status: string; start_date: string; end_date: string; final_amount: number | string | null }>(
      () => db.from("contracts").select("student_id, status, start_date, end_date, final_amount").eq("school_id", schoolId).eq("status", "active"),
      { label: "contratos ativos" },
    ),
    fetchAllRows<{ id: string; max_capacity: number | null }>(() => db.from("classes").select("id, max_capacity").eq("school_id", schoolId), {
      label: "turmas",
    }),
  ]);
  if (teachersError) throw teachersError;
  if (activePayroll.error) throw activePayroll.error;
  if (anyTuitionError) throw anyTuitionError;

  const money = { tuitions, serviceCharges, expenses };
  const prevKey = shiftMonth(selectedMonth, -1);
  const activeTuitions = tuitions.filter((t) => t.status !== "cancelled");
  const base = computeSchoolBase({ students, contracts, classes, teachers: teachersCount ?? 0, payroll: Number(activePayroll.data ?? 0), today });

  return {
    hasData: students.length > 0 || (tuitionsWithValue ?? 0) > 0,
    current: computeMonthValues({ ...money, monthlySalaries: payrollOf(payrollWindow, selectedMonth), year, month }),
    previous: computeMonthValues({ ...money, monthlySalaries: payrollOf(payrollWindow, prevKey), year: prev.year, month: prev.month }),
    // Definição única (delinquency.ts): vencido e não pago ÷ vencido, data de hoje em São Paulo, sem canceladas e sem
    // bolsa 100%. Sem nada vencido: "Sem histórico de cobrança".
    delinquencyMonth: computeDelinquency(activeTuitions, monthWindow(year, month), today),
    delinquency3m: computeDelinquency(activeTuitions, rollingMonthsWindow(year, month, ROLLING_DELINQUENCY_MONTHS), today),
    base,
  };
}

function MetricCard({ title, value, children, testId }: { title: string; value: ReactNode; children?: ReactNode; testId?: string }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-bold" data-testid={testId}>
          {value}
        </div>
        <div className="text-xs text-muted-foreground mt-1 space-y-0.5">{children}</div>
      </CardContent>
    </Card>
  );
}

function MonthValuesView({ month, kind, data }: { month: string; kind: MonthKind; data: Loaded }) {
  const { current: cur, previous: prev } = data;
  const closed = kind === "closed";
  const prevName = monthName(shiftMonth(month, -1));
  const projected = projectedMonthResult(cur, prev);
  const share = receivedShareOfForecast(cur);
  const expensesShown = closed ? cur.otherExpensesPaid : cur.expensesLaunched;

  return (
    <div className="space-y-4">

      <Card className="border-2 border-primary/20">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-medium text-muted-foreground">
            {closed ? "Saldo do mês" : "Resultado previsto do mês"}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="text-4xl font-bold" data-testid="highlight-value">
            {formatCurrency(closed ? cur.result : projected)}
          </div>
          {closed ? (
            <p className="text-sm mt-2">
              <Change value={percentChange(cur.result, prev.result)} higherIsBetter suffix={`vs ${prevName}`} />
            </p>
          ) : (
            <>
              <p className="text-sm mt-2">
                Até agora: <span className="font-semibold">{formatCurrency(cur.result)}</span>{" "}
                <span className="text-muted-foreground">(salários entram desde o dia 1)</span>
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                Previsto recebido − salários − a maior entre as despesas lançadas no mês e as de {prevName}.
              </p>
            </>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <MetricCard title="Recebido no mês" value={formatCurrency(cur.totalReceived)} testId="received-month">
          {closed ? (
            <p>
              <Change value={percentChange(cur.totalReceived, prev.totalReceived)} higherIsBetter suffix={`vs ${prevName}`} />
            </p>
          ) : (
            <p>{share === null ? "Nenhum valor previsto no mês" : `${Math.round(share)}% do previsto`}</p>
          )}
        </MetricCard>

        <MetricCard title="Inadimplência do mês" value={formatDelinquencyRate(data.delinquencyMonth.rate)} testId="monthly-delinquency">
          <p>
            {data.delinquencyMonth.rate === null
              ? "Nenhuma mensalidade vencida no mês"
              : `${formatCurrency(data.delinquencyMonth.overdue)} em atraso`}
          </p>
          {!closed && <p data-testid="delinquency-3m">Em 3 meses: {formatDelinquencyRate(data.delinquency3m.rate)}</p>}
        </MetricCard>

        <MetricCard title="Despesas do mês" value={formatCurrency(cur.salaries + expensesShown)} testId="expenses-month">
          <p>
            Salários {formatCurrency(cur.salaries)} · {closed ? "outras" : "outras lançadas"} {formatCurrency(expensesShown)}
          </p>
          {closed && (
            <p>
              <Change
                value={percentChange(cur.salaries + cur.otherExpensesPaid, prev.salaries + prev.otherExpensesPaid)}
                higherIsBetter={false}
                suffix={`vs ${prevName}`}
              />
            </p>
          )}
        </MetricCard>
      </div>

      <SummaryTable month={month} closed={closed} cur={cur} prev={prev} projected={projected} />
      <SchoolBaseBlock base={data.base} />
    </div>
  );
}

interface Line {
  label: string;
  key: "tuitions" | "services" | "received" | "salaries" | "expenses" | "result";
  higherIsBetter: boolean;
  strong?: boolean;
}
const LINES: Line[] = [
  { label: "Mensalidades recebidas", key: "tuitions", higherIsBetter: true },
  { label: "Serviços recebidos", key: "services", higherIsBetter: true },
  { label: "Total recebido", key: "received", higherIsBetter: true, strong: true },
  { label: "Salários", key: "salaries", higherIsBetter: false },
  { label: "Outras despesas", key: "expenses", higherIsBetter: false },
  { label: "Resultado", key: "result", higherIsBetter: true, strong: true },
];

const realized = (v: MonthValues): Record<Line["key"], number> => ({
  tuitions: v.tuitionsReceived,
  services: v.servicesReceived,
  received: v.totalReceived,
  salaries: v.salaries,
  expenses: v.otherExpensesPaid,
  result: v.result,
});

function SummaryTable({ month, closed, cur, prev, projected }: { month: string; closed: boolean; cur: MonthValues; prev: MonthValues; projected: number }) {
  const prevKey = shiftMonth(month, -1);
  const name = monthName(month, { capital: true });
  const prevName = monthName(prevKey, { capital: true });
  const forecast: Record<Line["key"], number> = {
    tuitions: cur.tuitionsForecast,
    services: cur.servicesForecast,
    received: cur.totalForecast,
    salaries: cur.salaries,
    expenses: Math.max(cur.expensesLaunched, prev.otherExpensesPaid),
    result: projected,
  };
  // Cada coluna usa a folha do PRÓPRIO mês (regra mensal, D6): não há mais nota de "salário atual".
  const columns: { header: string; values: Record<Line["key"], number> }[] = closed
    ? [
        { header: name, values: realized(cur) },
        { header: prevName, values: realized(prev) },
      ]
    : [
        { header: "Até agora", values: realized(cur) },
        { header: "Previsto no mês", values: forecast },
        { header: `${prevName} fechado`, values: realized(prev) },
      ];

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base font-semibold" id="resumo-financeiro">
          Resumo financeiro do mês
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="overflow-x-auto" role="region" aria-labelledby="resumo-financeiro" tabIndex={0}>
          <table className="w-full min-w-[480px] text-sm" data-testid="summary-table">
            <caption className="sr-only">
              Resumo financeiro de {monthName(month, { year: true })}
              {closed ? `, comparado com ${monthName(prevKey)}` : ", até agora e previsto"}
            </caption>
            <thead>
              <tr className="border-b">
                <th scope="col" className="py-2 pr-4 text-left font-medium text-muted-foreground">
                  Linha
                </th>
                {columns.map((c) => (
                  <th key={c.header} scope="col" className="py-2 px-2 text-right font-medium text-muted-foreground">
                    {c.header}
                  </th>
                ))}
                {closed && (
                  <th scope="col" className="py-2 pl-2 text-right font-medium text-muted-foreground">
                    Variação
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {LINES.map((l) => (
                <tr key={l.key} className={`border-b last:border-0 ${l.strong ? "font-semibold" : ""}`}>
                  <th scope="row" className={`py-2 pr-4 text-left ${l.strong ? "font-semibold" : "font-normal"}`}>
                    {l.label}
                  </th>
                  {columns.map((c) => (
                    <td key={c.header} className="py-2 px-2 text-right tabular-nums whitespace-nowrap">
                      {formatCurrency(c.values[l.key])}
                    </td>
                  ))}
                  {closed && (
                    <td className="py-2 pl-2 text-right tabular-nums whitespace-nowrap">
                      <Change value={percentChange(columns[0].values[l.key], columns[1].values[l.key])} higherIsBetter={l.higherIsBetter} />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground mt-3">
          Recebido e despesas pagas pela data do pagamento.
          {!closed && " Previsto pela data de vencimento; outras despesas previstas = a maior entre as lançadas no mês e as do mês anterior fechado."}{" "}
          Salários: a folha de cada mês, pela data de inativação do professor.
        </p>
      </CardContent>
    </Card>
  );
}

function SchoolBaseBlock({ base }: { base: SchoolBase }) {
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const items: { label: string; value: number; detail: string }[] = [
    {
      label: "Alunos ativos",
      value: base.activeStudents,
      detail: `${plural(base.inactiveStudents, "inativo", "inativos")}${base.scholarshipStudents ? ` · ${plural(base.scholarshipStudents, "bolsista", "bolsistas")} (100%)` : ""}`,
    },
    {
      label: "Contratos ativos",
      value: base.activeContracts,
      detail: `${plural(base.activeStudentsWithoutContract, "aluno ativo", "alunos ativos")} sem contrato ativo`,
    },
    { label: "Professores", value: base.teachers, detail: `Folha dos ativos ${formatCurrency(base.payroll)}` },
    {
      label: "Turmas",
      value: base.classes,
      detail: `Capacidade total ${base.totalCapacity}${base.classesWithoutCapacity ? ` · ${base.classesWithoutCapacity} sem capacidade` : ""}`,
    },
  ];
  return (
    <div aria-labelledby="base-da-escola">
      <h3 id="base-da-escola" className="text-sm font-semibold mb-2">
        Base da escola <span className="font-normal text-muted-foreground">· situação de hoje</span>
      </h3>
      <dl className="grid grid-cols-2 lg:grid-cols-4 gap-3" data-testid="school-base">
        {items.map((i) => (
          <div key={i.label} className="rounded-lg border p-3 min-w-0">
            <dt className="text-xs text-muted-foreground">{i.label}</dt>
            <dd className="text-lg font-semibold">{i.value}</dd>
            <dd className="text-xs text-muted-foreground break-words">{i.detail}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
