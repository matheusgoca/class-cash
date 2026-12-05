// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";

const mocks = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  failSelect: undefined as string | undefined,
  denyWrites: false,
  narrow: false,
  rpc: vi.fn(),
  toast: vi.fn(),
}));

// Passa o cartão real adiante e anota o tom de variação pedido por cada um.
const cardTone = vi.hoisted(() => new Map<string, boolean | null | undefined>());
vi.mock("@/components/base/KpiCard", async () => {
  const { KpiCard } = await vi.importActual<typeof import("@/components/base/KpiCard")>("@/components/base/KpiCard");
  return {
    KpiCard: (props: Parameters<typeof KpiCard>[0]) => {
      cardTone.set(props.label, props.higherIsBetter);
      return <KpiCard {...props} />;
    },
  };
});

vi.mock("@/hooks/use-media-query", () => ({ useMediaQuery: () => mocks.narrow, NARROW_QUERY: "narrow" }));
vi.mock("@/contexts/SchoolContext", () => ({ useSchool: () => ({ schoolId: "school-1" }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: mocks.toast }) }));
vi.mock("@/components/tuitions/TuitionForm", () => ({
  TuitionForm: ({ tuition }: { tuition?: { id: string } | null }) => <div data-testid="tuition-form">{tuition?.id ?? "nova"}</div>,
}));
vi.mock("@/components/tuitions/RenegotiationModal", () => ({
  RenegotiationModal: ({ studentName, onSuccess }: { studentName: string; onSuccess: () => void }) => (
    <div data-testid="renegotiation-modal">
      {studentName}
      <button onClick={onSuccess}>concluir acordo</button>
    </div>
  ),
}));
vi.mock("@/integrations/supabase/client", async () => {
  const { createWritableFake } = await vi.importActual<typeof import("@/lib/fakeWritable")>("@/lib/fakeWritable");
  return {
    supabase: {
      rpc: (...a: unknown[]) => mocks.rpc(...a),
      from: (t: string) => createWritableFake(mocks.tables, { failSelect: mocks.failSelect, denyWrites: mocks.denyWrites }).client.from(t),
    },
  };
});

import Tuitions from "./Tuitions";

// Relógio fixo: 10/05/2026 em São Paulo. Escola e alunos fictícios.
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(new Date("2026-05-10T15:00:00Z"));

const S = "school-1";
const row = (id: string, student: string, o: Record<string, unknown>) => ({
  id, school_id: S, student_id: `id-${student}`, contract_id: "k1", amount: 100, final_amount: null, paid_date: null,
  payment_method: null, description: id, discount_applied: 0, penalty_amount: 0, renegotiation_id: null, renegotiations: null,
  status: "pending", due_date: "2026-05-20", students: { full_name: student }, contracts: { classes: { id: "c1", name: "1º Ano" } }, ...o,
});

const seed = () => [
  row("mai-atrasada", "Ana", { due_date: "2026-05-05", amount: 300 }),
  row("mai-avencer", "Bia", { amount: 200, contracts: { classes: { id: "c2", name: "2º Ano" } } }),
  row("mai-paga", "Caio", { status: "paid", paid_date: "2026-05-02", payment_method: "PIX", amount: 400, final_amount: 408, penalty_amount: 8, due_date: "2026-05-01" }),
  row("mai-bolsa", "Duda", { status: "paid", paid_date: "2026-05-20", payment_method: "bolsa", amount: 0, final_amount: 0 }),
  row("mai-cancelada", "Eli", { status: "cancelled" }),
  row("mai-reneg", "Fabi", { status: "cancelled", renegotiation_id: "r1" }),
  row("abr-paga", "Caio", { status: "paid", paid_date: "2026-04-02", amount: 400, final_amount: 400, due_date: "2026-04-01" }),
  row("velha", "Gil", { due_date: "2025-01-10", amount: 900 }),
  row("jun-futura", "Ana", { due_date: "2026-06-05", amount: 300 }),
];

beforeEach(() => {
  mocks.tables = { tuitions: seed() };
  mocks.failSelect = undefined;
  mocks.denyWrites = false;
  mocks.narrow = false;
  mocks.rpc.mockReset();
  mocks.toast.mockReset();
  cardTone.clear();
});
afterEach(cleanup);

let search = "";
function Probe() {
  search = useLocation().search;
  return null;
}
const open = (url = "/mensalidades") =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Tuitions />
      <Probe />
    </MemoryRouter>,
  );
const loaded = () => screen.findByRole("tab", { name: "Em atraso (2 alunos)" });
const plain = (s: string | null) => (s ?? "").replace(/\s/g, " ");
const card = (label: string) => screen.getByText(label, { selector: "span, p" }).closest("button, [class*=rounded]") as HTMLElement;
const names = () => screen.getAllByRole("row").slice(1).map((r) => r.querySelector("td")!.textContent);
const rowOf = (student: string) => screen.getAllByRole("row").find((r) => r.querySelector("td")?.textContent === student)!;
const buttons = (student: string) => within(rowOf(student)).queryAllByRole("button").map((b) => b.textContent);

describe("Mensalidades: cabeçalho e cartões", () => {
  it("título, estado do mês e os quatro cartões do mês, sem a palavra Recebido", async () => {
    open();
    await loaded();
    expect(screen.getByRole("heading", { level: 1, name: "Mensalidades" })).toBeTruthy();
    expect(screen.getByText("Em andamento · dia 10 de 31")).toBeTruthy();
    expect(plain(card("Previsto").textContent)).toContain("R$ 908,00"); // 300 + 200 + 408 + 0
    expect(plain(card("Pagas").textContent)).toContain("R$ 408,00");
    expect(card("Pagas").textContent).toContain("1 mensalidade que vence no mês");
    expect(plain(card("A vencer").textContent)).toContain("R$ 200,00");
    expect(plain(card("Em atraso (vencidas no mês)").textContent)).toContain("R$ 300,00");
    expect(card("Em atraso (vencidas no mês)").textContent).toContain("1 mensalidade");
    expect(screen.queryByText(/Recebid/)).toBeNull();
    expect(screen.getByRole("button", { name: "Nova Mensalidade" })).toBeTruthy();
  });

  it("mês em andamento: Pagas e Em atraso dizem 'mês em andamento' no lugar do percentual", async () => {
    open();
    await loaded();
    for (const label of ["Pagas", "Em atraso (vencidas no mês)"]) {
      expect(card(label).textContent).toContain("mês em andamento");
      expect(card(label).textContent).not.toMatch(/%|Sem base de comparação/);
    }
    for (const label of ["Previsto", "A vencer"]) {
      expect(card(label).textContent).toMatch(/% vs mês anterior|Sem base de comparação/);
      expect(card(label).textContent).not.toContain("mês em andamento");
    }
  });

  it("mês fechado: os quatro cartões comparam com o mês anterior, como antes", async () => {
    mocks.tables.tuitions.push(row("mar-paga", "Caio", { status: "paid", paid_date: "2026-03-02", amount: 500, final_amount: 500, due_date: "2026-03-01" }));
    open("/mensalidades?mes=2026-04");
    await loaded();
    expect(card("Pagas").textContent).toContain("−20,0% vs mês anterior"); // 400 contra 500
    expect(card("Em atraso (vencidas no mês)").textContent).toContain("Sem base de comparação");
    expect(screen.queryByText("mês em andamento")).toBeNull();
  });

  it("mês futuro: nenhum cartão compara; Pagas zerada não vira −100%", async () => {
    mocks.tables.tuitions.push(row("jun-nada", "Bia", { due_date: "2026-06-20" }));
    // maio tem Pagas > 0 e junho não: sem a regra, o cartão diria −100%.
    open("/mensalidades?mes=2026-06");
    await loaded();
    for (const label of ["Previsto", "Pagas", "A vencer", "Em atraso (vencidas no mês)"]) {
      expect(card(label).textContent).toContain("mês futuro");
      expect(card(label).textContent).not.toMatch(/%|Sem base de comparação|mês em andamento/);
    }
    expect(plain(card("Pagas").textContent)).toContain("R$ 0,00");
    cleanup();
    open("/mensalidades?mes=todos");
    await loaded();
    expect(screen.queryByText("mês futuro")).toBeNull();
  });

  it.each([false, true])("parcela de acordo tem a etiqueta i/n; mensalidade comum não (estreito: %s)", async (narrow) => {
    mocks.narrow = narrow;
    mocks.tables.tuitions.push(row("parcela", "Hugo", { renegotiation_id: "r9", description: "Parcela renegociada 1/3" }));
    open();
    await loaded();
    const holder = (student: string) =>
      narrow ? screen.getByRole("heading", { level: 3, name: student }).closest("li")! : rowOf(student);
    expect(within(holder("Hugo")).getByText("Parcela renegociada 1/3")).toBeTruthy();
    expect(holder("Hugo").textContent).toContain("A vencer");
    expect(holder("Bia").textContent).not.toContain("Parcela renegociada");
    expect(holder("Fabi").textContent).not.toContain("Parcela renegociada"); // original cancelada: só o selo "Renegociada"
  });

  it("Receber é sólido só na atrasada; na a vencer é contornado", async () => {
    open();
    await loaded();
    const receive = (student: string) => within(rowOf(student)).getByRole("button", { name: /^Receber/ }).className;
    expect(receive("Ana")).toContain("bg-primary");
    expect(receive("Bia")).not.toContain("bg-primary");
    expect(receive("Bia")).toContain("border-input");
    cleanup();
    mocks.narrow = true;
    open();
    await loaded();
    const card = (student: string) => screen.getByRole("button", { name: new RegExp(`^Receber ${student},`) }).className;
    expect(card("Ana")).toContain("bg-primary");
    expect(card("Bia")).toContain("border-input");
  });

  it("os cartões não mudam com chip nem busca; clicar num cartão aplica o chip e mantém o mês", async () => {
    open("/mensalidades?mes=2026-05&search=Ana");
    await loaded();
    expect(plain(card("Previsto").textContent)).toContain("R$ 908,00");
    fireEvent.click(card("Em atraso (vencidas no mês)"));
    expect(search).toContain("status=overdue");
    expect(search).toContain("mes=2026-05");
    expect(names()).toEqual(["Ana"]);
  });

  it("mês futuro é alcançável e mostra o estado; 'todos' soma tudo e muda os rótulos", async () => {
    open("/mensalidades?mes=2026-06");
    await loaded();
    expect(screen.getByText("Mês futuro")).toBeTruthy();
    expect(names()).toEqual(["Ana"]);
    cleanup();
    open("/mensalidades?mes=todos");
    await loaded();
    expect(screen.getByText("Todos os meses", { selector: "span.rounded-full" })).toBeTruthy();
    expect(plain(card("Previsto").textContent)).toContain("R$ 2.508,00");
    expect(card("Em atraso (todos os meses)")).toBeTruthy();
    expect(screen.queryByText(/vs mês anterior/)).toBeNull();
  });
});

describe("Mensalidades: lista, chips e filtros na URL", () => {
  it("chips com contagem do mês, ordem padrão e canceladas só em Todas", async () => {
    open();
    await loaded();
    for (const chip of ["Todas (6)", "Atrasadas (1)", "A vencer (1)", "Pagas (1)", "Renegociadas (1)", "Bolsa 100% (1)"]) {
      expect(screen.getByRole("button", { name: chip })).toBeTruthy();
    }
    expect(screen.queryByRole("button", { name: /Cancelad/ })).toBeNull();
    expect(names().slice(0, 2)).toEqual(["Ana", "Bia"]);
    expect(screen.queryByText("Agrupar por turma")).toBeNull();
  });

  it("ações por status, sem Renegociar nesta aba", async () => {
    open();
    await loaded();
    expect(buttons("Ana")).toEqual(["Receber", "Editar"]);
    expect(buttons("Bia")).toEqual(["Receber", "Editar"]);
    expect(buttons("Caio")).toEqual(["Estornar"]);
    for (const nobody of ["Duda", "Eli", "Fabi"]) expect(buttons(nobody)).toEqual([]);
    expect(within(rowOf("Eli")).getByText("Cancelada")).toBeTruthy();
    expect(within(rowOf("Fabi")).getByText("Renegociada")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Renegociar/ })).toBeNull();
  });

  it("links antigos com ?status= e ?search= continuam valendo para todos os meses", async () => {
    open("/mensalidades?status=overdue");
    await loaded();
    expect(names()).toEqual(["Gil", "Ana"]);
    cleanup();
    open("/mensalidades?search=gil");
    await loaded();
    expect(names()).toEqual(["Gil"]);
  });

  it("buscar grava na URL com o mês atual e volta à página 1; Limpar filtros mantém o mês", async () => {
    open("/mensalidades?pagina=2");
    await loaded();
    fireEvent.change(screen.getByLabelText("Buscar aluno"), { target: { value: "bia" } });
    expect(search).toContain("search=bia");
    expect(search).toContain("mes=2026-05");
    expect(search).not.toContain("pagina");
    expect(names()).toEqual(["Bia"]);
    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
    expect(search).toBe("?mes=2026-05");
  });

  it("filtro de turma pela URL e lista vazia com mensagem", async () => {
    open("/mensalidades?turma=c2");
    await loaded();
    expect(names()).toEqual(["Bia"]);
    cleanup();
    open("/mensalidades?search=ninguem");
    await loaded();
    expect(screen.getByText("Nenhuma mensalidade com esses filtros.")).toBeTruthy();
  });

  it("30 por página, com a página na URL", async () => {
    mocks.tables.tuitions = [...seed(), ...Array.from({ length: 40 }, (_, i) => row(`x${i}`, `Zé ${i}`, {}))];
    open("/mensalidades?pagina=2");
    await loaded();
    expect(screen.getByText("31–46 de 46")).toBeTruthy();
  });
});

describe("Mensalidades: receber, estornar e editar", () => {
  it("Receber grava a baixa com o valor final (com multa) e recarrega", async () => {
    mocks.tables.tuitions[0].penalty_amount = 6;
    open();
    await loaded();
    fireEvent.click(within(rowOf("Ana")).getByRole("button", { name: /^Receber/ }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: /Confirmar/ }));
    await waitFor(() => expect(mocks.tables.tuitions[0].status).toBe("paid"));
    expect(mocks.tables.tuitions[0].final_amount).toBe(306);
  });

  it("sem permissão (zero linhas) avisa erro em vez de sucesso", async () => {
    mocks.denyWrites = true;
    open();
    await loaded();
    fireEvent.click(within(rowOf("Ana")).getByRole("button", { name: /^Receber/ }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: /Confirmar/ }));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive" })));
  });

  it("Estornar chama o RPC com a escola e a mensalidade", async () => {
    mocks.rpc.mockResolvedValue({ data: { id: "mai-paga" }, error: null });
    open();
    await loaded();
    fireEvent.click(within(rowOf("Caio")).getByRole("button", { name: /^Estornar/ }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Estornar baixa" }));
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith("reverse_tuition_payment", { p_school_id: S, p_tuition_id: "mai-paga" }));
  });

  it("Editar abre o formulário daquela mensalidade", async () => {
    open();
    await loaded();
    fireEvent.click(within(rowOf("Bia")).getByRole("button", { name: /^Editar/ }));
    expect((await screen.findByTestId("tuition-form")).textContent).toBe("mai-avencer");
  });
});

describe("Mensalidades: aba Em atraso", () => {
  it("todo o vencido por aluno, com cartões, 'Todos os meses' no cabeçalho e maior valor primeiro", async () => {
    open("/mensalidades?aba=atraso");
    await loaded();
    expect(screen.getByText("Todos os meses", { selector: "span.rounded-full" })).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Mês" })).toBeNull();
    expect(card("Alunos em atraso").textContent).toContain("2");
    expect(plain(card("Total em atraso").textContent)).toContain("R$ 1.200,00");
    expect(card("Atraso mais antigo").textContent).toContain("485 dias");
    expect(names()).toEqual(["Gil", "Ana"]);
    expect(buttons("Gil")).toEqual(["Renegociar", "Ver mensalidades"]);
  });

  it("a aba vai para a URL e os filtros de uma aba não vazam para a outra", async () => {
    open("/mensalidades?mes=2026-05&status=paid");
    await loaded();
    fireEvent.mouseDown(screen.getByRole("tab", { name: /Em atraso/ }));
    expect(search).toBe("?mes=2026-05&aba=atraso");
  });

  it("Ver mensalidades abre a aba Mensalidades em Atrasadas, do aluno, em todos os meses", async () => {
    open("/mensalidades?aba=atraso");
    await loaded();
    fireEvent.click(within(rowOf("Ana")).getByRole("button", { name: /^Ver mensalidades/ }));
    expect(search).toContain("status=overdue");
    expect(search).toContain("mes=todos");
    expect(search).toContain("aluno=id-Ana");
    expect(search).not.toContain("aba=");
    expect(names()).toEqual(["Ana"]);
    expect(screen.getByRole("button", { name: "Remover filtro do aluno Ana" })).toBeTruthy();
  });

  it("Renegociar abre o modal do aluno e, ao concluir, a lista atualiza", async () => {
    open("/mensalidades?aba=atraso");
    await loaded();
    fireEvent.click(within(rowOf("Gil")).getByRole("button", { name: /^Renegociar/ }));
    expect(screen.getByTestId("renegotiation-modal").textContent).toContain("Gil");
    mocks.tables.tuitions = mocks.tables.tuitions.filter((t) => t.id !== "velha");
    fireEvent.click(screen.getByRole("button", { name: "concluir acordo" }));
    await screen.findByRole("tab", { name: "Em atraso (1 aluno)" });
    expect(screen.queryByTestId("renegotiation-modal")).toBeNull();
  });

  it("filtros pela URL e vazio com mensagem", async () => {
    open("/mensalidades?aba=atraso&search=gil");
    await loaded();
    expect(names()).toEqual(["Gil"]);
    cleanup();
    mocks.tables.tuitions = [row("ok", "Ana", {})];
    open("/mensalidades?aba=atraso");
    expect(await screen.findByText("Nenhum aluno em atraso.")).toBeTruthy();
  });
});

describe("Mensalidades: carregando, erro e celular", () => {
  it("erro: um aviso com 'Tentar de novo', cartões 'Não carregou' e nenhum zero", async () => {
    mocks.failSelect = "tuitions";
    open();
    expect(await screen.findAllByRole("alert")).toHaveLength(1);
    expect(screen.getAllByText("Não carregou")).toHaveLength(4);
    expect(screen.queryByText(/R\$/)).toBeNull();
    mocks.failSelect = undefined;
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    await loaded();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("carregando: esqueleto, sem valores", () => {
    const { container } = open();
    expect(container.querySelector('[aria-busy="true"]')).toBeTruthy();
    expect(screen.queryByText(/R\$/)).toBeNull();
  });

  it("estreito: cartões com as ações visíveis e ordenação mostrando 'Padrão'", async () => {
    mocks.narrow = true;
    open();
    await loaded();
    expect(screen.queryByRole("table")).toBeNull();
    const sort = screen.getByLabelText("Ordenar por") as HTMLSelectElement;
    expect(sort.options[sort.selectedIndex].textContent).toBe("Padrão");
    expect(screen.getByRole("button", { name: "Receber Ana, vencimento 05/05/2026" })).toBeTruthy();
  });
});

describe("Mensalidades: acabamento visual", () => {
  const cell = (student: string) => within(rowOf(student)).getAllByRole("cell")[2];

  it("cartões do mês com cor de destaque e contagem; mês em andamento sem barra", async () => {
    open();
    await loaded();
    expect(card("Previsto").className).toContain("border-t-status-previsto");
    expect(card("Previsto").textContent).toContain("3 mensalidades"); // Ana, Bia, Caio: a bolsa de Duda não conta
    expect(screen.getByRole("button", { name: "Bolsa 100% (1)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Todas (6)" })).toBeTruthy(); // a lista mostra todas
    expect(card("Pagas").className).toContain("border-t-status-pago");
    expect(card("Pagas").textContent).toContain("1 mensalidade que vence no mês");
    expect(card("A vencer").className).toContain("border-t-status-a-vencer");
    expect(card("A vencer").textContent).toContain("1 mensalidade");
    expect(card("Em atraso (vencidas no mês)").className).toContain("border-t-status-atraso");
    expect(within(card("Em atraso (vencidas no mês)")).getByText("1 mensalidade").className).toContain("text-tone-alerta");
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("barra '% do previsto' só no mês encerrado", async () => {
    open("/mensalidades?mes=2026-04");
    await loaded();
    expect(within(card("Pagas")).getByRole("progressbar", { name: "100% do previsto" })).toBeTruthy();
    cleanup();
    for (const mes of ["2026-06", "todos"]) {
      open(`/mensalidades?mes=${mes}`);
      await loaded();
      expect(screen.queryByRole("progressbar")).toBeNull();
      cleanup();
    }
  });

  it("Vencimento com texto relativo na tabela; paga sem a linha", async () => {
    open();
    await loaded();
    expect(cell("Ana").textContent).toBe("05/05/2026há 5 dias");
    expect(within(cell("Ana")).getByText("há 5 dias").className).toContain("text-tone-alerta");
    expect(within(cell("Ana")).getByText("há 5 dias").className).toContain("font-bold");
    expect(within(cell("Bia")).getByText("em 10 dias").className).toContain("text-kpi-label");
    expect(cell("Caio").textContent).toBe("01/05/2026");
  });

  it("Vencimento com texto relativo também nos cartões do celular", async () => {
    mocks.narrow = true;
    mocks.tables.tuitions.push(row("hoje", "Hugo", { due_date: "2026-05-10" }));
    open();
    await loaded();
    const li = (student: string) => screen.getByRole("heading", { level: 3, name: student }).closest("li")!;
    expect(within(li("Hugo")).getByText("hoje").className).toContain("text-tone-hoje");
    expect(within(li("Ana")).getByText("há 5 dias")).toBeTruthy();
    expect(li("Caio").textContent).not.toMatch(/há |em \d/);
  });

  it("aba Em atraso: cartões, rótulo em alerta e Renegociar roxo", async () => {
    open("/mensalidades?aba=atraso");
    await loaded();
    expect(screen.getByRole("tab", { name: /Em atraso/ }).className).toContain("text-tone-alerta");
    expect(card("Alunos em atraso").className).toContain("border-t-status-atraso");
    expect(card("Total em atraso").className).toContain("border-t-status-atraso");
    expect(within(card("Total em atraso")).getByText("2 parcelas vencidas · sem multa").className).toContain("text-tone-alerta");
    expect(card("Atraso mais antigo").className).toContain("border-t-status-atencao");
    expect(card("Atraso mais antigo").textContent).toContain("desde 10/01/2025");
    const button = (name: RegExp) => within(rowOf("Gil")).getByRole("button", { name }).className;
    expect(button(/^Renegociar/)).toContain("bg-acao-renegociar");
    expect(button(/^Renegociar/)).toContain("min-h-11");
    expect(button(/^Ver mensalidades/)).toContain("border-primary");
    cleanup();
    mocks.narrow = true;
    open("/mensalidades?aba=atraso");
    await loaded();
    expect(screen.getByRole("button", { name: "Renegociar Gil" }).className).toContain("bg-acao-renegociar");
    expect(screen.getByRole("button", { name: "Ver mensalidades Gil" }).className).toContain("border-primary");
  });

  it("sem ninguém em atraso, o rótulo da aba não fica em alerta", async () => {
    mocks.tables.tuitions = [row("ok", "Ana", {})];
    open("/mensalidades?aba=atraso");
    const tab = await screen.findByRole("tab", { name: "Em atraso (0 alunos)" });
    expect(tab.className).not.toContain("text-tone-alerta");
  });
});

describe("Mensalidades: selos, variação do Previsto e Em atraso no celular", () => {
  const badge = (student: string, label: string) => within(rowOf(student)).getByText(label).className;

  it.each([
    ["Ana", "Atrasada", "atrasada"],
    ["Bia", "A vencer", "a-vencer"],
    ["Caio", "Paga", "paga"],
    ["Fabi", "Renegociada", "renegociada"],
    ["Duda", "Bolsa 100%", "bolsa"],
  ])("selo de %s (%s) é claro, em pill, com tokens", async (student, label, token) => {
    open();
    await loaded();
    const classes = within(rowOf(student)).getAllByText(label)[0].className;
    expect(classes).toContain(`bg-selo-${token} `);
    expect(classes).toContain(`text-selo-${token}-texto`);
    for (const part of ["rounded-full", "text-xs", "font-semibold"]) expect(classes).toContain(part);
    expect(classes).not.toMatch(/bg-(primary|paid|overdue|pending|sky|purple)/);
  });

  it("os selos vêm do StatusBadge; Cancelada em tom neutro", async () => {
    open();
    await loaded();
    const tone = (student: string, label: string) => within(rowOf(student)).getAllByText(label)[0].getAttribute("data-tone");
    expect(tone("Ana", "Atrasada")).toBe("perigo");
    expect(tone("Bia", "A vencer")).toBe("informativo");
    expect(tone("Caio", "Paga")).toBe("sucesso");
    expect(tone("Fabi", "Renegociada")).toBe("renegociado");
    expect(tone("Duda", "Bolsa 100%")).toBe("bolsa");
    expect(tone("Eli", "Cancelada")).toBe("neutro");
  });

  it("mesmo selo nos cartões do celular", async () => {
    mocks.narrow = true;
    open();
    await loaded();
    const li = screen.getByRole("heading", { level: 3, name: "Ana" }).closest("li")!;
    expect(within(li).getByText("Atrasada").className).toContain("bg-selo-atrasada");
  });

  it.each([
    ["alta", 100, "+300,0% vs mês anterior"],
    ["queda", 500, "−20,0% vs mês anterior"],
  ])("variação do Previsto em tom neutro na %s; os outros cartões seguem coloridos", async (_nome, marco, texto) => {
    // abril tem 400 de Previsto e de Pagas
    mocks.tables.tuitions.push(row("mar-paga", "Caio", { status: "paid", paid_date: "2026-03-02", amount: marco, final_amount: marco, due_date: "2026-03-01" }));
    open("/mensalidades?mes=2026-04");
    await loaded();
    expect(within(card("Previsto")).getByText(texto).className).toBe("text-kpi-label");
    expect(within(card("Pagas")).getByText(texto).className).toMatch(/text-(green|red)-/);
  });

  // O mês anterior nunca tem parcela a vencer, então o percentual deste cartão não aparece na tela: confere a ligação.
  it("Previsto e A vencer pedem variação neutra; Pagas e Em atraso não", async () => {
    open();
    await loaded();
    expect(cardTone.get("Previsto")).toBeNull();
    expect(cardTone.get("A vencer")).toBeNull();
    expect(cardTone.get("Pagas")).toBeUndefined();
    expect(cardTone.get("Em atraso (vencidas no mês)")).toBe(false);
  });

  it("Mensalidades: no celular, os quatro cartões um por linha; 2 por linha a partir de 640 px", async () => {
    open();
    await loaded();
    const grid = card("Previsto").parentElement!;
    expect(grid.className).toContain("flex-col");
    expect(grid.className).toContain("sm:grid-cols-2");
    expect(grid.className).toContain("xl:grid-cols-4");
    expect(grid.className.split(" ")).not.toContain("grid-cols-2");
    expect(grid.children).toHaveLength(4);
  });

  it("Em atraso: no celular, um cartão por linha", async () => {
    open("/mensalidades?aba=atraso");
    await loaded();
    const grid = card("Alunos em atraso").parentElement!;
    expect(grid.className).toContain("flex-col");
    expect(grid.className).toContain("sm:grid-cols-3");
    expect(grid.className).not.toContain("grid-cols-2");
    expect(grid.children).toHaveLength(3);
  });
});
