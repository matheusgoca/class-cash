import { FinancialMetrics } from "@/components/dashboard/FinancialMetrics";
import { AttentionCard } from "@/components/dashboard/AttentionCard";
import { ClassHealthCards } from "@/components/dashboard/ClassHealthCards";
import { DashboardCharts } from "@/components/dashboard/DashboardCharts";
import { useState } from "react";
import { format } from "date-fns";

const Index = () => {
  // Mês do seletor do topo ('yyyy-MM'): vale para as métricas e para a Saúde das Turmas.
  const [selectedMonth, setSelectedMonth] = useState(() => format(new Date(), "yyyy-MM"));

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Dashboard Financeiro</h1>
        <p className="text-muted-foreground">
          Visão geral da saúde financeira da escola
        </p>
      </div>

      <FinancialMetrics selectedMonth={selectedMonth} onMonthChange={setSelectedMonth} />

      <AttentionCard />

      <div>
        <h2 className="text-xl font-semibold mb-4">Análise de Dados</h2>
        <DashboardCharts />
      </div>

      <div>
        <h2 className="text-xl font-semibold mb-4">Saúde Financeira das Turmas</h2>
        <ClassHealthCards selectedMonth={selectedMonth} />
      </div>
    </div>
  );
};

export default Index;
