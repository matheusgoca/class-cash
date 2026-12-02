// Vigência de contrato HOJE, usada pela tela Contratos e pela "Base da escola" do Dashboard (dashboardMonth.ts).
// `today` = 'YYYY-MM-DD' de São Paulo (todaySaoPaulo()); comparação de strings, sem converter para Date.
// O card Saúde das Turmas responde outra pergunta ("em vigor no mês do seletor") e fica em classHealth.ts.

interface VigencyContract {
  status: string;
  start_date: string;
  end_date: string;
}

/** Em vigor hoje = status 'active' e início ≤ hoje ≤ fim. */
export function isContractInForceToday(c: VigencyContract, today: string): boolean {
  return c.status === "active" && c.start_date <= today && c.end_date >= today;
}

/** Agendado = status 'active' com início depois de hoje (ex.: rematrícula do ano que vem). */
export function isContractScheduled(c: VigencyContract, today: string): boolean {
  return c.status === "active" && c.start_date > today;
}

export interface ContractSummary {
  /** Todos os contratos, de qualquer status e data. */
  total: number;
  /** Em vigor hoje. */
  active: number;
  /** Soma de final_amount dos em vigor hoje. */
  activeRevenue: number;
  scheduled: number;
  suspended: number;
  cancelled: number;
}

export function summarizeContracts(
  contracts: (VigencyContract & { final_amount?: number | string | null })[],
  today: string,
): ContractSummary {
  const inForce = contracts.filter((c) => isContractInForceToday(c, today));
  return {
    total: contracts.length,
    active: inForce.length,
    activeRevenue: inForce.reduce((sum, c) => sum + Number(c.final_amount ?? 0), 0),
    scheduled: contracts.filter((c) => isContractScheduled(c, today)).length,
    suspended: contracts.filter((c) => c.status === "suspended").length,
    cancelled: contracts.filter((c) => c.status === "cancelled").length,
  };
}
