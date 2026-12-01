// Testes do gerador de seed: determinismo, regras do app, paridade com src/lib, trava de escola e SQL.
// O perfil abaixo é SINTÉTICO (escola fictícia), só para os testes; perfis reais ficam fora do Git.
import { describe, it, expect, vi } from "vitest";
import { createHash } from "node:crypto";
import {
  rng, seedUuid, dueDates, contractFinal, round2, classStatus, delinquencyRate, rollingWindow, validateDataset,
  OCCUPANCY_CUTS, DEFAULT_RATE_CUTS, addMonthsToDate,
} from "./core.mjs";
import { buildRebuild } from "./rebuild.mjs";
import { buildUpdate } from "./update.mjs";
import { assertAllowedSchool, ALLOWED_SCHOOLS, SchoolNotAllowedError } from "./schools.mjs";
import { renderRun, rebuildBody, header } from "./sql.mjs";
import { main } from "./seed.mjs";
import { renderRestore, GENERATED } from "./restore.mjs";
import { backup } from "./backup.mjs";
import { extractDryRunReport, extractPgError } from "./db.mjs";
import * as classHealth from "../../src/lib/classHealth.ts";
import { buildTuitionRows } from "../../src/lib/tuitionRows.ts";
import { computeDelinquency } from "../../src/lib/delinquency.ts";

const ESTRELA = "8cbad5f3-bd6b-4102-8bed-7cb623e9da1c";
const TESTE = "aaaf9993-908f-43f2-9d3d-dc12357d7468";
// O id da escola real não vai para o repositório público: localmente, SEED_REAL_SCHOOL_ID=<id> testa o caso explícito.
// Sem a variável, um id qualquer fora da lista faz o mesmo papel (a trava é uma lista de permissão de duas entradas).
const PENSAR = process.env.SEED_REAL_SCHOOL_ID || "5f0c2c8e-1b7a-4d3e-9a51-0c7d2e6b4a19";
const TODAY = "2026-12-01";

const cls = (key, capacity, active, expectedStatus, extra = {}) => ({
  key, name: `Turma ${key}`, level: "fundamental", capacity, active, fee: 1000, expectedStatus, birthYears: [2015, 2016], ...extra,
});
export const PROFILE = {
  mode: "rebuild", schoolId: ESTRELA, seed: 42,
  year: { start: "2026-01-01", end: "2026-12-31" }, nextYear: { start: "2027-01-01", end: "2027-12-31" },
  dueDays: [10, 10, 5, 15], salary: { min: 3000, max: 6000 },
  classes: [
    cls("A", 10, 10, "excellent", { scholarships: 1 }),
    cls("B", 10, 9, "good", { scenario: { rotatingPerMonth: 1 } }),
    cls("C", 10, 5, "warning"),
    cls("D", 10, 9, "critical", { scenario: { chronic: 3 } }),
    cls("E", null, 6, "excellent", { feeIntegral: 1600, integralShare: 0.5 }),
    cls("F", 10, 7, "good", { withoutContract: 1, suspended: 1 }),
  ],
  teachers: [{ classes: ["A"] }, { classes: ["B", "C"] }, { classes: ["D"] }, { classes: [] }, { classes: [], status: "inactive" }],
  discounts: { count: 4, values: [5, 10] },
  latePayment: { share: 0.1, minDays: 3, maxDays: 20 },
  inactive: { endDate: "2026-06-30", byClass: { A: 1 } },
  suspendedFrom: "2026-09-01",
  renegotiations: { classes: ["A"], months: ["2026-06", "2026-07"], createdAt: "2026-08-20", installments: 4, firstDue: "2026-09-10" },
  earlyPayments: { beforeToday: 3, onToday: 2, from: "2026-11-25" },
  renewals: { renewed: 3, willRenew: 2, willNotRenew: 2, contacted: 2, reasons: ["price", "moved_city"] },
  services: [{ name: "Transporte", type: "mensal", price: 300, subscribers: 6, dueDay: 10, start: "2026-01-01", includeOverdueTargets: true }],
  serviceOverdue: { classKey: "D", count: 2 },
  expenses: {
    newCategories: [{ name: "Projetos por turma", allocation: "per_class" }],
    recurring: [{ category: "Luz", description: "Energia", amount: 900, dueDay: 5 }, { category: "Projetos por turma", description: "Projetos", amount: 400, dueDay: 12 }],
    oneOff: [{ category: "Manutenção", description: "Reparo", amount: 700, date: "2026-07-14" }],
    overdueInLastMonth: ["Energia"],
  },
};

const hash = (o) => createHash("sha256").update(JSON.stringify(o)).digest("hex");

describe("determinismo", () => {
  it("mesmo perfil e mesma data geram exatamente o mesmo conjunto (ids inclusive)", () => {
    expect(hash(buildRebuild(PROFILE, { today: TODAY }))).toBe(hash(buildRebuild(PROFILE, { today: TODAY })));
  });
  it("outra semente muda o conjunto; os ids são UUID", () => {
    const a = buildRebuild(PROFILE, { today: TODAY }).dataset;
    const b = buildRebuild({ ...PROFILE, seed: 43 }, { today: TODAY }).dataset;
    expect(hash(a)).not.toBe(hash(b));
    expect(a.students[0].id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(seedUuid("x", "y")).toBe(seedUuid("x", "y"));
  });
  it("PRNG reprodutível", () => {
    const r1 = rng(7), r2 = rng(7);
    expect([r1.next(), r1.next(), r1.int(1, 9)]).toEqual([r2.next(), r2.next(), r2.int(1, 9)]);
  });
});

describe("regras do app no conjunto gerado", () => {
  const { dataset: ds, expected } = buildRebuild(PROFILE, { today: TODAY });

  it("validateDataset não acusa nada", () => {
    expect(validateDataset(ds, TODAY)).toEqual([]);
  });
  it("final_amount = round(mensal × (1 − desconto/100), 2) em todos os contratos", () => {
    for (const c of ds.contracts) expect(c.final_amount).toBe(round2(c.monthly_amount * (1 - c.discount / 100)));
    expect(contractFinal(299.99, 0)).toBe(299.99);
    expect(contractFinal(333.33, 10)).toBe(300);
  });
  it("bolsista: contrato com desconto 100 e mensalidades de valor 0 marcadas para o gatilho", () => {
    const bolsa = ds.contracts.filter((c) => c.final_amount === 0);
    expect(bolsa.length).toBe(1);
    const rows = ds.tuitions.filter((t) => t.contract_id === bolsa[0].id);
    expect(rows.every((t) => t.amount === 0 && t.status === "scholarship")).toBe(true);
    const sql = rebuildBody(ds, { schoolId: ESTRELA, today: TODAY });
    expect(sql).not.toContain('"scholarship"'); // vai ao banco como pending/overdue; o gatilho converte em paga/bolsa
  });
  it("nenhum contrato ativo sobreposto e nenhuma pendente vencida", () => {
    expect(validateDataset(ds, TODAY).filter((e) => /sobrepost|pendente vencida/.test(e))).toEqual([]);
    expect(ds.tuitions.some((t) => t.status === "pending" && t.due_date < TODAY)).toBe(false);
  });
  it("validateDataset acusa as quebras de regra", () => {
    const broken = structuredClone(ds);
    broken.contracts[0].final_amount += 1;
    broken.tuitions.find((t) => t.status === "pending").due_date = "2026-01-01";
    const c = broken.contracts.find((x) => x.status === "active" && !x.renewed_from_id);
    broken.contracts.push({ ...c, id: "dup" });
    const errs = validateDataset(broken, TODAY).join("\n");
    expect(errs).toMatch(/final_amount do contrato/);
    expect(errs).toMatch(/pendente vencida/);
    expect(errs).toMatch(/sobrepostos/);
  });
  it("status por turma bate com o plano do perfil nos dois meses (janela estacionária)", () => {
    for (const c of expected.perClass) for (const m of expected.months) expect([c.key, m, c.months[m].status]).toEqual([c.key, m, c.expectedStatus]);
  });
  it("turma sem capacidade não tem ocupação; turma com aluno sem contrato e suspenso tem 2 sem contrato ativo", () => {
    expect(expected.perClass.find((c) => c.key === "E").occupancy).toBeNull();
    expect(expected.perClass.find((c) => c.key === "F").withoutContract).toBe(2);
  });
  it("parcelas de renegociação seguem o RPC (final_amount preenchido, categoria tuition) e as originais ficam canceladas", () => {
    const inst = ds.tuitions.filter((t) => t.category === "tuition");
    expect(inst).toHaveLength(4);
    expect(inst.every((t) => t.final_amount === t.amount && t.renegotiation_id)).toBe(true);
    expect(ds.tuitions.filter((t) => t.renegotiation_id && t.category === "mensalidade").every((t) => t.status === "cancelled")).toBe(true);
  });
  it("antecipadas: pagas no dia ou antes de hoje, nunca depois", () => {
    const early = ds.tuitions.filter((t) => t.status === "paid" && t.due_date >= TODAY);
    expect(early.length).toBe(5);
    expect(early.every((t) => t.paid_date <= TODAY)).toBe(true);
  });
});

describe("paridade com src/lib", () => {
  it("cortes iguais aos de classHealth.ts", () => {
    expect(OCCUPANCY_CUTS).toEqual({ ...classHealth.OCCUPANCY_CUTS });
    expect(DEFAULT_RATE_CUTS).toEqual({ ...classHealth.DEFAULT_RATE_CUTS });
  });
  it("classStatus = classHealthStatus numa grade de valores", () => {
    for (const occ of [null, 0, 39.9, 40, 59.9, 60, 79.9, 80, 120])
      for (const r of [null, 0, 4.9, 5, 14.9, 15, 29.9, 30, 80]) expect(classStatus(occ, r)).toBe(classHealth.classHealthStatus(occ, r));
  });
  it("vencimentos = buildTuitionRows (dia 31, fevereiro, início no meio do mês)", () => {
    for (const [s, e, d] of [["2026-01-01", "2026-12-31", 31], ["2026-02-20", "2027-01-31", 5], ["2028-01-15", "2028-06-30", 29]])
      expect(dueDates(s, e, d)).toEqual(buildTuitionRows({ startDate: s, endDate: e, dueDay: d, finalAmount: 1 }, new Date(2020, 0, 1)).map((r) => r.due_date));
    expect(addMonthsToDate("2026-01-31", 1)).toBe("2026-02-28");
  });
  it("delinquencyRate = computeDelinquency", () => {
    const rows = buildRebuild(PROFILE, { today: TODAY }).dataset.tuitions.map((t) =>
      t.status === "scholarship" ? { ...t, status: "paid", payment_method: "bolsa", final_amount: 0 } : t);
    const w = rollingWindow("2026-11");
    expect(round2(delinquencyRate(rows, w, TODAY))).toBe(round2(computeDelinquency(rows, w, TODAY).rate));
  });
});

describe("TRAVA de escola", () => {
  it("só aceita as duas escolas de teste", () => {
    expect(Object.keys(ALLOWED_SCHOOLS).sort()).toEqual([TESTE, ESTRELA].sort());
    expect(assertAllowedSchool(ESTRELA)).toBe("Colégio Estrela");
    expect(assertAllowedSchool(TESTE.toUpperCase())).toBe("Colegio Teste");
  });
  it.each([PENSAR, "00000000-0000-0000-0000-000000000000", "", undefined, "' or 1=1 --", `${ESTRELA} `.repeat(2)])("recusa %s", (id) => {
    expect(() => assertAllowedSchool(id)).toThrow(SchoolNotAllowedError);
  });
  it("a escola real aborta antes de ler o perfil e antes de qualquer execução", () => {
    const exec = vi.fn();
    const readFile = vi.fn();
    expect(() => main(["--school", PENSAR, "--profile", "x.json"], { exec, readFile })).toThrow(SchoolNotAllowedError);
    expect(readFile).not.toHaveBeenCalled();
    expect(exec).not.toHaveBeenCalled();
  });
  it("backup e restauração também recusam a escola real sem executar nada", () => {
    const exec = vi.fn();
    expect(() => backup(PENSAR, { exec, outDir: "/nao/usar" })).toThrow(SchoolNotAllowedError);
    expect(exec).not.toHaveBeenCalled();
    expect(() => renderRestore({ schoolId: PENSAR, tables: {} }, { apply: false, today: TODAY })).toThrow(SchoolNotAllowedError);
  });
  it("perfil de outra escola é recusado", () => {
    const exec = vi.fn();
    expect(() => main(["--school", TESTE, "--profile", "p.json"], { exec, readFile: () => JSON.stringify(PROFILE) })).toThrow(/outra escola/);
    expect(exec).not.toHaveBeenCalled();
  });
  it("o SQL confere id e nome da escola no início da transação e recusa aplicar com e-mail ligado", () => {
    const dry = header({ schoolId: ESTRELA, schoolName: "Colégio Estrela", apply: false, today: TODAY });
    const app = header({ schoolId: ESTRELA, schoolName: "Colégio Estrela", apply: true, today: TODAY });
    expect(dry).toMatch(/where id = '8cbad5f3-[^']+'/);
    expect(dry).toContain("n <> 'Colégio Estrela'");
    expect(app).toContain("SEED_GUARD e-mail ligado");
    expect(dry).not.toContain("SEED_GUARD e-mail ligado");
    expect(dry.indexOf("SEED_GUARD")).toBeLessThan(dry.indexOf("set_config('app.audit_source'"));
  });
  it("--today no futuro é recusado", () => {
    const exec = vi.fn();
    expect(() => main(["--school", ESTRELA, "--profile", "p.json", "--today", "2099-01-01"], { exec, readFile: () => JSON.stringify(PROFILE), now: new Date("2026-12-01T15:00:00Z") })).toThrow(/futuro/);
    expect(exec).not.toHaveBeenCalled();
  });
});

describe("SQL da execução", () => {
  const { dataset: ds, expected } = buildRebuild(PROFILE, { today: TODAY });
  const ctx = { schoolId: ESTRELA, schoolName: "Colégio Estrela", today: TODAY, expected };
  it("dry-run termina em RAISE com o relatório; apply termina em SELECT", () => {
    const dry = renderRun({ ...ctx, apply: false }, rebuildBody(ds, ctx));
    const app = renderRun({ ...ctx, apply: true }, rebuildBody(ds, ctx));
    expect(dry.trim().endsWith("end $$;")).toBe(true);
    expect(dry).toContain("SEED_DRYRUN_REPORT");
    expect(app.trim()).toMatch(/select jsonb_object_agg\(k, v\) as seed_report from seed_report;$/);
    expect(app).not.toContain("SEED_DRYRUN_REPORT");
  });
  it("não grava final_amount do contrato (coluna gerada) e marca a auditoria como import", () => {
    const sql = rebuildBody(ds, ctx);
    expect(sql).not.toMatch(/insert into public\.contracts \([^)]*final_amount/);
    expect(renderRun({ ...ctx, apply: false }, sql)).toContain("set_config('app.audit_source', 'import', true)");
  });
  it("todas as verificações pós-carga estão no SQL", () => {
    const sql = renderRun({ ...ctx, apply: false }, rebuildBody(ds, ctx));
    for (const s of ["contract_overlaps", "payment_method = 'bolsa'", "status = 'pending' and due_date < least", "divergências", "checksums_outras_escolas", "final_amount <> round(monthly_amount"])
      expect(sql).toContain(s);
  });
  it("a restauração não grava colunas geradas", () => {
    const bk = { schoolId: ESTRELA, tables: { contracts: [{ id: "1", school_id: ESTRELA, monthly_amount: 1, discount: 0, final_amount: 1 }] } };
    const sql = renderRestore(bk, { apply: false, today: TODAY });
    expect(GENERATED.contracts).toEqual(["final_amount"]);
    expect(sql).toMatch(/insert into public\.contracts \(id, school_id, monthly_amount, discount\)/);
    expect(sql).toContain("SEED_DRYRUN_REPORT");
  });
  it("lê o relatório do erro do dry-run", () => {
    const out = `{"_tag":"Error","error":{"code":"X","message":"unexpected status 400: {\\"message\\":\\"Failed to run sql query: ERROR:  P0001: SEED_DRYRUN_REPORT {\\\\\\"a\\\\\\": 1}\\\\nCONTEXT:  PL/pgSQL\\\\n\\"}"}}`;
    expect(extractDryRunReport(extractPgError(out))).toEqual({ a: 1 });
  });
});

describe("modo update (escola mantida, só pagamentos)", () => {
  const classes = [{ id: "c1", name: "Turma 1", max_capacity: 10 }, { id: "c2", name: "Turma 2", max_capacity: 10 }];
  const students = Array.from({ length: 16 }, (_, i) => ({ id: `s${String(i).padStart(2, "0")}`, status: "active" }));
  const enrollments = students.map((s, i) => ({ student_id: s.id, class_id: i < 8 ? "c1" : "c2" }));
  const contracts = students.map((s, i) => ({ id: `k${i}`, student_id: s.id, class_id: i < 8 ? "c1" : "c2", status: "active", start_date: "2026-02-01", end_date: "2026-12-31" }));
  const tuitions = contracts.flatMap((k) => dueDates("2026-02-01", "2026-12-31", 10).map((d) => ({
    id: `${k.id}-${d}`, student_id: k.student_id, contract_id: k.id, amount: 500, final_amount: null, discount_applied: 0, due_date: d, paid_date: null,
    status: d < TODAY ? "overdue" : "pending", payment_method: null,
  })));
  const current = { classes, students, enrollments, contracts, tuitions, expenses: [{ id: "e1", due_date: "2026-10-05", status: "pending" }, { id: "e2", due_date: "2026-10-05", status: "overdue" }], service_charges: [] };
  const profile = { mode: "update", schoolId: TESTE, seed: 1, resolveFrom: "2026-03-01", latePayment: { share: 0, minDays: 3, maxDays: 9 },
    classes: { c1: { key: "T1", chronicShare: 0, expectedStatus: "excellent" }, c2: { key: "T2", chronicShare: 0.5, expectedStatus: "critical" } }, keepOpen: { expenses: ["e2"] } };
  it("resolve as abertas conforme o cenário, mantém as escolhidas e é determinístico", () => {
    const a = buildUpdate(profile, current, { today: TODAY });
    const b = buildUpdate(profile, current, { today: TODAY });
    expect(hash(a)).toBe(hash(b));
    const st = Object.fromEntries(a.expected.perClass.map((c) => [c.key, c.months["2026-11"].status]));
    expect(st).toEqual({ T1: "excellent", T2: "critical" });
    expect(a.updates.tuitions.every((u) => u.status === "paid" && u.paid_date <= TODAY && u.final_amount === 500)).toBe(true);
    expect(a.updates.expenses.map((e) => e.id)).toEqual(["e1"]);
    // nada antes de resolveFrom nem no futuro é tocado
    expect(a.updates.tuitions.every((u) => u.id.slice(-10) >= "2026-03-01" && u.id.slice(-10) < TODAY)).toBe(true);
  });
  it("aceita devedores por mês da janela (lista, do mais antigo ao mais recente)", () => {
    const p = { ...profile, classes: { ...profile.classes, c1: { key: "T1", rotatingPerMonth: [1, 0, 3], expectedStatus: null } } };
    const u = buildUpdate(p, current, { today: TODAY });
    const paidIds = new Set(u.updates.tuitions.map((t) => t.id));
    const openIn = (m) => tuitions.filter((t) => t.contract_id < "k8" && t.contract_id.length === 2 && t.due_date.startsWith(m) && !paidIds.has(t.id)).length;
    expect(u.meta.windowMonths).toEqual(["2026-09", "2026-10", "2026-11"]);
    expect([openIn("2026-09"), openIn("2026-10"), openIn("2026-11")]).toEqual([1, 0, 3]);
  });
  it("mudar o cenário de uma turma não altera os pagamentos das outras", () => {
    const late = { ...profile, latePayment: { share: 0.5, minDays: 3, maxDays: 9 } };
    const other = { ...late, classes: { ...late.classes, c1: { key: "T1", rotatingPerMonth: [2, 2, 2], expectedStatus: null } } };
    const onlyC2 = (r) => r.updates.tuitions.filter((t) => Number(t.id.slice(1, t.id.indexOf("-"))) >= 8);
    expect(hash(onlyC2(buildUpdate(other, current, { today: TODAY })))).toBe(hash(onlyC2(buildUpdate(late, current, { today: TODAY }))));
  });
});
