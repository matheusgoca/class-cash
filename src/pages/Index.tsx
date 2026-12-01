import { FinancialMetrics } from "@/components/dashboard/FinancialMetrics";
import { AttentionCard } from "@/components/dashboard/AttentionCard";
import { ClassHealthCards } from "@/components/dashboard/ClassHealthCards";
import { DashboardCharts } from "@/components/dashboard/DashboardCharts";
import { DashboardHeader } from "@/components/dashboard/DashboardHeader";
import { useState } from "react";
import { currentMonthSaoPaulo } from "@/lib/dateUtils";

// Ordem do Dashboard: valores do mês → turmas → análise → avisos do dia.
const Index = () => {
  // Mês do seletor do cabeçalho ('yyyy-MM'): vale para os valores do mês e para a Saúde das Turmas. Abre no mês corrente.
  const [selectedMonth, setSelectedMonth] = useState(() => currentMonthSaoPaulo());

  return (
    <div className="space-y-8">
      <DashboardHeader selectedMonth={selectedMonth} onMonthChange={setSelectedMonth} />

      <section aria-labelledby="valores-do-mes">
        <h2 id="valores-do-mes" className="text-xl font-semibold mb-4">Valores do mês</h2>
        <FinancialMetrics selectedMonth={selectedMonth} />
      </section>

      <section aria-labelledby="saude-das-turmas">
        <h2 id="saude-das-turmas" className="text-xl font-semibold mb-4">Saúde Financeira das Turmas</h2>
        <ClassHealthCards selectedMonth={selectedMonth} />
      </section>

      <section aria-labelledby="analise-de-dados">
        <h2 id="analise-de-dados" className="text-xl font-semibold mb-4">Análise de Dados</h2>
        <DashboardCharts />
      </section>

      <AttentionCard />
    </div>
  );
};

export default Index;
