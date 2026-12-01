// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { useState } from "react";

vi.mock("@/contexts/SchoolContext", () => ({ useSchool: () => ({ school: { name: "Escola Fictícia" }, schoolId: "school-1" }) }));
import { DashboardHeader } from "./DashboardHeader";

// Relógio fixo: 03/05/2026 em São Paulo.
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(new Date("2026-05-03T15:00:00Z"));
afterEach(cleanup);

function Harness({ initial, onChange }: { initial: string; onChange?: (m: string) => void }) {
  const [m, setM] = useState(initial);
  return (
    <>
      <DashboardHeader selectedMonth={m} onMonthChange={(v) => { setM(v); onChange?.(v); }} />
      <output data-testid="month">{m}</output>
    </>
  );
}

describe("Cabeçalho do Dashboard", () => {
  it("mês corrente: chip 'Mês em andamento', faixa com dia X de N e progresso", () => {
    render(<Harness initial="2026-05" />);
    expect(screen.getByText("Escola Fictícia")).toBeTruthy();
    expect(screen.getByTestId("month-state").textContent).toBe("Mês em andamento");
    expect(screen.getByText("Maio acabou de começar: dia 3 de 31. Os valores abaixo são parciais.")).toBeTruthy();
    const bar = screen.getByRole("progressbar");
    expect(bar.getAttribute("aria-valuenow")).toBe("3");
    expect(bar.getAttribute("aria-valuemax")).toBe("31");
  });

  it("'Ver o fechamento de abril' seleciona o mês anterior, que vira 'Mês fechado' sem faixa", () => {
    render(<Harness initial="2026-05" />);
    fireEvent.click(screen.getByRole("button", { name: "Ver o fechamento de abril" }));
    expect(screen.getByTestId("month").textContent).toBe("2026-04");
    expect(screen.getByTestId("month-state").textContent).toBe("Mês fechado");
    expect(screen.queryByTestId("in-progress-notice")).toBeNull();
  });

  it("anterior/próximo andam um mês; não há mês futuro", () => {
    const onChange = vi.fn();
    render(<Harness initial="2026-05" onChange={onChange} />);
    const next = screen.getByRole("button", { name: /^Próximo mês/ }) as HTMLButtonElement;
    expect(next.disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Mês anterior (abril de 2026)" }));
    expect(onChange).toHaveBeenLastCalledWith("2026-04");
    fireEvent.click(screen.getByRole("button", { name: /^Próximo mês/ }));
    expect(onChange).toHaveBeenLastCalledWith("2026-05");
  });

  it("atravessa o ano para trás e para no limite do seletor", () => {
    render(<Harness initial="2026-01" />);
    fireEvent.click(screen.getByRole("button", { name: "Mês anterior (dezembro de 2025)" }));
    expect(screen.getByTestId("month").textContent).toBe("2025-12");
    cleanup();
    render(<Harness initial="2024-06" />);
    expect((screen.getByRole("button", { name: /^Mês anterior/ }) as HTMLButtonElement).disabled).toBe(true);
  });
});
