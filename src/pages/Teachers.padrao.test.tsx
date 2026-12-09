// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";

// Professores no padrão (PR 9b) com escola fictícia. Relógio fixo: 08/12/2026 (São Paulo).
const mocks = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  failTable: "" as string,
  actions: [] as { fn: string; id: string }[],
}));
vi.setConfig({ testTimeout: 15_000 });
vi.mock("@/contexts/SchoolContext", () => ({ useSchool: () => ({ schoolId: "school-1", school: { plan: "pro" } }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/lib/teacherActions", async () => {
  const real = await vi.importActual<typeof import("@/lib/teacherActions")>("@/lib/teacherActions");
  const fake = (fn: string) => async (_db: unknown, _school: string, id: string) => { mocks.actions.push({ fn, id }); return { ok: true as const }; };
  return { ...real, deleteTeacherSafely: fake("delete"), inactivateTeacher: fake("inactivate"), reactivateTeacher: fake("reactivate") };
});
vi.mock("@/integrations/supabase/client", async () => {
  const { createFakePostgrest } = await vi.importActual<typeof import("@/lib/fakePostgrest")>("@/lib/fakePostgrest");
  return {
    supabase: {
      from: (t: string) => {
        const fake = createFakePostgrest(mocks.tables);
        if (mocks.failTable === t) fake.failOn(t, 0, { message: "rede" });
        return fake.client.from(t);
      },
    },
  };
});

import Teachers from "./Teachers";

const S = "school-1";
const tc = (id: string, name: string, o: Record<string, unknown> = {}) => ({
  id, school_id: S, full_name: name, email: `${id}@exemplo.test`, phone: null, salary: 1000, status: "active", inactive_since: null, created_at: "2026-01-10T12:00:00Z", ...o,
});
const lk = (teacher: string, cls: string) => ({ school_id: S, teacher_id: teacher, classes: { id: cls, name: `Turma ${cls}` } });
const stu = (id: string, o: Record<string, unknown> = {}) => ({ id, school_id: S, status: "active", ...o });

function Where() {
  const l = useLocation();
  return <output data-testid="url">{l.search}</output>;
}
const open = (url = "/professores") => render(<MemoryRouter initialEntries={[url]}><Teachers /><Where /></MemoryRouter>);
const url = () => new URLSearchParams(screen.getByTestId("url").textContent ?? "");
const norm = (t: string | null | undefined) => (t ?? "").replace(/\s/g, " ");
const cardText = (label: string) => norm(screen.getAllByText(label, { selector: "span, p" }).find((e) => e.className.includes("text-[13px]"))?.parentElement?.textContent);
const names = () => screen.getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell")[0].textContent);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-08T15:00:00Z"));
  mocks.failTable = "";
  mocks.actions = [];
  mocks.tables = {
    teachers: [
      tc("a", "Ana", { salary: 3000 }),
      tc("b", "Bia", { salary: 2000 }),
      tc("c", "Caio", { salary: 1500 }),
      tc("d", "Dora", { salary: 9000, status: "inactive", inactive_since: "2026-11-20" }),
      tc("e", "Edu", { salary: 1000, created_at: "2026-12-03T12:00:00Z" }), // cadastrado neste mês, sem turma: pode excluir
    ],
    class_teachers: [lk("a", "1"), lk("a", "2"), lk("b", "1")],
    students: [stu("s1"), stu("s2"), stu("s3"), stu("s4"), stu("s5"), stu("s6", { status: "inactive" })],
  };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Professores no padrão: cartões e chips", () => {
  it("folha só dos ativos, custo por aluno com alunos ativos, destaque e sem turma", async () => {
    open();
    await screen.findByText("Bia");
    expect(cardText("Folha mensal")).toMatch(/R\$ 7\.500,00.*4 ativos · salário atual/); // 3000+2000+1500+1000 = 7500; Dora (inativa) fora
    expect(cardText("Custo por aluno")).toMatch(/R\$ 1\.500,00.*folha ÷ 5 alunos ativos/); // 7500 ÷ 5; o inativo não conta
    expect(cardText("Professor com mais turmas")).toMatch(/Ana.*com 2 turmas/);
    expect(cardText("Sem turma")).toMatch(/2.*professores ativos sem nenhuma turma/); // Caio e Edu
  });

  it("zero alunos ativos: custo por aluno vira traço", async () => {
    mocks.tables.students = [stu("s6", { status: "inactive" })];
    open();
    await screen.findByText("Bia");
    expect(cardText("Custo por aluno")).toMatch(/—.*folha ÷ 0 alunos ativos/);
  });

  it("empate de turmas: não escolhe ninguém", async () => {
    mocks.tables.class_teachers = [lk("a", "1"), lk("b", "1")];
    open();
    await screen.findByText("Bia");
    expect(cardText("Professor com mais turmas")).toMatch(/Empate: 2 professores.*com 1 turma/);
  });

  it("sem turma cadastrada: traço no destaque", async () => {
    mocks.tables.class_teachers = [];
    open();
    await screen.findByText("Bia");
    expect(cardText("Professor com mais turmas")).toMatch(/—.*nenhuma turma com professor/);
  });

  it("chips com contagem; Todos = Ativos + Inativos; clicar filtra e grava na URL", async () => {
    const user = userEvent.setup();
    open();
    await screen.findByText("Bia");
    const group = within(screen.getByRole("group", { name: "Situação do professor" }));
    const chip = (re: RegExp) => group.getByRole("button", { name: re });
    expect(chip(/^Todos/).textContent).toMatch(/5/);
    expect(chip(/^Ativos/).textContent).toMatch(/4/);
    expect(chip(/^Inativos/).textContent).toMatch(/1/);
    expect(chip(/^Sem turma/).textContent).toMatch(/2/);
    await user.click(chip(/^Sem turma/));
    expect(url().get("situacao")).toBe("sem-turma");
    expect(names().sort()).toEqual(["Caio", "Edu"]);
    await user.click(chip(/^Inativos/));
    expect(names()).toEqual(["Dora"]);
  });

  it("o cartão Sem turma aplica o chip", async () => {
    const user = userEvent.setup();
    open();
    await screen.findByText("Bia");
    await user.click(screen.getByText("professores ativos sem nenhuma turma").closest("button")!);
    expect(url().get("situacao")).toBe("sem-turma");
  });

  it("filtro e busca vêm da URL", async () => {
    open("/professores?situacao=ativos&search=bia");
    await screen.findByText("Bia");
    expect(names()).toEqual(["Bia"]);
  });

  it("inativo vem depois dos ativos e com salário fora da folha; nota de rodapé", async () => {
    open();
    await screen.findByText("Bia");
    expect(names()).toEqual(["Ana", "Bia", "Caio", "Edu", "Dora"]);
    expect(screen.getByTestId("nota-folha").textContent).toBe("A folha considera só professores ativos.");
  });
});

describe("Professores no padrão: estados e ações", () => {
  it("erro de carga: um aviso com tentar de novo e os cartões sem valores (nunca zeros)", async () => {
    mocks.failTable = "teachers";
    open();
    await screen.findByText(/Não carregou a lista de professores/);
    expect(screen.getByRole("button", { name: /tentar de novo/i })).toBeTruthy();
    expect(screen.queryByText("R$ 0,00")).toBeNull();
  });

  it("falha só na contagem de alunos: o custo por aluno não mostra valor, o resto carrega", async () => {
    mocks.failTable = "students";
    open();
    await screen.findByText("Bia");
    expect(cardText("Folha mensal")).toMatch(/R\$ 7\.500,00/);
    expect(cardText("Custo por aluno")).toMatch(/Não carregou/);
    expect(cardText("Custo por aluno")).not.toMatch(/R\$/);
  });

  it("vazio: mensagem e botão Novo professor", async () => {
    mocks.tables.teachers = [];
    open();
    await screen.findByText("Nenhum professor cadastrado");
    expect(screen.getAllByRole("button", { name: /novo professor/i }).length).toBeGreaterThan(0);
  });

  it("Excluir desabilitado com explicação para quem tem turma ou folha; habilitado para cadastro novo sem turma", async () => {
    const user = userEvent.setup();
    open();
    await screen.findByText("Bia");
    await user.click(screen.getByRole("button", { name: "Mais ações: Ana" }));
    const blocked = await screen.findByTestId("delete-disabled");
    expect(blocked.getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByTestId("delete-blocked-reason").textContent).toMatch(/turmas/);
    expect(blocked.getAttribute("aria-describedby")).toBe(screen.getByTestId("delete-blocked-reason").id);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByTestId("delete-disabled")).toBeNull());
    await user.click(screen.getByRole("button", { name: "Mais ações: Edu" }));
    const del = await screen.findByRole("menuitem", { name: "Excluir" });
    expect(del.getAttribute("aria-disabled")).toBeNull();
  });

  it("Inativar pede confirmação e chama a ação", async () => {
    const user = userEvent.setup();
    open();
    await screen.findByText("Bia");
    await user.click(screen.getByRole("button", { name: "Mais ações: Bia" }));
    await user.click(await screen.findByRole("menuitem", { name: "Inativar" }));
    await user.click(await screen.findByRole("button", { name: "Inativar" }));
    await waitFor(() => expect(mocks.actions).toEqual([{ fn: "inactivate", id: "b" }]));
  });
  it("professor já inativo com histórico de folha: menu com Reativar, Excluir desabilitado e texto sem 'use Inativar'", async () => {
    const user = userEvent.setup();
    open();
    await screen.findByText("Bia");
    await user.click(screen.getByRole("button", { name: "Mais ações: Dora" }));
    expect(await screen.findByRole("menuitem", { name: "Reativar" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Inativar" })).toBeNull();
    const reason = screen.getByTestId("delete-blocked-reason");
    expect(reason.textContent).toBe("Professor com histórico de folha: não pode ser excluído");
    expect(reason.textContent).not.toMatch(/inativar/i);
    // Explicação ligada ao item (leitor de tela) e em texto secundário, fora do item que esmaece (contraste ≥ 4,5:1, ver professoresTabela.contrast.test.ts).
    expect(screen.getByTestId("delete-disabled").getAttribute("aria-describedby")).toBe(reason.id);
    expect(reason.className).toContain("text-muted-foreground");
    expect(reason.className).not.toMatch(/opacity/);
    expect(reason.closest("[aria-disabled=true]")).toBeNull();
  });
});
