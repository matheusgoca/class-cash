// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";

type Call = { table: string; filters: [string, string, unknown][] };

const mocks = vi.hoisted(() => ({ calls: [] as Call[], data: {} as Record<string, unknown[]> }));

vi.mock("@/contexts/SchoolContext", () => ({ useSchool: () => ({ schoolId: "school-1" }) }));
vi.mock("@/integrations/supabase/client", () => {
  const from = (table: string) => {
    const call: Call = { table, filters: [] };
    mocks.calls.push(call);
    const builder: Record<string, unknown> = {};
    const chain = (op: string) => (col: string, val: unknown) => {
      call.filters.push([op, col, val]);
      return builder;
    };
    for (const op of ["eq", "gte", "lte"]) builder[op] = chain(op);
    builder.select = () => builder;
    builder.order = () => builder;
    builder.then = (resolve: (v: unknown) => void) => {
      const paidQuery = call.filters.some(([op, col]) => col === "paid_date" && op === "gte");
      const key = table === "tuitions" ? (paidQuery ? "tuitions_paid" : "tuitions_12m") : table;
      resolve({ data: mocks.data[key] ?? [], error: null });
    };
    return builder;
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
    expect(c.getByText(/Inadimplência da turma \(12 meses\)/)).toBeTruthy();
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
