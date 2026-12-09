// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";

// Alunos no padrão (PR 9a) com escola fictícia. Relógio fixo: 08/12/2026 (São Paulo).
// A carga é a real, sobre o PostgREST falso; só as ações de gravação e o modal de renegociação são substituídos.
const mocks = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  fail: false,
  teacher: false,
  actions: [] as { fn: string; id: string }[],
  result: { ok: true } as { ok: true } | { ok: false; message: string },
  modal: [] as Record<string, unknown>[],
}));
vi.setConfig({ testTimeout: 15_000 });
vi.mock("@/contexts/SchoolContext", () => ({ useSchool: () => ({ schoolId: "school-1", school: { plan: "pro" } }) }));
vi.mock("@/hooks/use-role", () => ({ useRole: () => ({ isTeacher: mocks.teacher }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/components/tuitions/RenegotiationModal", () => ({
  RenegotiationModal: (props: Record<string, unknown>) => {
    mocks.modal.push(props);
    return <div role="dialog" aria-label="Renegociação">Renegociação de {String(props.studentName)}</div>;
  },
}));
vi.mock("@/lib/studentLinks", async () => {
  const real = await vi.importActual<typeof import("@/lib/studentLinks")>("@/lib/studentLinks");
  const fake = (fn: string) => async (_db: unknown, _school: string, id: string) => {
    mocks.actions.push({ fn, id });
    return mocks.result;
  };
  return { ...real, deleteStudentSafely: fake("delete"), inactivateStudent: fake("inactivate"), reactivateStudent: fake("reactivate") };
});
vi.mock("@/integrations/supabase/client", async () => {
  const { createFakePostgrest } = await vi.importActual<typeof import("@/lib/fakePostgrest")>("@/lib/fakePostgrest");
  return {
    supabase: {
      from: (t: string) => {
        const fake = createFakePostgrest(mocks.tables);
        if (mocks.fail && t === "students") fake.failOn("students", 0, { message: "rede" });
        return fake.client.from(t);
      },
    },
  };
});

import Students from "./Students";
import { INACTIVATE_WARNING, DELETE_BLOCKED } from "@/components/students/StudentTable";

const S = "school-1";
const st = (id: string, name: string, o: Record<string, unknown> = {}) => ({ id, school_id: S, full_name: name, email: null, phone: null, status: "active", ...o });
const ct = (id: string, student: string, o: Record<string, unknown> = {}) => ({
  id, school_id: S, student_id: student, status: "active", start_date: "2026-01-01", end_date: "2026-12-31", final_amount: 1000, monthly_amount: 1000, discount: 0, ...o,
});
const tu = (id: string, student: string, due: string, amount: number) => ({
  id, school_id: S, student_id: student, amount, final_amount: null, status: "pending", due_date: due, payment_method: null, renegotiation_id: null,
});

function Where() {
  const l = useLocation();
  return <output data-testid="url">{l.search}</output>;
}
const open = (url = "/alunos") =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Students />
      <Where />
    </MemoryRouter>,
  );
const url = () => new URLSearchParams(screen.getByTestId("url").textContent ?? "");
const norm = (t: string | null | undefined) => (t ?? "").replace(/\s/g, " ");
const cardText = (label: string) => norm(screen.getByText(label).closest("button, [data-kpi]")?.textContent ?? screen.getByText(label).parentElement?.parentElement?.textContent);
const names = () => screen.getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell")[0].textContent);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-08T15:00:00Z"));
  mocks.fail = false;
  mocks.teacher = false;
  mocks.actions = [];
  mocks.result = { ok: true };
  mocks.modal = [];
  mocks.tables = {
    students: [
      st("a", "Aluno Atrasado", { email: "a@exemplo.test" }),
      st("b", "Aluno Bolsista"),
      st("c", "Aluno Em Dia", { phone: "(11) 90000-0000" }),
      st("d", "Aluno Agendado"),
      st("e", "Aluno Inativo", { status: "inactive" }),
      st("f", "Aluno Novo"), // sem nenhum vínculo: pode ser excluído
    ],
    enrollments: [{ student_id: "a", classes: { id: "c1", name: "Turma 1" } }, { student_id: "c", classes: { id: "c1", name: "Turma 1" } }],
    contracts: [ct("ka", "a", { final_amount: 900 }), ct("kb", "b", { final_amount: 0 }), ct("kc", "c", { final_amount: 1100 }), ct("kd", "d", { start_date: "2027-01-01", end_date: "2027-12-31" }), ct("ke", "e")],
    tuitions: [tu("t1", "a", "2026-11-10", 900), tu("t2", "a", "2026-12-10", 900), tu("t3", "e", "2026-11-10", 1000)],
    classes: [{ id: "c1", school_id: S, name: "Turma 1" }],
    renegotiations: [], service_charges: [], student_services: [],
  };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Alunos no padrão: cartões e chips", () => {
  it("quatro cartões globais com as identidades", async () => {
    open();
    await screen.findByText("Aluno Atrasado");
    expect(cardText("Alunos ativos")).toMatch(/5.*em 1 turma · 1 inativo/);
    expect(cardText("Mensalidade média")).toMatch(/R\$ 1\.000,00.*sem bolsa/); // (900 + 1.100) / 2; bolsa e agendado fora
    expect(cardText("Com mensalidade em atraso")).toMatch(/1.*20% dos alunos · R\$ 900.*serviços não entram/); // inativo fora
    expect(cardText("Sem contrato vigente")).toMatch(/2.*precisam de contrato/); // agendado e sem nenhum contrato
  });

  it("padrão Ativos, em atraso no topo; inativo fora da lista", async () => {
    open();
    await screen.findByText("Aluno Atrasado");
    expect(names()).toEqual(["Aluno Atrasado", "Aluno Agendado", "Aluno Bolsista", "Aluno Em Dia", "Aluno Novo"]);
    expect(screen.getByText("há 28 dias")).toBeTruthy();
    expect(screen.queryByText("Aluno Inativo")).toBeNull();
  });

  it("chips com contagem; clicar no cartão aplica o chip na URL", async () => {
    const user = userEvent.setup();
    open();
    await screen.findByText("Aluno Atrasado");
    const chips = screen.getByRole("group", { name: "Situação do aluno" });
    expect(norm(chips.textContent)).toMatch(/Ativos \(5\).*Em atraso \(1\).*Bolsa 100% \(1\).*Sem contrato vigente \(2\).*Inativos \(1\)/);
    await user.click(screen.getByText("Com mensalidade em atraso"));
    expect(url().get("situacao")).toBe("em-atraso");
    expect(names()).toEqual(["Aluno Atrasado"]);
  });

  it("URL: filtros vêm da URL, mudar filtro volta à página 1 e Limpar só com filtro ativo", async () => {
    const user = userEvent.setup();
    open("/alunos?situacao=inativos&pagina=2");
    await screen.findByText("Aluno Inativo");
    expect(screen.getByText("—", { selector: "td *" })).toBeTruthy(); // situação do inativo
    await user.type(screen.getByLabelText("Buscar aluno"), "x");
    expect(url().get("pagina")).toBeNull();
    expect(url().get("search")).toBe("x");
    await user.click(screen.getByRole("button", { name: /Limpar filtros/ }));
    expect(url().toString()).toBe("");
    expect(screen.queryByRole("button", { name: /Limpar filtros/ })).toBeNull();
  });
});

describe("Alunos no padrão: ações", () => {
  it("Renegociar só com atraso e abre o RenegotiationModal compartilhado", async () => {
    const user = userEvent.setup();
    open();
    await screen.findByText("Aluno Atrasado");
    expect(screen.getAllByRole("button", { name: /^Renegociar / })).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Renegociar Aluno Atrasado" }));
    expect(screen.getByRole("dialog", { name: "Renegociação" })).toBeTruthy();
    expect(mocks.modal.at(-1)).toMatchObject({ studentId: "a", studentName: "Aluno Atrasado", schoolId: S });
  });

  it("Ver contrato leva a Contratos com a busca e o chip do motivo", async () => {
    const user = userEvent.setup();
    open();
    await screen.findByText("Aluno Agendado");
    expect(screen.queryByRole("button", { name: "Ver contrato de Aluno Novo" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Ver contrato de Aluno Agendado" }));
    // MemoryRouter sem rota de Contratos: confere o destino pela URL.
    expect(url().get("search")).toBe("Aluno Agendado");
    expect(url().get("status")).toBe("agendados");
  });

  it("Inativar com contrato vigente: aviso de que o contrato continua; confirma antes de gravar", async () => {
    const user = userEvent.setup();
    open();
    await screen.findByText("Aluno Em Dia");
    await user.click(screen.getByRole("button", { name: "Mais ações: Aluno Em Dia" }));
    await user.click(await screen.findByRole("menuitem", { name: "Inativar" }));
    const dialog = await screen.findByTestId("confirm-inactivate");
    expect(dialog.textContent).toContain(INACTIVATE_WARNING);
    expect(within(dialog).queryByRole("button", { name: /cancelar contrato/i })).toBeNull();
    expect(mocks.actions).toEqual([]);
    await user.click(within(dialog).getByRole("button", { name: "Inativar" }));
    await waitFor(() => expect(mocks.actions).toEqual([{ fn: "inactivate", id: "c" }]));
  });

  it("Excluir desabilitado para aluno com histórico, com a explicação", async () => {
    const user = userEvent.setup();
    open();
    await screen.findByText("Aluno Em Dia");
    await user.click(screen.getByRole("button", { name: "Mais ações: Aluno Em Dia" }));
    const item = await screen.findByTestId("delete-disabled");
    expect(item.getAttribute("aria-disabled")).toBe("true");
    expect(item.textContent).toContain(DELETE_BLOCKED);
  });

  it("Excluir sem vínculo: confirma; zero linhas (falha) mantém o diálogo aberto", async () => {
    const user = userEvent.setup();
    mocks.result = { ok: false, message: "Nada foi alterado" };
    open();
    await screen.findByText("Aluno Novo");
    await user.click(screen.getByRole("button", { name: "Mais ações: Aluno Novo" }));
    await user.click(await screen.findByRole("menuitem", { name: "Excluir" }));
    const dialog = await screen.findByTestId("confirm-delete");
    await user.click(within(dialog).getByRole("button", { name: "Excluir" }));
    await waitFor(() => expect(mocks.actions).toEqual([{ fn: "delete", id: "f" }]));
    expect(screen.getByTestId("confirm-delete")).toBeTruthy();
  });

  it("Reativar: confirmação simples", async () => {
    const user = userEvent.setup();
    open("/alunos?situacao=inativos");
    await screen.findByText("Aluno Inativo");
    await user.click(screen.getByRole("button", { name: "Mais ações: Aluno Inativo" }));
    await user.click(await screen.findByRole("menuitem", { name: "Reativar" }));
    const dialog = await screen.findByTestId("confirm-reactivate");
    await user.click(within(dialog).getByRole("button", { name: "Reativar" }));
    await waitFor(() => expect(mocks.actions).toEqual([{ fn: "reactivate", id: "e" }]));
  });

  it("professor: sem Ver contrato, Renegociar nem menu", async () => {
    mocks.teacher = true;
    open();
    await screen.findByText("Aluno Atrasado");
    expect(screen.queryByRole("button", { name: /^Renegociar / })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Ver contrato/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Mais ações/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Editar Aluno Atrasado" })).toBeTruthy();
  });
});

describe("Alunos no padrão: erro e vazio", () => {
  it("erro de carga: Não carregou + Tentar de novo, sem zeros nos cartões", async () => {
    mocks.fail = true;
    open();
    expect(await screen.findByRole("button", { name: /Tentar de novo/ })).toBeTruthy();
    expect(screen.getAllByText("Não carregou").length).toBeGreaterThanOrEqual(4);
    expect(cardText("Alunos ativos")).not.toMatch(/\b0\b/);
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("vazio: mensagem e + Novo aluno", async () => {
    mocks.tables.students = [];
    open();
    expect(await screen.findByText(/Nenhum aluno cadastrado ainda/)).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Novo aluno" }).length).toBe(2);
  });
});
