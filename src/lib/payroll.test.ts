import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import {
  fetchPayrollByMonth,
  formatInactiveSince,
  inactiveSinceFormError,
  payrollOf,
  sumPayroll,
  teacherInPayroll,
  teacherStatusLabel,
} from "./payroll";

// Regra: ativo entra sempre; inativo entra no mês M só se inactive_since > dia 1 de M; inativo sem data não entra.
describe("teacherInPayroll (regra mensal da folha)", () => {
  it.each([
    ["active", null, "2026-12", true],
    ["active", "2020-01-01", "2026-12", true],
    ["inactive", "2026-12-15", "2026-12", true], // inativado no meio do mês: entra nesse mês
    ["inactive", "2026-12-15", "2027-01", false],
    ["inactive", "2026-12-01", "2026-12", false], // inativado exatamente no dia 1: NÃO entra
    ["inactive", "2026-11-30", "2026-12", false],
    ["inactive", "2026-12-02", "2026-12", true],
    ["inactive", "2027-01-31", "2027-01", true],
    ["inactive", "2027-01-31", "2027-02", false],
    ["inactive", null, "2026-12", false], // sem data: nenhum mês
    ["inactive", null, "2019-01", false],
    ["inactive", "2028-02-29", "2028-02", true], // bissexto
    ["inactive", "2028-02-29", "2028-03", false],
    ["inactive", "2027-02-28", "2027-03", false],
    ["inactive", "2026-12-31", "2027-01", false], // virada de ano
    ["inactive", "2026-12-31", "2026-12", true],
    [null, null, "2026-12", false],
  ])("status %s, inativo desde %s, mês %s: %s", (status, since, month, esperado) => {
    expect(teacherInPayroll(status as string | null, since as string | null, month)).toBe(esperado);
  });

  it("aceita o mês como data completa (dia qualquer do mês)", () => {
    expect(teacherInPayroll("inactive", "2026-12-15", "2026-12-20")).toBe(true);
    expect(teacherInPayroll("inactive", "2026-12-15", "2026-12-01")).toBe(true);
  });
});

describe("sumPayroll e payrollOf", () => {
  const teachers = [
    { salary: 1000, status: "active", inactive_since: null },
    { salary: 2000, status: "inactive", inactive_since: "2026-12-15" },
    { salary: 4000, status: "inactive", inactive_since: "2026-12-01" },
    { salary: 8000, status: "inactive", inactive_since: null },
  ];
  it("soma só quem entra no mês", () => {
    expect(sumPayroll(teachers, "2026-11")).toBe(1000 + 2000 + 4000);
    expect(sumPayroll(teachers, "2026-12")).toBe(1000 + 2000);
    expect(sumPayroll(teachers, "2027-01")).toBe(1000);
  });
  it("mês que o servidor não devolveu é falha, nunca zero", () => {
    expect(payrollOf({ "2026-12": 10 }, "2026-12")).toBe(10);
    expect(() => payrollOf({ "2026-12": 10 }, "2027-01")).toThrow(/2027-01/);
  });
});

describe("fetchPayrollByMonth", () => {
  it("chama a RPC com o primeiro dia do mês inicial e do final e indexa por 'yyyy-MM'", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: [{ month: "2026-11-01", payroll: "7000.50" }, { month: "2026-12-01", payroll: 3000 }],
      error: null,
    });
    const r = await fetchPayrollByMonth({ rpc }, "escola-1", "2026-11", "2026-12");
    expect(rpc).toHaveBeenCalledWith("get_payroll_by_month", { p_school_id: "escola-1", p_from: "2026-11-01", p_to: "2026-12-01" });
    expect(r).toEqual({ "2026-11": 7000.5, "2026-12": 3000 });
  });
  it("propaga o erro da RPC", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: new Error("negado") });
    await expect(fetchPayrollByMonth({ rpc }, "e", "2026-12", "2026-12")).rejects.toThrow("negado");
  });
});

describe("formatadores", () => {
  it("'Inativo desde dd/mm/aaaa' e 'Inativo (sem data)'", () => {
    expect(teacherStatusLabel("inactive", "2026-12-15")).toBe("Inativo desde 15/12/2026");
    expect(teacherStatusLabel("inactive", null)).toBe("Inativo (sem data)");
    expect(teacherStatusLabel("inactive", undefined)).toBe("Inativo (sem data)");
    expect(teacherStatusLabel("active", null)).toBe("Ativo");
    expect(teacherStatusLabel("active", "2026-12-15")).toBe("Ativo");
  });
  it("formatInactiveSince", () => {
    expect(formatInactiveSince("2027-01-05")).toBe("05/01/2027");
    expect(formatInactiveSince(null)).toBe("");
  });
});

describe("inactiveSinceFormError (campo do formulário)", () => {
  const hoje = "2026-12-06";
  it("vazio é permitido (o banco preenche hoje)", () => {
    expect(inactiveSinceFormError("", hoje)).toBeNull();
    expect(inactiveSinceFormError(undefined, hoje)).toBeNull();
    expect(inactiveSinceFormError(null, hoje)).toBeNull();
  });
  it("data passada e hoje são aceitas", () => {
    expect(inactiveSinceFormError("2026-01-10", hoje)).toBeNull();
    expect(inactiveSinceFormError(hoje, hoje)).toBeNull();
  });
  it("data futura é bloqueada", () => {
    expect(inactiveSinceFormError("2026-12-07", hoje)).toMatch(/futuro/);
  });
  it("data inexistente é bloqueada", () => {
    expect(inactiveSinceFormError("2026-02-30", hoje)).toMatch(/inválida/);
    expect(inactiveSinceFormError("abc", hoje)).toMatch(/inválida/);
  });
});

// PARIDADE: a regra do cliente tem de dar o mesmo resultado que a função SQL. Os casos e os totais esperados são lidos do
// arquivo da matriz SQL (supabase/tests/payroll_inactive_since_matrix.sql), que roda a função de verdade no banco.
describe("paridade com a função SQL teacher_in_payroll / get_payroll_by_month", () => {
  const sql = readFileSync("supabase/tests/payroll_inactive_since_matrix.sql", "utf8");

  it("os casos 0x da matriz (regra pura) dão o mesmo resultado no cliente", () => {
    const re = /public\.teacher_in_payroll\('(\w+)', (null|date '([\d-]+)'), date '([\d-]+)'\)::text, '(true|false)'/g;
    const cases = [...sql.matchAll(re)];
    expect(cases.length).toBeGreaterThanOrEqual(11);
    for (const [, status, , since, month, esperado] of cases) {
      expect(teacherInPayroll(status, since ?? null, month), `${status} ${since} ${month}`).toBe(esperado === "true");
    }
  });

  it("os totais mensais 4a-4g da matriz (RPC) batem com sumPayroll sobre os mesmos professores", () => {
    const teachers = [...sql.matchAll(/pg_temp\.prof\(s2, '[^']+', (\d+), '(\w+)'(?:, date '([\d-]+)')?\);/g)].map((m) => ({
      salary: Number(m[1]),
      status: m[2],
      inactive_since: m[3] ?? null,
    }));
    expect(teachers).toHaveLength(7);
    const checks = [...sql.matchAll(/pg_temp\.rec\('4[a-g][^']*',\s*pg_temp\.folha\(u_master, s2, date '([\d-]+)', date '([\d-]+)'\),\s*'([^']+)'\)/g)];
    expect(checks.length).toBe(6);
    for (const [, from, to, esperado] of checks) {
      const meses: string[] = [];
      for (let k = from.slice(0, 7); k <= to.slice(0, 7); k = nextMonth(k)) meses.push(k);
      const got = meses.map((k) => `${k}=${sumPayroll(teachers, k)}`).join(" ");
      expect(got).toBe(esperado);
    }
  });
});

function nextMonth(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
}
