// Núcleo do gerador de seed das escolas de teste: funções puras e determinísticas (sem rede, sem banco).
// O perfil de volumes de cada escola NÃO fica no repositório: é um JSON local, fora do Git (ver README.md).
// As regras abaixo espelham o app; os testes (core.test.mjs) conferem a paridade com src/lib.
import { createHash } from "node:crypto";

// ---------------------------------------------------------------- determinismo

/** PRNG mulberry32: mesma semente, mesma sequência. */
export function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    pick: (arr) => arr[Math.floor(next() * arr.length)],
    shuffle: (arr) => {
      const out = [...arr];
      for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    },
  };
}

/** Semente numérica derivada de um texto (para sub-sequências independentes por turma, aluno etc.). */
export function seedOf(...parts) {
  return createHash("sha256").update(parts.join("|")).digest().readUInt32LE(0);
}

/** UUID determinístico (formato v5) a partir da semente e de uma chave: identifica a origem das linhas do seed. */
export function seedUuid(...parts) {
  const h = createHash("sha256").update(["class-cash-seed", ...parts].join("|")).digest("hex");
  const v = ((parseInt(h[16], 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${v}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

// ---------------------------------------------------------------- datas (texto 'YYYY-MM-DD', sem fuso)

const pad = (n) => String(n).padStart(2, "0");
export const ymd = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
export const parse = (s) => s.split("-").map(Number);
export const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
export const monthKey = (s) => s.slice(0, 7);
export function addDays(s, n) {
  const [y, m, d] = parse(s);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return ymd(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}
export function addMonths(key, n) {
  const [y, m] = key.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}`;
}
/** Mesma data N meses depois, com o dia limitado ao fim do mês. */
export function addMonthsToDate(s, n) {
  const [y, m, d] = parse(s);
  const [ny, nm] = addMonths(`${y}-${pad(m)}`, n).split("-").map(Number);
  return ymd(ny, nm, Math.min(d, lastDay(ny, nm)));
}
export const monthLabel = (key) => {
  const [y, m] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
};

/** Mesma regra de src/lib/tuitionRows.ts: um vencimento por mês, dia limitado ao fim do mês, só dentro do contrato. */
export function dueDates(start, end, dueDay) {
  const [sy, sm] = parse(start);
  const [ey, em] = parse(end);
  const out = [];
  for (let y = sy, m = sm; y < ey || (y === ey && m <= em); m === 12 ? (y++, (m = 1)) : m++) {
    const due = ymd(y, m, Math.min(dueDay, lastDay(y, m)));
    if (due >= start && due <= end) out.push(due);
  }
  return out;
}

// ---------------------------------------------------------------- dinheiro

export const round2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
/** Espelho da coluna gerada contracts.final_amount: round(mensal × (1 − desconto/100), 2). */
export const contractFinal = (monthly, discount) => round2(monthly * (1 - (discount || 0) / 100));
/** Multa de atraso: 2% + juros de 1% ao mês pro rata (dias/30). */
export const latePenalty = (amount, daysLate) => round2(amount * (0.02 + 0.01 * (daysLate / 30)));

// ---------------------------------------------------------------- regras do card "Saúde das Turmas"
// Espelho de src/lib/classHealth.ts e src/lib/delinquency.ts (paridade conferida em core.test.mjs).

export const OCCUPANCY_CUTS = { excellent: 80, good: 60, warning: 40 };
export const DEFAULT_RATE_CUTS = { excellent: 5, good: 15, warning: 30 };
const RANK = { excellent: 0, good: 1, warning: 2, critical: 3 };

export function occupancyLevel(p) {
  if (p >= OCCUPANCY_CUTS.excellent) return "excellent";
  if (p >= OCCUPANCY_CUTS.good) return "good";
  if (p >= OCCUPANCY_CUTS.warning) return "warning";
  return "critical";
}
export function defaultRateLevel(r) {
  if (r < DEFAULT_RATE_CUTS.excellent) return "excellent";
  if (r < DEFAULT_RATE_CUTS.good) return "good";
  if (r < DEFAULT_RATE_CUTS.warning) return "warning";
  return "critical";
}
export function classStatus(occupancyPct, defaultRate) {
  if (occupancyPct === null && defaultRate === null) return "nodata";
  const occ = occupancyPct === null ? "excellent" : occupancyLevel(occupancyPct);
  const dr = defaultRate === null ? "excellent" : defaultRateLevel(defaultRate);
  return RANK[occ] >= RANK[dr] ? occ : dr;
}

/** Janela de 3 meses terminando no mês `endKey` ('YYYY-MM'). */
export function rollingWindow(endKey, months = 3) {
  const startKey = addMonths(endKey, -(months - 1));
  const [ey, em] = endKey.split("-").map(Number);
  return { start: `${startKey}-01`, end: ymd(ey, em, lastDay(ey, em)) };
}
export const monthWindow = (key) => rollingWindow(key, 1);

/** Devedores rotativos no i-ésimo mês da janela: número fixo, ou lista por mês (do mais antigo ao mais recente). */
export const rotatingFor = (n, i) => (Array.isArray(n) ? (n[i] ?? 0) : (n ?? 0));

/** Mesma conta de delinquency.ts: vencido antes de hoje, sem canceladas e sem bolsa; valor = final_amount ?? amount. */
export function delinquencyRate(tuitions, window, today) {
  let overdue = 0;
  let dued = 0;
  for (const t of tuitions) {
    if (t.status === "cancelled" || t.payment_method === "bolsa") continue;
    if (t.due_date < window.start || t.due_date > window.end || t.due_date >= today) continue;
    const v = Number(t.final_amount ?? t.amount);
    dued += v;
    if (t.status !== "paid") overdue += v;
  }
  return dued > 0 ? (overdue / dued) * 100 : null;
}

// ---------------------------------------------------------------- validações do conjunto gerado

/** Falhas de regra do conjunto: lista vazia = ok. O banco confere de novo depois da carga (sql.mjs). */
export function validateDataset(ds, today) {
  const errors = [];
  const byId = new Map(ds.contracts.map((c) => [c.id, c]));
  for (const c of ds.contracts) {
    if (c.final_amount !== contractFinal(c.monthly_amount, c.discount))
      errors.push(`final_amount do contrato ${c.id}`);
    if (!(c.monthly_amount > 0)) errors.push(`monthly_amount <= 0 no contrato ${c.id}`);
    if (c.end_date < c.start_date) errors.push(`fim antes do início no contrato ${c.id}`);
  }
  const active = ds.contracts.filter((c) => c.status === "active");
  const byStudent = new Map();
  for (const c of active) (byStudent.get(c.student_id) || byStudent.set(c.student_id, []).get(c.student_id)).push(c);
  for (const list of byStudent.values())
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++)
        if (list[i].start_date <= list[j].end_date && list[j].start_date <= list[i].end_date)
          errors.push(`contratos ativos sobrepostos do aluno ${list[i].student_id}`);
  for (const t of ds.tuitions) {
    const c = byId.get(t.contract_id);
    if (t.status === "pending" && t.due_date < today) errors.push(`pendente vencida ${t.id}`);
    if (t.status === "overdue" && t.due_date >= today) errors.push(`vencida no futuro ${t.id}`);
    if (c && c.final_amount === 0 && t.amount !== 0) errors.push(`bolsista com valor ${t.id}`);
    if (c && c.final_amount === 0 && t.status !== "scholarship") errors.push(`bolsista fora do gatilho ${t.id}`);
    if (t.status === "paid" && (!t.paid_date || t.paid_date > today)) errors.push(`paga sem data válida ${t.id}`);
    if (t.status === "paid" && t.final_amount !== round2(t.amount - (t.discount_applied || 0) + (t.penalty_amount || 0)))
      errors.push(`final_amount da paga ${t.id}`);
  }
  const ids = new Set();
  for (const k of ["teachers", "classes", "students", "contracts", "tuitions", "renegotiations", "service_charges", "expenses"])
    for (const r of ds[k] || []) {
      if (ids.has(r.id)) errors.push(`id repetido ${r.id}`);
      ids.add(r.id);
    }
  return errors;
}

/** Status de linha do jeito que o banco vai guardar (o gatilho converte a bolsista em paga). */
export const asStored = (t) =>
  t.status === "scholarship"
    ? { ...t, status: "paid", payment_method: "bolsa", final_amount: 0, paid_date: t.due_date }
    : t;
