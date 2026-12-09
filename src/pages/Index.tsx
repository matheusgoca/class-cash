import { FinancialMetrics } from "@/components/dashboard/FinancialMetrics";
import { AttentionCard } from "@/components/dashboard/AttentionCard";
import { ClassHealthCards } from "@/components/dashboard/ClassHealthCards";
import { DashboardCharts } from "@/components/dashboard/DashboardCharts";
import { DashboardHeader } from "@/components/dashboard/DashboardHeader";
import { BillingStrip } from "@/components/dashboard/BillingStrip";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { currentMonthSaoPaulo } from "@/lib/dateUtils";

// Ordem do Dashboard: valores do mês → turmas → análise → cobrança → avisos do dia.
const Index = () => {
  // Mês do seletor do cabeçalho ('yyyy-MM'): vale para os valores do mês e para a Saúde das Turmas. Abre no mês corrente.
  const [selectedMonth, setSelectedMonth] = useState(() => currentMonthSaoPaulo());
  // ?turma=<id> (link "Ver saúde" da tela Turmas): abre o modal daquela turma. O Dashboard sempre abre no mês corrente, o mesmo
  // da tela Turmas, para o selo bater. Ao fechar o modal o parâmetro sai da URL (recarregar não reabre).
  const [params, setParams] = useSearchParams();
  const openClassId = params.get("turma");

  return (
    <div className="space-y-8">
      <DashboardHeader selectedMonth={selectedMonth} onMonthChange={setSelectedMonth} />

      <section aria-labelledby="valores-do-mes">
        <h2 id="valores-do-mes" className="text-xl font-semibold mb-4">Valores do mês</h2>
        <FinancialMetrics selectedMonth={selectedMonth} />
      </section>

      <section aria-labelledby="saude-das-turmas">
        <h2 id="saude-das-turmas" className="text-xl font-semibold mb-4">Saúde Financeira das Turmas</h2>
        <ClassHealthCards
          selectedMonth={selectedMonth}
          openClassId={openClassId}
          onDetailsClosed={() =>
            setParams((prev) => {
              const next = new URLSearchParams(prev);
              next.delete("turma");
              return next;
            }, { replace: true })
          }
        />
      </section>

      <section aria-labelledby="analise-de-dados">
        <h2 id="analise-de-dados" className="text-xl font-semibold mb-4">Análise</h2>
        <DashboardCharts selectedMonth={selectedMonth} />
      </section>

      <section aria-labelledby="cobranca">
        <h2 id="cobranca" className="text-xl font-semibold mb-4">Cobrança</h2>
        <BillingStrip selectedMonth={selectedMonth} />
      </section>

      <AttentionCard />
    </div>
  );
};

export default Index;
