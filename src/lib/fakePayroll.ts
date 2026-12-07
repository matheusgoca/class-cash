// Dublê de teste da RPC get_payroll_by_month: uma linha por mês entre p_from e p_to. `payroll` = valor único para todos os
// meses ou um mapa 'yyyy-MM' -> folha (mês fora do mapa = 0). Só para testes (como fakePostgrest.ts).
export function fakePayrollRpc(payroll: number | Record<string, number>) {
  return async (name: string, args: { p_from?: string; p_to?: string }) => {
    // RPC antiga (folha dos ativos de hoje, um número): na base da escola do Dashboard.
    if (name === "get_active_teachers_salary_sum") return { data: typeof payroll === "number" ? payroll : 0, error: null };
    if (name !== "get_payroll_by_month") return { data: null, error: { message: `rpc desconhecida: ${name}` } };
    const rows: { month: string; payroll: number }[] = [];
    let [y, m] = (args.p_from as string).slice(0, 7).split("-").map(Number);
    const end = (args.p_to as string).slice(0, 7);
    for (;;) {
      const key = `${y}-${String(m).padStart(2, "0")}`;
      if (key > end) break;
      rows.push({ month: `${key}-01`, payroll: typeof payroll === "number" ? payroll : payroll[key] ?? 0 });
      [y, m] = m === 12 ? [y + 1, 1] : [y, m + 1];
    }
    return { data: rows, error: null };
  };
}
