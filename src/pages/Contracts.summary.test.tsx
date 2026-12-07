// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const mocks = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, unknown>[]> }));

vi.mock("@/contexts/SchoolContext", () => ({ useSchool: () => ({ schoolId: "school-1" }) }));
vi.mock("@/components/contracts/ContractTable", () => ({ ContractTable: () => null }));
vi.mock("@/components/contracts/ContractForm", () => ({ ContractForm: () => null }));
vi.mock("@/integrations/supabase/client", async () => {
  const { createFakePostgrest } = await vi.importActual<typeof import("@/lib/fakePostgrest")>("@/lib/fakePostgrest");
  return { supabase: { from: (t: string) => createFakePostgrest(mocks.tables).client.from(t) } };
});

import Contracts from "./Contracts";

const S = "school-1";
const contract = (id: string, o: Record<string, unknown>) => ({
  id, school_id: S, student_id: "a", class_id: null, status: "active", start_date: "2026-02-01", end_date: "2026-12-31",
  monthly_amount: 500, discount: 0, final_amount: 500, renewed_from_id: null, created_at: "2026-01-01", updated_at: "2026-01-01",
  students: { name: null, full_name: "Aluno" }, classes: null, ...o,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-15T15:00:00Z"));
  mocks.tables = {
    contracts: [
      contract("atual", {}),
      // renovação do mesmo aluno, ainda não começou
      contract("sucessor", { start_date: "2027-01-01", end_date: "2027-12-31", monthly_amount: 600, final_amount: 600, renewed_from_id: "atual" }),
      // terminou e continua "active"
      contract("vencido", { student_id: "b", start_date: "2025-01-01", end_date: "2025-12-31" }),
      contract("suspenso", { student_id: "c", status: "suspended" }),
    ],
  };
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

// Cartão (KpiCard) pelo rótulo: o texto inteiro do botão, sem espaços duplicados.
const card = (label: string) => (screen.getByText(label).closest("button")?.textContent ?? "").replace(/\s/g, " ");

describe("Contratos: cartões por vigência", () => {
  it("Vigentes e receita só dos em vigor hoje; Agendados com a receita futura; encerrado fora dos cartões", async () => {
    render(
      <MemoryRouter>
        <Contracts />
      </MemoryRouter>,
    );
    await waitFor(() => expect(card("Vigentes hoje")).toContain("1"));
    expect(card("Vigentes hoje")).toBe("Vigentes hoje1contratos em vigor em 15/11/2026");
    expect(card("Receita mensal vigente")).toBe("Receita mensal vigenteR$ 500,00soma do valor final dos vigentes");
    expect(card("Agendados")).toBe("Agendados1R$ 600,00 de receita mensal futura");
    expect(card("Suspensos / cancelados")).toBe("Suspensos / cancelados1 / 0contratos pausados e cancelados");
  });
});
