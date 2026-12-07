import { describe, it, expect } from "vitest";
import {
  actionsFor, contractCards, contractKind, matchesChip, matchesEndWindow, parseChip, periodHint, renewalPanel, sortDefault,
  type ListContract,
} from "./contractList";
import { summarizeContracts } from "./contractVigency";
import { computeSchoolBase } from "./dashboardMonth";

// Escola fictícia; datas fixas passadas como "hoje" (nada depende do relógio real).
let n = 0;
const c = (o: Partial<ListContract>): ListContract => ({
  id: `k${n++}`, student_id: `s${n}`, class_id: "t1", status: "active", start_date: "2026-02-01", end_date: "2026-12-31",
  monthly_amount: 1000, discount: 0, final_amount: 1000, renewed_from_id: null, student_name: `Aluno ${n}`, class_name: "Turma 1", ...o,
});

describe("status derivado (só a vigência do #93)", () => {
  const today = "2026-12-07";
  it("início hoje e fim hoje são vigentes", () => {
    expect(contractKind(c({ start_date: today }), today)).toBe("vigente");
    expect(contractKind(c({ end_date: today }), today)).toBe("vigente");
    expect(contractKind(c({ start_date: today, end_date: today }), today)).toBe("vigente");
  });
  it("início amanhã é agendado; fim ontem é encerrado", () => {
    expect(contractKind(c({ start_date: "2026-12-08", end_date: "2027-12-31" }), today)).toBe("agendado");
    expect(contractKind(c({ end_date: "2026-12-06" }), today)).toBe("encerrado");
  });
  it("virada de ano: no 31/12 vigente; no 01/01 encerrado, e o do ano novo vigente", () => {
    const old = c({ start_date: "2026-02-01", end_date: "2026-12-31" });
    const renewal = c({ start_date: "2027-01-01", end_date: "2027-12-31", renewed_from_id: old.id });
    expect([contractKind(old, "2026-12-31"), contractKind(renewal, "2026-12-31")]).toEqual(["vigente", "agendado"]);
    expect([contractKind(old, "2027-01-01"), contractKind(renewal, "2027-01-01")]).toEqual(["encerrado", "vigente"]);
  });
  it("29/02: fim em 29/02 vigente no dia e encerrado em 01/03", () => {
    const leap = c({ start_date: "2028-02-01", end_date: "2028-02-29" });
    expect(contractKind(leap, "2028-02-29")).toBe("vigente");
    expect(contractKind(leap, "2028-03-01")).toBe("encerrado");
    expect(periodHint(leap, "2028-02-28")).toBe("termina em 1 dia");
  });
  it("suspenso e cancelado vêm do status gravado, em qualquer data", () => {
    expect(contractKind(c({ status: "suspended" }), today)).toBe("suspenso");
    expect(contractKind(c({ status: "cancelled", start_date: "2027-01-01" }), today)).toBe("cancelado");
  });
});

describe("legenda do período", () => {
  const today = "2026-12-07";
  it("vigente, agendado (com renovação só se houver o dado) e encerrado, com plural", () => {
    expect(periodHint(c({ end_date: "2026-12-31" }), today)).toBe("termina em 24 dias");
    expect(periodHint(c({ end_date: today }), today)).toBe("termina hoje");
    expect(periodHint(c({ start_date: "2026-12-08", end_date: "2027-12-31" }), today)).toBe("começa em 1 dia");
    expect(periodHint(c({ start_date: "2027-02-01", end_date: "2027-12-31", renewed_from_id: "k0" }), today)).toBe("começa em 56 dias · renovação");
    expect(periodHint(c({ end_date: "2026-11-30" }), today)).toBe("encerrado em 30/11");
    expect(periodHint(c({ status: "cancelled" }), today)).toBeNull();
  });
});

describe("chips, filtro de fim e ordem", () => {
  const today = "2026-12-07";
  it("chip da URL: desconhecido ou ausente vira Vigentes (links antigos)", () => {
    expect(parseChip(undefined)).toBe("vigentes");
    expect(parseChip("active")).toBe("vigentes");
    expect(parseChip("cancelados")).toBe("cancelados");
  });
  it("Bolsa 100% pelo desconto (valor final 0)", () => {
    expect(matchesChip(c({ discount: 100, final_amount: 0 }), "bolsa", today)).toBe(true);
    expect(matchesChip(c({}), "bolsa", today)).toBe(false);
  });
  it("fim até N dias: de hoje até hoje + N", () => {
    expect(matchesEndWindow(c({ end_date: "2027-01-06" }), "30", today)).toBe(true);
    expect(matchesEndWindow(c({ end_date: "2027-01-07" }), "30", today)).toBe(false);
    expect(matchesEndWindow(c({ end_date: "2026-12-06" }), "30", today)).toBe(false);
    expect(matchesEndWindow(c({ end_date: "2030-01-01" }), undefined, today)).toBe(true);
  });
  it("fim crescente nos vigentes; decrescente em cancelados e encerrados", () => {
    const a = c({ end_date: "2027-03-01", student_name: "A" });
    const b = c({ end_date: "2026-12-20", student_name: "B" });
    expect(sortDefault([a, b], "vigentes").map((x) => x.student_name)).toEqual(["B", "A"]);
    expect(sortDefault([b, a], "cancelados").map((x) => x.student_name)).toEqual(["A", "B"]);
  });
});

describe("cartões", () => {
  const today = "2026-12-07";
  it("contagens e receita vigente sem duplicar aluno; agendados com receita futura", () => {
    const rows = [
      c({ student_id: "x", final_amount: 800 }),
      c({ student_id: "x", start_date: "2026-06-01", final_amount: 900 }), // mesmo aluno: vale o de início mais recente
      c({ student_id: "y", final_amount: 0, discount: 100 }),
      c({ start_date: "2027-01-01", end_date: "2027-12-31", final_amount: 700 }),
      c({ status: "suspended" }),
      c({ status: "cancelled" }),
      c({ end_date: "2026-11-30" }), // encerrado: fora dos cartões
    ];
    expect(contractCards(rows, today)).toEqual({ vigentes: 3, vigentRevenue: 900, agendados: 1, agendadosRevenue: 700, suspensos: 1, cancelados: 1 });
  });
});

describe("reconciliação com o Dashboard (conjunto sintético)", () => {
  it("Vigentes hoje = Contratos ativos da Base da escola; receita = a do #93 quando não há aluno duplicado", () => {
    const today = "2026-12-07";
    const rows = [
      c({ final_amount: 1200 }), c({ final_amount: 950.5 }), c({ discount: 100, final_amount: 0 }),
      c({ start_date: "2027-01-01", end_date: "2027-12-31" }), c({ end_date: "2026-12-06" }),
      c({ status: "suspended" }), c({ status: "cancelled" }), c({ start_date: today }), c({ end_date: today }),
    ];
    const cards = contractCards(rows, today);
    const base = computeSchoolBase({ students: [], contracts: rows, classes: [], teachers: 0, payroll: 0, today });
    expect(cards.vigentes).toBe(base.activeContracts);
    const summary = summarizeContracts(rows, today);
    expect(cards.vigentes).toBe(summary.active);
    expect(cards.vigentRevenue).toBe(summary.activeRevenue);
    expect(cards.agendados).toBe(summary.scheduled);
  });
});

describe("faixa de Rematrícula (mesma definição do painel anterior)", () => {
  it("renovação cancelada não conta; dias até o fim mais próximo entre os não renovados", () => {
    const today = "2026-12-07";
    const a = c({ end_date: "2026-12-31" });
    const b = c({ end_date: "2027-01-15" });
    const d = c({ end_date: "2027-02-10" });
    const far = c({ end_date: "2027-12-31" }); // fora dos 90 dias
    const rows = [a, b, d, far,
      c({ start_date: "2027-01-01", end_date: "2027-12-31", renewed_from_id: a.id }),
      c({ status: "cancelled", start_date: "2027-01-16", end_date: "2027-12-31", renewed_from_id: b.id })];
    expect(renewalPanel(rows, today)).toEqual({ inWindow: 3, renewed: 1, pending: 2, daysLeft: 39 });
  });
  it("sem pendente que ainda vá terminar: sem 'faltam N dias'", () => {
    expect(renewalPanel([c({ end_date: "2026-12-01" })], "2026-12-07").daysLeft).toBeNull();
  });
});

describe("ações do menu por estado", () => {
  const today = "2026-12-07";
  it("Vigente: editar, gerar mensalidades, suspender e cancelar", () => {
    expect(actionsFor(c({}), today)).toEqual(["edit", "generate", "suspend", "cancel"]);
  });
  it("Agendado: só editar e cancelar (sem suspender)", () => {
    expect(actionsFor(c({ start_date: "2027-01-01", end_date: "2027-12-31" }), today)).toEqual(["edit", "cancel"]);
  });
  it("Encerrado: só editar", () => {
    expect(actionsFor(c({ end_date: "2026-11-30" }), today)).toEqual(["edit"]);
  });
  it("Suspenso: editar, reativar e cancelar", () => {
    expect(actionsFor(c({ status: "suspended" }), today)).toEqual(["edit", "reactivate", "cancel"]);
  });
  it("Cancelado: só editar", () => {
    expect(actionsFor(c({ status: "cancelled" }), today)).toEqual(["edit"]);
  });
});
