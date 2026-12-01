// Modo "update": mantém turmas, alunos, contratos e ids; só resolve mensalidades, despesas e cobranças de serviço
// em aberto já vencidas (a partir de `resolveFrom`), conforme o cenário de cada turma. O futuro fica pendente.
import { rng, seedOf, addDays, addMonths, monthKey, round2, latePenalty, rotatingFor } from "./core.mjs";
import { TUITION_METHODS, EXPENSE_METHODS, expectations } from "./rebuild.mjs";

/**
 * @param {object} p perfil local (modo update)
 * @param {object} current linhas atuais lidas do banco: { classes, students, enrollments, contracts, tuitions, expenses, service_charges }
 * @param {{ today: string }} opts
 */
export function buildUpdate(p, current, { today }) {
  const S = p.schoolId;
  const seed = String(p.seed);
  const windowEnd = monthKey(addDays(today, -1));
  const windowMonths = [addMonths(windowEnd, -2), addMonths(windowEnd, -1), windowEnd];
  // sorteio por linha (id): mudar o cenário de uma turma não desloca os pagamentos das outras
  const payFor = (id) => rng(seedOf(seed, S, "update-payments", id));
  const contractClass = new Map(current.contracts.map((c) => [c.id, c.class_id]));
  const isOpen = (t) => (t.status === "pending" || t.status === "overdue") && t.due_date < today && t.due_date >= p.resolveFrom && t.payment_method !== "bolsa";
  const open = current.tuitions.filter(isOpen);

  // alunos que ficam devendo, por turma (cenário do perfil)
  const keep = new Set();
  for (const [classId, sc] of Object.entries(p.classes)) {
    const r = rng(seedOf(seed, S, "update-class", classId));
    const rows = open.filter((t) => contractClass.get(t.contract_id) === classId);
    const students = r.shuffle([...new Set(rows.map((t) => t.student_id))].sort());
    let k = 0;
    const chronic = students.slice(k, (k += Math.round((sc.chronicShare ?? 0) * students.length)));
    for (const t of rows) if (chronic.includes(t.student_id)) keep.add(t.id);
    for (const [i, m] of windowMonths.entries()) {
      const rot = students.slice(k, (k += rotatingFor(sc.rotatingPerMonth, i)));
      for (const t of rows) if (rot.includes(t.student_id) && monthKey(t.due_date) === m) keep.add(t.id);
    }
  }

  const paid = (id, amount, due, discount = 0) => {
    const pay = payFor(id);
    const late = pay.next() < (p.latePayment?.share ?? 0);
    if (late) {
      const days = pay.int(p.latePayment.minDays, p.latePayment.maxDays);
      const d = addDays(due, days);
      if (d < today) {
        const pen = latePenalty(amount, days);
        return { status: "paid", paid_date: d, penalty_amount: pen, final_amount: round2(amount - discount + pen), payment_method: pay.pick(TUITION_METHODS) };
      }
    }
    return { status: "paid", paid_date: addDays(due, -pay.int(0, 4)), penalty_amount: 0, final_amount: round2(amount - discount), payment_method: pay.pick(TUITION_METHODS) };
  };

  const tuitionUpdates = open
    .filter((t) => !keep.has(t.id))
    .map((t) => ({ id: t.id, from: t.status, ...paid(t.id, Number(t.amount), t.due_date, Number(t.discount_applied || 0)) }));
  // as que ficam em aberto e ainda estão "pending" passam a "overdue" (nada pendente com vencimento passado)
  const promotions = open.filter((t) => keep.has(t.id) && t.status === "pending").map((t) => ({ id: t.id, from: "pending", status: "overdue" }));
  const keepExp = new Set(p.keepOpen?.expenses ?? []);
  const expenseUpdates = current.expenses
    .filter((e) => (e.status === "pending" || e.status === "overdue") && e.due_date < today && e.due_date >= p.resolveFrom && !keepExp.has(e.id))
    .map((e) => { const pay = payFor(e.id); return { id: e.id, from: e.status, status: "paid", paid_date: addDays(e.due_date, -pay.int(0, 3)), payment_method: pay.pick(EXPENSE_METHODS) }; });
  const keepSvc = new Set(p.keepOpen?.serviceCharges ?? []);
  const chargeUpdates = current.service_charges
    .filter((c) => (c.status === "pending" || c.status === "overdue") && c.due_date < today && c.due_date >= p.resolveFrom && !keepSvc.has(c.id))
    .map((c) => { const pay = payFor(c.id); return { id: c.id, from: c.status, status: "paid", paid_date: addDays(c.due_date, -pay.int(0, 3)), payment_method: pay.pick(TUITION_METHODS) }; });

  // estado depois da atualização, para os números esperados
  const byId = new Map(tuitionUpdates.map((u) => [u.id, u]));
  const after = {
    ...current,
    tuitions: current.tuitions.map((t) => {
      const u = byId.get(t.id);
      const promoted = !u && t.status === "pending" && t.due_date < today ? { status: "overdue" } : {};
      return u ? { ...t, ...u, from: undefined } : { ...t, ...promoted };
    }),
    service_charges: current.service_charges.map((c) => ({ ...c, ...(chargeUpdates.find((u) => u.id === c.id) ?? {}) })),
  };
  const profileClasses = current.classes.map((c) => ({ key: p.classes[c.id]?.key ?? c.name, name: c.name, expectedStatus: p.classes[c.id]?.expectedStatus ?? null }));
  const expected = expectations(after, { classes: profileClasses }, { today, windowEnd });
  return { updates: { tuitions: tuitionUpdates, promotions, expenses: expenseUpdates, service_charges: chargeUpdates }, expected, meta: { today, windowEnd, windowMonths } };
}
