// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";

type Call = { table: string; filters: [string, string, unknown][] };

const mocks = vi.hoisted(() => ({ calls: [] as Call[], data: {} as Record<string, unknown[]> }));

vi.mock("@/contexts/SchoolContext", () => ({ useSchool: () => ({ schoolId: "school-1" }) }));
// Servidor PostgREST falso (filtros, ordem, range e o corte de 1.000 linhas do Supabase), montado a cada consulta com os
// dados atuais do teste. As mensalidades "pagas no mês" e "da janela de inadimplência" ficam na mesma tabela, como no banco.
vi.mock("@/integrations/supabase/client", async () => {
  const { createFakePostgrest } = await vi.importActual<typeof import("@/lib/fakePostgrest")>("@/lib/fakePostgrest");
  const withSchool = (rows: unknown[] = []) => rows.map((r) => ({ school_id: "school-1", ...(r as object) }));
  const from = (table: string) => {
    const d = mocks.data;
    const fake = createFakePostgrest({
      ...Object.fromEntries(Object.entries(d).map(([k, v]) => [k, withSchool(v)])),
      tuitions: withSchool([...(d.tuitions_paid ?? []), ...(d.tuitions_12m ?? [])]),
    });
    const q = fake.client.from(table);
    mocks.calls.push(fake.calls[0]);
    return q;
  };
  return { supabase: { from } };
});

import { ClassHealthCards } from "./ClassHealthCards";

afterEach(() => {
  cleanup();
  mocks.calls.length = 0;
  mocks.data = {};
});

function seed() {
  mocks.data = {
    classes: [{ id: "A", name: "1º Ano", color: "#111111", max_capacity: 4, monthly_fee: 800, class_teachers: [] }],
    students: [
      { id: "s1", status: "active" },
      { id: "s2", status: "active" },
      { id: "s3", status: "inactive" },
    ],
    enrollments: [
      { student_id: "s1", class_id: "A" },
      { student_id: "s2", class_id: "A" },
      { student_id: "s3", class_id: "A" },
    ],
    contracts: [{ student_id: "s1", class_id: "A", status: "active", start_date: "2026-02-01", end_date: "2026-12-31", final_amount: 600 }],
    tuitions_paid: [
      { amount: 600, final_amount: 600, status: "paid", due_date: "2026-10-05", paid_date: "2026-11-03", contracts: { class_id: "A" } },
    ],
    service_charges: [{ amount: 50, student_id: "s1", status: "paid", paid_date: "2026-11-10" }],
    tuitions_12m: [],
    teachers_directory: [],
  };
}

describe("ClassHealthCards", () => {
  it("mostra as métricas da definição de produto para o mês do seletor", async () => {
    seed();
    render(<ClassHealthCards selectedMonth="2026-11" />);
    const card = (await screen.findByText("1º Ano")).closest(".overflow-hidden") as HTMLElement;
    const c = within(card);
    expect(c.getByText("2/4")).toBeTruthy(); // só ativos
    expect(c.getByText("50.0%")).toBeTruthy(); // ocupação
    expect(c.getByText("Receita contratada")).toBeTruthy();
    expect(c.getByText(/R\$\s*600,00$/)).toBeTruthy(); // contratada
    expect(c.getByText(/de R\$\s*2\.400,00 possível/)).toBeTruthy(); // 4 × ticket 600
    // barra: potencial 2.400 = recebido 600 (650 limitado ao contratado) + a receber 0 + vagas 1.800
    expect(c.getByText(/do potencial da turma \(R\$\s*2\.400,00\)/).textContent).toMatch(/^25%/);
    expect(c.getByTestId("bar-received").style.width).toBe("25%");
    expect(c.getByTestId("bar-to-receive").style.width).toBe("0%");
    const legend = c.getByTestId("bar-legend").textContent!;
    expect(legend).toMatch(/Recebido/);
    expect(legend).toMatch(/A receber R\$\s*0,00/);
    expect(legend).toMatch(/Vagas R\$\s*1\.800,00/);
    expect(c.queryByText(/vagas ociosas/i)).toBeNull();
    expect(c.getByTestId("low-occupancy").textContent).toBe("Ocupação baixa · 50%");
    expect(c.getByText(/R\$\s*650,00/)).toBeTruthy(); // recebida: 600 + serviço 50
    // uma paga vencida em outubro, dentro da janela set–nov: 0,0%
    expect(c.getByTestId("delinquency-line").textContent).toBe("Inadimplência da turma (3 meses): 0,0%");
    expect(c.getByTestId("students-without-contract").textContent).toContain("1 aluno sem contrato ativo");
    expect(c.getByText("Atenção")).toBeTruthy(); // 50% de ocupação
  });

  it("consulta contratos e recebimentos no intervalo do mês escolhido", async () => {
    seed();
    render(<ClassHealthCards selectedMonth="2026-02" />);
    await screen.findByText("1º Ano");
    const contracts = mocks.calls.find((c) => c.table === "contracts")!;
    expect(contracts.filters).toEqual(
      expect.arrayContaining([
        ["eq", "school_id", "school-1"],
        ["eq", "status", "active"],
        ["lte", "start_date", "2026-02-28"],
        ["gte", "end_date", "2026-02-01"],
      ]),
    );
    const paid = mocks.calls.find((c) => c.table === "tuitions" && c.filters.some(([, col]) => col === "paid_date"))!;
    expect(paid.filters).toEqual(expect.arrayContaining([["gte", "paid_date", "2026-02-01"], ["lte", "paid_date", "2026-02-28"]]));
    const services = mocks.calls.find((c) => c.table === "service_charges")!;
    expect(services.filters).toEqual(expect.arrayContaining([["gte", "paid_date", "2026-02-01"], ["lte", "paid_date", "2026-02-28"]]));
  });

  it("não mostra o indicador de alunos sem contrato quando todos têm contrato", async () => {
    seed();
    mocks.data.students = [{ id: "s1", status: "active" }];
    render(<ClassHealthCards selectedMonth="2026-11" />);
    await screen.findByText("1º Ano");
    expect(screen.queryByTestId("students-without-contract")).toBeNull();
  });

  it("sem etiqueta de ocupação baixa quando a ocupação não é o fator do status", async () => {
    seed();
    mocks.data.classes = [{ id: "A", name: "1º Ano", color: "#111111", max_capacity: 2, monthly_fee: 800, class_teachers: [] }];
    render(<ClassHealthCards selectedMonth="2026-11" />);
    await screen.findByText("1º Ano");
    expect(screen.getByText("Excelente")).toBeTruthy();
    expect(screen.queryByTestId("low-occupancy")).toBeNull();
  });

  describe("texto abaixo da barra: X = recebido (limitado ao contratado) ÷ potencial, Y = potencial", () => {
    const potentialText = () => screen.getByText(/do potencial da turma/).textContent!.replace(/\s+/g, " ");

    it("recebido < contratado: X é o recebido, não o contratado", async () => {
      seed();
      mocks.data.tuitions_paid = [
        { amount: 430, final_amount: 430, status: "paid", due_date: "2026-11-05", paid_date: "2026-11-05", contracts: { class_id: "A" } },
      ];
      render(<ClassHealthCards selectedMonth="2026-11" />);
      await screen.findByText("1º Ano");
      // recebido 430 + serviço 50 = 480 de 2.400 = 20% (o contratado seria 25%)
      expect(potentialText()).toMatch(/^20% do potencial da turma \(R\$ 2\.400,00\)$/);
      expect(screen.getByTestId("bar-received").style.width).toBe("20%");
    });

    it("recebido > contratado: X limitado ao contratado", async () => {
      seed(); // recebido 650, contratado 600
      render(<ClassHealthCards selectedMonth="2026-11" />);
      await screen.findByText("1º Ano");
      expect(potentialText()).toMatch(/^25% do potencial da turma \(R\$ 2\.400,00\)$/);
    });

    it("sem contrato: X = 0% e Y pela mensalidade base", async () => {
      seed();
      mocks.data.contracts = [];
      render(<ClassHealthCards selectedMonth="2026-11" />);
      await screen.findByText("1º Ano");
      // 4 vagas × mensalidade base 800 = 3.200; recebido no mês (650) não entra na barra
      expect(potentialText()).toMatch(/^0% do potencial da turma \(R\$ 3\.200,00\)$/);
    });

    it("potencial 0: 0% de R$ 0,00, sem NaN", async () => {
      seed();
      mocks.data.contracts = [];
      mocks.data.classes = [{ id: "A", name: "1º Ano", color: "#111111", max_capacity: 4, monthly_fee: 0, class_teachers: [] }];
      render(<ClassHealthCards selectedMonth="2026-11" />);
      await screen.findByText("1º Ano");
      expect(potentialText()).toMatch(/^0% do potencial da turma \(R\$ 0,00\)$/);
      expect(document.body.textContent).not.toMatch(/NaN/);
    });
  });
});

describe("ClassHealthCards com mais de 1.000 linhas", () => {
  it("inadimplência (3 meses até o mês do seletor) conta todas as mensalidades, sem o corte de 1.000 linhas", async () => {
    seed();
    let i = 0;
    const t = (o: Record<string, unknown>) => ({ id: `x${String(i++).padStart(6, "0")}`, contracts: { class_id: "A" }, ...o });
    mocks.data.tuitions_paid = [];
    mocks.data.tuitions_12m = [
      // as vencidas primeiro: com o corte antigo, as pagas é que ficavam de fora
      ...Array.from({ length: 500 }, () => t({ amount: 10, final_amount: null, status: "overdue", due_date: "2026-10-05", paid_date: null })),
      ...Array.from({ length: 1500 }, () => t({ amount: 10, final_amount: 10, status: "paid", due_date: "2026-10-05", paid_date: "2026-10-05" })),
      // fora da janela (set–nov/2026): antes dela e depois dela
      ...Array.from({ length: 300 }, () => t({ amount: 10, final_amount: null, status: "overdue", due_date: "2026-08-31", paid_date: null })),
      ...Array.from({ length: 600 }, () => t({ amount: 10, final_amount: null, status: "pending", due_date: "2027-01-05", paid_date: null })),
      // cancelada e bolsa não contam
      t({ amount: 999, final_amount: null, status: "cancelled", due_date: "2026-10-05", paid_date: null }),
      t({ amount: 999, final_amount: 0, status: "overdue", due_date: "2026-10-05", paid_date: null, payment_method: "bolsa" }),
    ];
    render(<ClassHealthCards selectedMonth="2026-11" />);
    const line = await screen.findByTestId("delinquency-line");
    // 500 ÷ (1.500 + 500) = 25%
    expect(line.textContent).toBe("Inadimplência da turma (3 meses): 25,0%");
    const page = mocks.calls.find((c) => c.table === "tuitions" && c.filters.some(([op]) => op === "neq"))!;
    expect(page.filters).toEqual(expect.arrayContaining([["neq", "status", "cancelled"], ["gte", "due_date", "2026-09-01"]]));
  });

  it("troca de seletor: setembro olha jul–set e não vê as vencidas de outubro", async () => {
    seed();
    mocks.data.tuitions_paid = [];
    mocks.data.tuitions_12m = [
      { id: "a1", contracts: { class_id: "A" }, amount: 10, final_amount: null, status: "overdue", due_date: "2026-10-05", paid_date: null },
      { id: "a2", contracts: { class_id: "A" }, amount: 10, final_amount: 10, status: "paid", due_date: "2026-08-05", paid_date: "2026-08-05" },
    ];
    render(<ClassHealthCards selectedMonth="2026-09" />);
    expect((await screen.findByTestId("delinquency-line")).textContent).toBe("Inadimplência da turma (3 meses): 0,0%");
    cleanup();
    render(<ClassHealthCards selectedMonth="2026-11" />);
    expect((await screen.findByTestId("delinquency-line")).textContent).toBe("Inadimplência da turma (3 meses): 100,0%");
  });

  it("turma sem capacidade definida: sem 30 inventado e sem etiqueta de ocupação", async () => {
    seed();
    mocks.data.classes = [{ id: "A", name: "1º Ano", color: "#111111", max_capacity: null, monthly_fee: 800, class_teachers: [] }];
    mocks.data.tuitions_paid = []; // nada vencido na janela: sem histórico de cobrança
    render(<ClassHealthCards selectedMonth="2026-11" />);
    expect((await screen.findByTestId("occupancy-value")).textContent).toBe("capacidade não definida");
    expect(screen.getByTestId("delinquency-line").textContent).toBe("Inadimplência da turma (3 meses): Sem histórico de cobrança");
    expect(screen.getByTestId("potential-line").textContent).toMatch(/capacidade não definida/);
    expect(screen.queryByTestId("low-occupancy")).toBeNull();
    expect(screen.queryByText(/\/30/)).toBeNull();
    // sem capacidade e sem histórico de cobrança: status neutro
    expect(screen.getByText("Sem dados")).toBeTruthy();
  });

  it("resposta no limite (1.000 turmas): mostra 'Dados incompletos' em vez dos números", async () => {
    seed();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    mocks.data.classes = Array.from({ length: 1000 }, (_, k) => ({ id: `c${k}`, name: `T${k}`, color: null, max_capacity: 10, monthly_fee: 1, class_teachers: [] }));
    render(<ClassHealthCards selectedMonth="2026-11" />);
    expect(await screen.findByTestId("incomplete-data")).toBeTruthy();
    expect(screen.getByText("Dados incompletos")).toBeTruthy();
    expect(screen.queryByText(/Recebid/)).toBeNull();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

