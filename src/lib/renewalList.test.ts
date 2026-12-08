import { describe, it, expect } from "vitest";
import type { RenewalContract, RenewalState } from "./renewal";
import {
  STATE_ORDER, contractValue, deadline, deadlineLabel, deadlineTone, defaultOrder, endRelative, listRows, parseWindow,
  scopeRows, stateFromSlug, statePercents, summarize, type RenewalRow,
} from "./renewalList";

// Escola fictícia; "hoje" fixo passado como texto (as regras não leem o relógio).
const TODAY = "2026-12-07";
let n = 0;
const row = (state: RenewalState, o: Partial<RenewalContract> = {}): RenewalRow => {
  const c: RenewalContract = {
    id: `c${n++}`, student_id: "s", student_name: `Aluno ${n}`, class_id: "t1", class_name: "Turma 1", start_date: "2026-01-01",
    end_date: "2026-12-31", monthly_amount: 1000, discount: 0, final_amount: 1000, due_day: 5, period: "integral", ...o,
  };
  return { contract: c, state, value: contractValue(c) };
};

describe("conjunto da janela e identidade dos cinco estados", () => {
  const rows = [
    row("renewed"), row("renewed", { final_amount: 850.5 }), row("will_renew"), row("contacted", { class_id: "t2" }),
    row("will_not_renew"), row("none"), row("none", { class_id: null, final_amount: 0, discount: 100 }),
  ];

  it("Renovado + Vai renovar + Contatado + Não vai renovar + Sem resposta = Todos, em quantidade e em R$", () => {
    for (const turma of ["", "t1", "t2", "sem-turma"]) {
      const s = summarize(scopeRows(rows, turma));
      expect(STATE_ORDER.reduce((k, st) => k + s.byState[st].count, 0)).toBe(s.total.count);
      expect(Math.round(STATE_ORDER.reduce((k, st) => k + s.byState[st].value, 0) * 100) / 100).toBe(s.total.value);
    }
    const all = summarize(rows);
    expect(all.total).toEqual({ count: 7, value: 5850.5 });
    expect(all.byState.renewed).toEqual({ count: 2, value: 1850.5 });
  });

  it("bolsa 100% conta na quantidade e vale R$ 0 (a função de valor de Contratos)", () => {
    const s = summarize(scopeRows(rows, "sem-turma"));
    expect(s.byState.none).toEqual({ count: 1, value: 0 });
    // sem final_amount gravado: o cálculo da coluna (valor − desconto), igual a Contratos
    expect(contractValue({ ...rows[0].contract, final_amount: null, monthly_amount: 1000, discount: 15 })).toBe(850);
  });

  it("a turma muda o conjunto; a busca e o chip só filtram a lista", () => {
    expect(scopeRows(rows, "t2")).toHaveLength(1);
    expect(listRows(rows, "none", "")).toHaveLength(2);
    expect(listRows(rows, "", "aluno 3")).toHaveLength(1);
  });

  it("percentuais por estado somam exatamente 100 (vazio = zeros)", () => {
    const p = statePercents(summarize([row("renewed"), row("none"), row("contacted")]));
    expect(STATE_ORDER.reduce((k, s) => k + p[s], 0)).toBe(100);
    expect(statePercents(summarize([])).renewed).toBe(0);
  });
});

describe("chip de prazo (São Paulo, datas como texto)", () => {
  const at = (end: string, state: RenewalState = "none") => row(state, { end_date: end });

  it("cor nas bordas: 30 perigo, 31 e 60 atenção, 61 neutro", () => {
    expect(deadlineTone(30)).toBe("perigo");
    expect(deadlineTone(31)).toBe("atencao");
    expect(deadlineTone(60)).toBe("atencao");
    expect(deadlineTone(61)).toBe("neutro");
    expect(deadline([at("2027-01-06")], TODAY)).toMatchObject({ kind: "days", days: 30, tone: "perigo" });
    expect(deadline([at("2027-01-07")], TODAY)).toMatchObject({ days: 31, tone: "atencao" });
    expect(deadline([at("2027-02-05")], TODAY)).toMatchObject({ days: 60, tone: "atencao" });
    expect(deadline([at("2027-02-06")], TODAY)).toMatchObject({ days: 61, tone: "neutro" });
  });

  it("término mais próximo entre os não decididos; Renovado e Não vai renovar não contam", () => {
    const d = deadline([at("2026-12-10", "renewed"), at("2026-12-12", "will_not_renew"), at("2027-01-20", "will_renew"), at("2027-01-15", "contacted")], TODAY);
    expect(deadlineLabel(d)).toBe("Faltam 39 dias para 15/01");
  });

  it("vence hoje não é vencido; ontem é: 'N contratos já venceram' em vermelho", () => {
    expect(deadlineLabel(deadline([at(TODAY)], TODAY))).toBe("Vence hoje, 07/12");
    const d = deadline([at("2026-12-06"), at("2026-12-01", "contacted"), at("2027-03-01")], TODAY);
    expect(d).toEqual({ kind: "expired", count: 2, tone: "perigo" });
    expect(deadlineLabel(d)).toBe("2 contratos já venceram");
    expect(deadlineLabel(deadline([at("2026-12-06")], TODAY))).toBe("1 contrato já venceu");
    // vencido mas já renovado (ou que não vai renovar) não alarma
    expect(deadline([at("2026-12-06", "renewed"), at("2026-12-06", "will_not_renew")], TODAY)).toEqual({ kind: "none" });
  });

  it("virada de mês e de ano", () => {
    expect(deadlineLabel(deadline([at("2027-01-01")], "2026-12-31"))).toBe("Faltam 1 dia para 01/01");
    expect(deadlineLabel(deadline([at("2028-03-01")], "2028-02-29"))).toBe("Faltam 1 dia para 01/03");
  });
});

describe("término relativo, ordem padrão e URL", () => {
  it("em N dias / hoje / há N dias", () => {
    expect(endRelative("2026-12-08", TODAY)).toBe("em 1 dia");
    expect(endRelative(TODAY, TODAY)).toBe("hoje");
    expect(endRelative("2026-11-07", TODAY)).toBe("há 30 dias");
  });

  it("ordem padrão: ação primeiro (Sem resposta, Contatado, Vai renovar), depois Renovado e Não vai renovar; término e maior valor", () => {
    const rows = [
      row("renewed", { end_date: "2026-12-10", student_name: "R" }),
      row("none", { end_date: "2027-01-10", student_name: "N2" }),
      row("will_not_renew", { end_date: "2026-12-09", student_name: "X" }),
      row("will_renew", { end_date: "2026-12-20", final_amount: 500, student_name: "V-menor" }),
      row("contacted", { end_date: "2026-12-20", final_amount: 900, student_name: "C-maior" }),
    ];
    expect(defaultOrder(rows).map((r) => r.contract.student_name)).toEqual(["C-maior", "V-menor", "N2", "X", "R"]);
  });

  it("janela e estado vindos da URL; valor desconhecido volta ao padrão", () => {
    expect(parseWindow("30")).toBe(30);
    expect(parseWindow("45")).toBe(90);
    expect(parseWindow(undefined)).toBe(90);
    expect(stateFromSlug("vai-renovar")).toBe("will_renew");
    expect(stateFromSlug("qualquer")).toBe("");
  });
});
