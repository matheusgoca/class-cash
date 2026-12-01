// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

// Ordem, filtros e "Ver as N turmas" da Saúde das Turmas, com escola fictícia. Status só pela ocupação (sem cobranças).
const mocks = vi.hoisted(() => ({ data: {} as Record<string, unknown[]> }));
vi.mock("@/contexts/SchoolContext", () => ({ useSchool: () => ({ schoolId: "school-1" }) }));
vi.mock("@/integrations/supabase/client", async () => {
  const { createFakePostgrest } = await vi.importActual<typeof import("@/lib/fakePostgrest")>("@/lib/fakePostgrest");
  const withSchool = (rows: unknown[] = []) => rows.map((r) => ({ school_id: "school-1", ...(r as object) }));
  return {
    supabase: {
      from: (t: string) =>
        createFakePostgrest(Object.fromEntries(Object.entries(mocks.data).map(([k, v]) => [k, withSchool(v)]))).client.from(t),
    },
  };
});

import { ClassHealthCards } from "./ClassHealthCards";

vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(new Date("2026-11-20T15:00:00Z"));
afterEach(cleanup);

// capacidade 10: 9 ativos = Excelente, 7 = Bom, 2 = Crítico
const ACTIVE = { excellent: 9, good: 7, critical: 2 } as const;
function seed(plan: [string, keyof typeof ACTIVE][]) {
  const classes: unknown[] = [];
  const students: unknown[] = [];
  const enrollments: unknown[] = [];
  plan.forEach(([name, level], i) => {
    const id = `c${i}`;
    classes.push({ id, name, color: null, max_capacity: 10, monthly_fee: 500, class_teachers: [] });
    for (let k = 0; k < ACTIVE[level]; k++) {
      students.push({ id: `${id}-s${k}`, status: "active" });
      enrollments.push({ student_id: `${id}-s${k}`, class_id: id });
    }
  });
  mocks.data = { classes, students, enrollments, contracts: [], tuitions: [], service_charges: [], teachers_directory: [] };
}

const PLAN: [string, keyof typeof ACTIVE][] = [
  ["Turma 1", "excellent"],
  ["Turma 2", "critical"],
  ["Turma 3", "good"],
  ["Turma 4", "good"],
  ["Turma 5", "critical"],
  ["Turma 6", "excellent"],
  ["Turma 7", "good"],
  ["Turma 8", "excellent"],
];

const renderCards = () =>
  render(
    <MemoryRouter>
      <ClassHealthCards selectedMonth="2026-11" />
    </MemoryRouter>,
  );
const names = () => screen.getAllByRole("button", { name: /Ver detalhes da turma/ }).map((b) => b.getAttribute("aria-label")!.split(":")[0]);

describe("Saúde das Turmas: ordem, filtros e expandir", () => {
  it("da mais crítica para a melhor, 6 visíveis e o cabeçalho com o total", async () => {
    seed(PLAN);
    renderCards();
    expect((await screen.findByTestId("class-health-summary")).textContent).toBe(
      "Da mais crítica para a melhor · 8 turmas · inadimplência em 3 meses",
    );
    expect(names()).toEqual(["Turma 2", "Turma 5", "Turma 3", "Turma 4", "Turma 7", "Turma 1"]);
  });

  it("'Ver as 8 turmas' expande no lugar e 'Mostrar menos' recolhe", async () => {
    seed(PLAN);
    renderCards();
    const more = await screen.findByRole("button", { name: "Ver as 8 turmas" });
    expect(more.getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(more);
    expect(names()).toHaveLength(8);
    expect(names().slice(-2)).toEqual(["Turma 6", "Turma 8"]);
    await userEvent.click(screen.getByRole("button", { name: "Mostrar menos" }));
    expect(names()).toHaveLength(6);
  });

  it("chips com contagem e aria-pressed; seleção única; filtro vazio com mensagem", async () => {
    seed(PLAN);
    renderCards();
    await screen.findByTestId("class-health-summary");
    const group = screen.getByRole("group", { name: "Filtrar turmas por status" });
    const chips = Array.from(group.querySelectorAll("button")).map((b) => b.textContent!.replace(/\s+/g, " ").trim());
    expect(chips).toEqual(["Todas 8", "Crítico 2", "Atenção 0", "Bom 3", "Excelente 3"]);
    const todas = screen.getByRole("button", { name: /^Todas/ });
    expect(todas.getAttribute("aria-pressed")).toBe("true");

    await userEvent.click(screen.getByRole("button", { name: /^Excelente/ }));
    expect(names()).toEqual(["Turma 1", "Turma 6", "Turma 8"]);
    expect(screen.getByRole("button", { name: /^Excelente/ }).getAttribute("aria-pressed")).toBe("true");
    expect(todas.getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByRole("button", { name: /^Ver as/ })).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: /^Atenção/ }));
    expect(screen.getByText("Nenhuma turma em atenção neste mês.")).toBeTruthy();
    expect(screen.queryAllByRole("button", { name: /Ver detalhes da turma/ })).toHaveLength(0);
  });
});
