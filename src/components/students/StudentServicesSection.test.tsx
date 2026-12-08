// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

// Cadastro do aluno com a mesma classificação de Serviços (função única). Escola fictícia; relógio fixo: 07/12/2026.
const mocks = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, unknown>[]> }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/components/services/AddServiceChargeDialog", () => ({ AddServiceChargeDialog: () => null }));
vi.mock("@/integrations/supabase/client", async () => {
  const { createFakePostgrest } = await vi.importActual<typeof import("@/lib/fakePostgrest")>("@/lib/fakePostgrest");
  // O falso não implementa .limit(): aqui ele vira um passo sem efeito (o teste tem menos de 10 linhas).
  const withLimit = (q: Record<string, unknown>): unknown =>
    new Proxy(q, {
      get(target, prop) {
        if (prop === "limit") return () => withLimit(target);
        const v = (target as Record<string | symbol, unknown>)[prop];
        if (typeof v !== "function" || prop === "then") return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(target) : v;
        return (...args: unknown[]) => {
          const r = (v as (...a: unknown[]) => unknown).apply(target, args);
          return r && typeof r === "object" && !("then" in (r as object) && prop === "then") ? withLimit(r as Record<string, unknown>) : r;
        };
      },
    });
  return { supabase: { from: (t: string) => withLimit(createFakePostgrest(mocks.tables).client.from(t) as unknown as Record<string, unknown>) } };
});

import { StudentServicesSection } from "./StudentServicesSection";

const toneOf = (text: string) => screen.getByText(text).closest("[data-tone]")?.getAttribute("data-tone");
const row = (o: Record<string, unknown>) => ({ school_id: "school-1", student_id: "aluno-1", amount: 100, school_services: { name: "Serviço" }, ...o });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-07T15:00:00Z"));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Cadastro do aluno: status das cobranças de serviço pela função única", () => {
  it("pendente vencida ontem é Atrasada; hoje e amanhã são A vencer; paga é Paga; outra escola não aparece", async () => {
    mocks.tables = {
      service_charges: [
        row({ id: "c1", due_date: "2026-12-06", status: "pending", school_services: { name: "Ontem" } }),
        row({ id: "c2", due_date: "2026-12-07", status: "pending", school_services: { name: "Hoje" } }),
        row({ id: "c3", due_date: "2026-12-08", status: "pending", school_services: { name: "Amanhã" } }),
        row({ id: "c4", due_date: "2026-12-01", status: "paid", school_services: { name: "Quitado" } }),
        row({ id: "c5", due_date: "2026-12-01", status: "pending", school_id: "outra", school_services: { name: "Outra escola" } }),
      ],
    };
    render(<StudentServicesSection studentId="aluno-1" schoolId="school-1" />);
    await screen.findByText("Ontem");
    const statusOf = (service: string) => {
      const line = screen.getByText(service).closest("div.rounded-lg") as HTMLElement;
      return line.querySelector("[data-tone]")?.textContent;
    };
    expect(statusOf("Ontem")).toBe("Atrasada");
    expect(statusOf("Hoje")).toBe("A vencer");
    expect(statusOf("Amanhã")).toBe("A vencer");
    expect(statusOf("Quitado")).toBe("Paga");
    expect(toneOf("Atrasada")).toBe("perigo");
    expect(screen.queryByText("Outra escola")).toBeNull();
    expect(screen.queryByText("Pendente")).toBeNull();
  });
});
