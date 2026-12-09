// @vitest-environment jsdom
// Tom de cada selo de status por tela. Escola e pessoas fictícias.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const mocks = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, unknown>[]> }));

vi.mock("@/contexts/SchoolContext", () => ({ useSchool: () => ({ schoolId: "s", school: { id: "s", require_2fa: false } }) }));
vi.mock("@/contexts/MasterAdminContext", () => ({ useMasterAdmin: () => ({ isMasterAdmin: false, enterSchool: vi.fn() }) }));
vi.mock("@/contexts/MfaGateContext", () => ({ useMfaGate: () => ({ refresh: vi.fn() }) }));
vi.mock("@/hooks/use-role", () => ({ useRole: () => ({ isAdmin: true }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/components/expenses/ExpenseCategoriesSection", () => ({ ExpenseCategoriesSection: () => null }));
vi.mock("@/components/students/AddServiceChargeDialog", () => ({ AddServiceChargeDialog: () => null }));
vi.mock("@/components/services/AddServiceChargeDialog", () => ({ AddServiceChargeDialog: () => null }));
vi.mock("@/components/master/SchoolEmailSwitch", () => ({ SchoolEmailSwitch: () => null }));
vi.mock("@/integrations/supabase/client", async () => {
  const { createFakePostgrest } = await vi.importActual<typeof import("@/lib/fakePostgrest")>("@/lib/fakePostgrest");
  // .limit() não existe no dublê: ignora.
  const wrap = (b: object): object =>
    new Proxy(b, {
      get(t, p) {
        if (p === "limit") return () => wrap(t);
        const v = (t as Record<string | symbol, unknown>)[p];
        if (typeof v !== "function") return v;
        if (p === "then") return v.bind(t);
        return (...a: unknown[]) => wrap((v as (...x: unknown[]) => object)(...a));
      },
    });
  return {
    supabase: {
      from: (t: string) => wrap(createFakePostgrest(mocks.tables).client.from(t)),
      rpc: async () => ({ data: [], error: null }),
      auth: { mfa: { listFactors: async () => ({ data: { totp: [{ id: "f" }] }, error: null }) } },
    },
  };
});

import { ContractTable } from "@/components/contracts/ContractTable";
import { DebugReportsSection } from "@/components/master/DebugReportsSection";
import { RenewalTable } from "@/components/renewal/RenewalTable";
import { TwoFactorCard } from "@/components/security/TwoFactorCard";
import { StudentServicesSection } from "@/components/students/StudentServicesSection";
import { StudentTable } from "@/components/students/StudentTable";
import { TeacherTable } from "@/components/teachers/TeacherTable";
import { buildTeacherRows } from "@/lib/teacherList";
import Contracts from "@/pages/Contracts";
import Expenses from "@/pages/Expenses";
import MasterAdmin from "@/pages/MasterAdmin";
import Reports from "@/pages/Reports";
import Services from "@/pages/Services";

const S = "s";
const noop = () => {};
const router = (ui: JSX.Element) => render(<MemoryRouter>{ui}</MemoryRouter>);
/** Tom do selo que mostra o texto; null quando o selo é local (sem StatusBadge). */
const toneOf = (el: Element) => el.closest("[data-tone]")?.getAttribute("data-tone") ?? null;
const inRow = (name: string, label: string) => toneOf(within(screen.getByText(name).closest("tr") as HTMLElement).getByText(label));
/** Tom da pílula de contagem no título do cartão. */
const countTone = (title: string) => screen.getByText(title, { selector: "h3" }).querySelector("[data-tone]")?.getAttribute("data-tone") ?? null;

// 10/05/2026: "d1" venceu, "d2" ainda vai vencer.
const entries = [
  ["Item pendente", "pending", "2026-05-20"],
  ["Item vencido", "pending", "2026-05-01"],
  ["Item pago", "paid", "2026-05-02"],
  ["Item cancelado", "cancelled", "2026-05-02"],
] as const;

const contract = (id: string, name: string, o: Record<string, unknown> = {}) => ({
  id, school_id: S, student_id: id, class_id: null, status: "active", start_date: "2026-02-01", end_date: "2026-12-31",
  monthly_amount: 500, discount: 0, final_amount: 500, renewed_from_id: null, created_at: "2026-01-01", updated_at: "2026-01-01",
  students: { name, full_name: name }, classes: null, ...o,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-05-10T15:00:00Z"));
  mocks.tables = {};
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Despesas e Serviços", () => {
  it("lista de despesas: a pagar, atrasada e paga; cancelada fica fora da lista (PR 6)", async () => {
    mocks.tables = {
      expenses: entries.map(([description, status, due_date], i) => ({
        id: `e${i}`, school_id: S, description, status, due_date, amount: 10, category_id: null, class_id: null, paid_date: status === "paid" ? due_date : null,
        payment_method: null, notes: null, recurring_expense_id: null, expense_categories: null, classes: null,
      })),
      recurring_expenses: [],
    };
    router(<Expenses />);
    await screen.findByText("Item pendente");
    expect(inRow("Item pendente", "A pagar")).toBe("atencao");
    expect(inRow("Item vencido", "Atrasada")).toBe("perigo");
    expect(inRow("Item pago", "Paga")).toBe("sucesso");
    expect(screen.queryByText("Item cancelado")).toBeNull();
  });

  it("página de despesas: recorrente pausada na aba Recorrentes", async () => {
    mocks.tables = {
      expenses: [],
      recurring_expenses: [{ id: "r", school_id: S, description: "Internet", amount: 1, due_day: 1, start_date: "2026-01-01", end_date: null, active: false, expense_categories: null, classes: null }],
    };
    render(<MemoryRouter initialEntries={["/despesas?aba=recorrentes"]}><Expenses /></MemoryRouter>);
    const row = (await screen.findByText("Internet")).parentElement as HTMLElement;
    expect(toneOf(within(row).getByText("Pausada"))).toBe("neutro");
  });

  it("lista de serviços cobrados: a vencer, atrasada, paga e cancelada (neutro, em Todas desde a PR 7b)", async () => {
    mocks.tables = {
      service_charges: entries.map(([studentName, status, due_date], i) => ({
        id: `c${i}`, school_id: S, status, due_date, amount: 10, description: null, paid_date: status === "paid" ? due_date : null, payment_method: null,
        student_id: `s${i}`, service_id: "p", students: { full_name: studentName }, school_services: { name: "Passeio" },
      })),
      school_services: [{ id: "p", school_id: S, name: "Passeio" }],
    };
    router(<Services />);
    await screen.findByText("Item pendente");
    expect(inRow("Item pendente", "A vencer")).toBe("informativo");
    expect(inRow("Item vencido", "Atrasada")).toBe("perigo");
    expect(inRow("Item pago", "Paga")).toBe("sucesso");
    expect(inRow("Item cancelado", "Cancelada")).toBe("neutro");
  });

  it("serviços avulsos no cadastro do aluno (mesma classificação de Serviços desde a PR 7b)", async () => {
    // 10/05/2026: pendente com vencimento futuro é "A vencer"; vencida (gravada ou não) é "Atrasada".
    mocks.tables = {
      service_charges: [["pending", "2026-05-20"], ["paid", "2026-05-02"], ["overdue", "2026-05-03"]].map(([status, due_date], i) => ({
        id: `c${i}`, school_id: S, student_id: "a", status, amount: 1, due_date, school_services: { name: "Passeio" },
      })),
    };
    router(<StudentServicesSection studentId="a" schoolId={S} />);
    expect(toneOf(await screen.findByText("A vencer"))).toBe("informativo");
    expect(toneOf(screen.getByText("Paga"))).toBe("sucesso");
    expect(toneOf(screen.getByText("Atrasada"))).toBe("perigo");
  });
});

describe("Relatórios", () => {
  it("lista e contagens dos cartões", async () => {
    mocks.tables = {
      students: entries.map(([name], i) => ({ id: `a${i}`, school_id: S, full_name: name })),
      tuitions: entries.map(([name, status, due_date], i) => ({ id: `t${i}`, school_id: S, student_id: `a${i}`, contract_id: null, status, due_date, amount: 10, final_amount: null, paid_date: null, payment_method: null, description: "m", renegotiation_id: null, students: { full_name: name }, contracts: null })),
    };
    // A lista de mensalidades é a aba Mensalidades (o mês do filtro é o corrente, maio de 2026).
    render(<MemoryRouter initialEntries={["/relatorios?aba=mensalidades"]}><Reports /></MemoryRouter>);
    await screen.findByText("Item pendente");
    expect(inRow("Item pendente", "Pendente")).toBe("atencao");
    expect(inRow("Item vencido", "Atrasado")).toBe("perigo");
    expect(inRow("Item pago", "Pago")).toBe("sucesso");
    expect(inRow("Item cancelado", "Cancelada")).toBe("neutro");
    expect(countTone("Pendentes")).toBe("atencao");
    expect(countTone("Pagos")).toBe("sucesso");
    expect(countTone("Atrasados")).toBe("perigo");
  });
});

describe("Contratos e Rematrícula", () => {
  it("status e bolsa na lista", () => {
    // Status derivado (PR 5): em vigor hoje = Vigente; o selo de bolsa fica na coluna Desconto.
    const data = [contract("a", "Ativa"), contract("b", "Bolsista", { discount: 100 }), contract("c", "Parada", { status: "suspended" }), contract("d", "Encerrada", { status: "cancelled" })];
    router(<ContractTable data={data as never} loading={false} onEdit={noop} onRefresh={noop} />);
    expect(inRow("Ativa", "Vigente")).toBe("sucesso");
    expect(inRow("Bolsista", "Bolsa 100%")).toBe("bolsa");
    expect(inRow("Parada", "Suspenso")).toBe("atencao");
    expect(inRow("Encerrada", "Cancelado")).toBe("neutro");
  });

  it("selos derivados: Agendado e Encerrado", async () => {
    // Os cartões do topo viraram KpiCard (sem pílula de contagem); os tons novos ficam na coluna Status.
    const data = [contract("e", "Futura", { start_date: "2027-01-01", end_date: "2027-12-31" }), contract("f", "Passada", { start_date: "2025-01-01", end_date: "2025-12-31" })];
    router(<ContractTable data={data as never} loading={false} onEdit={noop} onRefresh={noop} />);
    expect(inRow("Futura", "Agendado")).toBe("informativo");
    expect(inRow("Passada", "Encerrado")).toBe("neutro");
  });

  it("rematrícula: Renovado", () => {
    const rows = [{ contract: { ...contract("a", "Ana"), student_name: "Ana", class_name: null }, state: "renewed" as const, value: 100 }];
    router(<RenewalTable rows={rows as never} today="2026-12-07" selected={new Set()} onToggle={noop} onTogglePage={noop} onChangeState={noop}
      sort={null} onSortChange={noop} emptyMessage="" />);
    expect(inRow("Ana", "Renovado")).toBe("sucesso");
  });
});

describe("Alunos, professores, master e 2FA", () => {
  it("aluno ativo e inativo", () => {
    const rows = [["Ana", true], ["Bia", false]].map(([name, active], i) => ({ id: `${i}`, name, active, email: null, phone: null, classId: null, className: null,
      contract: null, reason: "sem", hasAnyContract: false, monthly: null, scholarship: false, overdue: null, finance: active ? "sem-contrato" : "inativo", hasHistory: true }));
    const done = async () => true;
    router(<StudentTable rows={rows as never} today="2026-12-08" canManage hasOpenContract={() => false} onEdit={noop} onViewContract={noop} onRenegotiate={noop}
      onInactivate={done} onReactivate={done} onDelete={done} sort={null} onSortChange={noop} emptyMessage="" />);
    expect(inRow("Ana", "Ativo")).toBe("sucesso");
    expect(inRow("Bia", "Inativo")).toBe("neutro");
  });

  it("professor ativo e inativo", () => {
    const teachers = [["Docente Um", "active"], ["Docente Dois", "inactive"]].map(([full_name, status], i) => ({ id: `${i}`, full_name, status, email: "d@exemplo.test", salary: 1, hire_date: "2020-01-01" }));
    const done = async () => true;
    router(<TeacherTable rows={buildTeacherRows({ teachers: teachers as never, links: [], today: "2026-12-08" })} onEdit={noop} onInactivate={done} onReactivate={done} onDelete={done}
      sort={null} onSortChange={noop} emptyMessage="" />);
    expect(inRow("Docente Um", "Ativo")).toBe("sucesso");
    expect(inRow("Docente Dois", "Inativo (sem data)")).toBe("neutro");
  });

  it("painel master: Ativa e Suspensa", async () => {
    mocks.tables = {
      schools: ["active", "suspended"].map((status, i) => ({ id: `${i}`, name: `Escola ${i}`, plan: "pro", status, created_at: "2026-01-01", owner_user_id: "u", segments: [] })),
    };
    router(<MasterAdmin />);
    expect(toneOf(await screen.findByText("Ativa"))).toBe("sucesso");
    expect(toneOf(screen.getByText("Suspensa"))).toBe("atencao");
  });

  it("relatos de erro: Aberto e Resolvido", async () => {
    mocks.tables = {
      debug_reports: ["open", "resolved"].map((status, i) => ({ id: `${i}`, school_id: "s", user_id: "u", status, created_at: "2026-05-01T12:00:00Z", description: "x" })),
    };
    router(<DebugReportsSection />);
    expect(toneOf(await screen.findByText("Aberto"))).toBe("atencao");
    expect(toneOf(screen.getByText("Resolvido"))).toBe("sucesso");
  });

  it("2FA ativa", async () => {
    router(<TwoFactorCard />);
    expect(toneOf(await screen.findByText("Ativa"))).toBe("sucesso");
  });
});
