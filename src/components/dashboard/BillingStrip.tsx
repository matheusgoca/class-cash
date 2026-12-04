import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useSchool } from "@/contexts/SchoolContext";
import { formatCurrency } from "@/lib/calculations";
import { todaySaoPaulo } from "@/lib/dateUtils";
import { monthBounds } from "@/lib/classRevenue";
import { parseMonthKey, monthName } from "@/lib/dashboardMonth";
import { fetchAllRows, isIncompleteDataError } from "@/lib/fetchAllRows";
import { billingServerFilter, computeBillingStrip, UPCOMING_DAYS, type BillingRow, type BillingStrip as Strip } from "@/lib/billingStrip";
import { IncompleteDataNotice } from "@/components/common/IncompleteDataNotice";

/**
 * Cobrança: quatro totais de mensalidades e o atalho para o quadro de cobrança, que é a tela de Mensalidades
 * (o antigo quadro do Dashboard foi para lá; não há rota nova).
 */
export function BillingStrip({ selectedMonth }: { selectedMonth: string }) {
  const { schoolId } = useSchool();
  const [strip, setStrip] = useState<Strip | null>(null);
  const [incomplete, setIncomplete] = useState(false);

  useEffect(() => {
    if (!schoolId) return;
    let cancelled = false;
    const today = todaySaoPaulo();
    const { year, month } = parseMonthKey(selectedMonth);
    const bounds = monthBounds(year, month);
    setIncomplete(false);
    // Os tipos gerados do Supabase estão desatualizados em relação ao schema real (ver CLAUDE.md).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const db = supabase as any;
    fetchAllRows<BillingRow>(
      () =>
        db.from("tuitions")
          .select("id, amount, final_amount, status, due_date, paid_date, payment_method")
          .eq("school_id", schoolId)
          .or(billingServerFilter(today, bounds)),
      { label: "cobrança" },
    )
      .then((rows) => {
        if (!cancelled) setStrip(computeBillingStrip(rows, today, bounds));
      })
      .catch((e) => {
        console.error("BillingStrip error:", e);
        if (!cancelled && isIncompleteDataError(e)) setIncomplete(true);
      });
    return () => {
      cancelled = true;
    };
  }, [schoolId, selectedMonth]);

  if (incomplete) return <IncompleteDataNotice area="Cobrança" />;

  const items = strip
    ? [
        { label: "Vencidas", count: strip.overdue.count, value: strip.overdue.value, id: "overdue" },
        { label: "Vencem hoje", count: strip.dueToday.count, value: null, id: "today" },
        { label: `Próximos ${UPCOMING_DAYS} dias`, count: strip.next7Days.count, value: strip.next7Days.value, id: "next" },
        { label: `Pagas em ${monthName(selectedMonth)}`, count: strip.paidInMonth.count, value: strip.paidInMonth.value, id: "paid" },
      ]
    : [];

  return (
    <Card>
      <CardContent className="pt-6 space-y-4">
        {strip === null ? (
          <div className="h-16 rounded-lg bg-muted animate-pulse" aria-busy="true" />
        ) : (
          <dl className="grid grid-cols-2 lg:grid-cols-4 gap-3" data-testid="billing-strip">
            {items.map((i) => (
              <div key={i.id} className="rounded-lg border p-3 min-w-0">
                <dt className="text-xs text-muted-foreground">{i.label}</dt>
                <dd className="text-lg font-semibold tabular-nums" data-testid={`billing-${i.id}`}>
                  {i.count} {i.count === 1 ? "mensalidade" : "mensalidades"}
                </dd>
                {i.value !== null && <dd className="text-sm tabular-nums">{formatCurrency(i.value)}</dd>}
              </div>
            ))}
          </dl>
        )}
        <Button asChild variant="outline" className="h-11">
          <Link to="/mensalidades?aba=atraso">Abrir quadro de cobrança</Link>
        </Button>
        <p className="text-xs text-muted-foreground">
          Vencidas, hoje e próximos dias: situação de hoje, de qualquer mês. Pagas: pela data do pagamento no mês do seletor.
          Sem bolsa 100% e sem canceladas.
        </p>
      </CardContent>
    </Card>
  );
}
