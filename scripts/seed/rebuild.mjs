// Modo "rebuild": monta do zero os dados operacionais de uma escola de teste a partir de um perfil (JSON local).
// Tudo é determinístico: mesma semente + mesmo perfil + mesma data = mesmo conjunto, com os mesmos ids.
import {
  rng, seedOf, seedUuid, ymd, addDays, addMonths, addMonthsToDate, monthKey, monthLabel, dueDates, round2,
  contractFinal, latePenalty, rollingWindow, monthWindow, delinquencyRate, classStatus, asStored, rotatingFor,
} from "./core.mjs";

const FIRST = ["Ana", "Bruno", "Carla", "Davi", "Eduarda", "Felipe", "Gabriela", "Heitor", "Isabela", "João", "Laura",
  "Lucas", "Mariana", "Miguel", "Nicole", "Otávio", "Pedro", "Rafaela", "Samuel", "Sofia", "Theo", "Valentina", "Vinícius",
  "Yasmin", "Arthur", "Beatriz", "Caio", "Helena", "Igor", "Lívia", "Matheus", "Manuela", "Enzo", "Alice", "Gustavo", "Lara"];
const LAST = ["Almeida", "Barbosa", "Cardoso", "Carvalho", "Costa", "Dias", "Ferreira", "Gomes", "Lima", "Martins",
  "Melo", "Moreira", "Nascimento", "Oliveira", "Pereira", "Ribeiro", "Rocha", "Santos", "Silva", "Souza", "Teixeira", "Vieira"];
const SPECIALTIES = ["Pedagogia", "Matemática", "Língua Portuguesa", "Ciências", "História", "Geografia", "Inglês", "Artes",
  "Educação Física", "Física", "Química", "Biologia"];
export const TUITION_METHODS = ["PIX", "Boleto", "Cartão de Crédito", "Cartão de Débito", "Transferência", "Dinheiro"];
export const EXPENSE_METHODS = ["PIX", "Dinheiro", "Cartão de Débito", "Cartão de Crédito"];

const personName = (r) => `${r.pick(FIRST)} ${r.pick(LAST)} ${r.pick(LAST)}`;

/**
 * @param {object} p perfil (ver README.md)
 * @param {{ today: string }} opts data de referência em São Paulo, 'YYYY-MM-DD'
 */
export function buildRebuild(p, { today }) {
  const S = p.schoolId;
  const seed = String(p.seed);
  const id = (...k) => seedUuid(seed, S, ...k);
  const r = rng(seedOf(seed, S, "main"));
  const yStart = p.year.start;
  const yEnd = p.year.end;
  const windowEnd = monthKey(addDays(today, -1)); // último mês com vencimentos já passados
  const windowMonths = [addMonths(windowEnd, -2), addMonths(windowEnd, -1), windowEnd];
  const ds = {
    teachers: [], classes: [], class_teachers: [], students: [], enrollments: [], contracts: [], tuitions: [],
    renegotiations: [], renewal_decisions: [], school_services: [], student_services: [], service_charges: [],
    expense_categories: [], recurring_expenses: [], expenses: [],
  };
  const classByKey = new Map();

  // ------------------------------------------------------------ turmas
  for (const c of p.classes) {
    const row = {
      id: id("class", c.key), school_id: S, name: c.name, grade: c.grade ?? null, level: c.level ?? "",
      max_capacity: c.capacity ?? null, monthly_fee: c.fee, monthly_fee_integral: c.feeIntegral ?? null,
      color: c.color ?? null, description: null,
    };
    ds.classes.push(row);
    classByKey.set(c.key, { ...c, id: row.id });
  }

  // ------------------------------------------------------------ professores e vínculos
  const tr = rng(seedOf(seed, S, "teachers"));
  p.teachers.forEach((t, i) => {
    const tid = id("teacher", i);
    ds.teachers.push({
      id: tid, school_id: S, full_name: personName(tr), email: `professor-${String(i + 1).padStart(2, "0")}@seed.invalid`,
      phone: null, specialization: tr.pick(SPECIALTIES), status: t.status ?? "active",
      salary: t.salary ?? round2(tr.int(p.salary.min / 50, p.salary.max / 50) * 50),
    });
    for (const k of t.classes ?? [])
      ds.class_teachers.push({ id: id("class_teacher", i, k), school_id: S, class_id: classByKey.get(k).id, teacher_id: tid, weekly_hours: null });
  });

  // ------------------------------------------------------------ alunos, matrículas e contratos
  const pay = rng(seedOf(seed, S, "payments"));
  let studentSeq = 0;
  const newStudent = (cls, status) => {
    const n = studentSeq++;
    const sr = rng(seedOf(seed, S, "student", n));
    const [by0, by1] = cls.birthYears ?? [2015, 2016];
    const st = {
      id: id("student", n), school_id: S, full_name: personName(sr), name: null,
      birth_date: ymd(sr.int(by0, by1), sr.int(1, 12), sr.int(1, 28)), email: null, phone: null, guardian_contact: null,
      enrollment_date: yStart, status,
    };
    st.name = st.full_name;
    ds.students.push(st);
    ds.enrollments.push({ id: id("enrollment", n), student_id: st.id, class_id: cls.id, enrolled_at: `${yStart}T12:00:00Z` });
    return st;
  };
  const newContract = (st, cls, { period, discount, status, start, end, dueDay, renewedFrom = null, key }) => {
    const monthly = period === "integral" ? cls.feeIntegral : cls.fee;
    const c = {
      id: id("contract", key ?? st.id), school_id: S, student_id: st.id, class_id: cls.id, monthly_amount: monthly,
      discount, final_amount: contractFinal(monthly, discount), start_date: start, end_date: end, status, due_day: dueDay,
      period, renewed_from_id: renewedFrom,
    };
    ds.contracts.push(c);
    return c;
  };

  // perfil global de descontos: distribuídos entre alunos regulares (não bolsistas) de forma determinística
  const regular = []; // { st, cls, contract, integral }
  const scholarships = [];
  const plan = new Map(); // class key -> { regular: [], all active ids }
  for (const cls of classByKey.values()) {
    const cr = rng(seedOf(seed, S, "class", cls.key));
    const info = { regular: [], suspended: [], noContract: [], scholarship: [], activeIds: [] };
    plan.set(cls.key, info);
    const nSch = cls.scholarships ?? 0;
    const nNo = cls.withoutContract ?? 0;
    const nSus = cls.suspended ?? 0;
    for (let i = 0; i < cls.active; i++) {
      const st = newStudent(cls, "active");
      info.activeIds.push(st.id);
      const kind = i < nSch ? "scholarship" : i < nSch + nNo ? "noContract" : i < nSch + nNo + nSus ? "suspended" : "regular";
      if (kind === "noContract") { info.noContract.push(st); continue; }
      const integral = !!cls.feeIntegral && kind === "regular" && cr.next() < (cls.integralShare ?? 0);
      const dueDay = cr.pick(p.dueDays);
      const contract = newContract(st, cls, {
        period: integral ? "integral" : "meio_periodo", discount: kind === "scholarship" ? 100 : 0,
        status: kind === "suspended" ? "suspended" : "active", start: yStart, end: yEnd, dueDay,
      });
      const entry = { st, cls, contract, integral };
      if (kind === "scholarship") { info.scholarship.push(entry); scholarships.push(entry); }
      else if (kind === "suspended") info.suspended.push(entry);
      else { info.regular.push(entry); regular.push(entry); }
    }
  }

  // descontos parciais
  const disc = rng(seedOf(seed, S, "discounts"));
  const discountable = disc.shuffle(regular.filter((e) => !(classByKey.get(e.cls.key).protectFromDiscount)));
  const discounted = new Set();
  for (let i = 0; i < Math.min(p.discounts.count, discountable.length); i++) {
    const e = discountable[i];
    e.contract.discount = p.discounts.values[i % p.discounts.values.length];
    e.contract.final_amount = contractFinal(e.contract.monthly_amount, e.contract.discount);
    discounted.add(e.st.id);
  }

  // conjuntos de inadimplência por turma (preferência: valor cheio de meio período, para a taxa ficar no alvo)
  const unpaid = new Map(); // tuition key `${studentId}|${month}` -> true
  const avoid = new Set(); // alunos com cenário de atraso: fora de antecipação, renegociação e rematrícula
  for (const cls of classByKey.values()) {
    const info = plan.get(cls.key);
    const ur = rng(seedOf(seed, S, "unpaid", cls.key));
    const pool = [
      ...ur.shuffle(info.regular.filter((e) => !discounted.has(e.st.id) && !e.integral)),
      ...ur.shuffle(info.regular.filter((e) => discounted.has(e.st.id) || e.integral)),
    ];
    let k = 0;
    const chronic = pool.slice(k, (k += cls.scenario?.chronic ?? 0));
    for (const e of chronic) { avoid.add(e.st.id); for (const m of windowMonths) unpaid.set(`${e.st.id}|${m}`, true); }
    for (const [i, m] of windowMonths.entries()) {
      const rot = pool.slice(k, (k += rotatingFor(cls.scenario?.rotatingPerMonth, i)));
      for (const e of rot) { avoid.add(e.st.id); unpaid.set(`${e.st.id}|${m}`, true); }
    }
    if (k > pool.length) throw new Error(`turma ${cls.key}: alunos insuficientes para o cenário de atraso`);
  }

  // renegociações: um aluno por turma listada, meses vencidos viram parcelas
  const renegByStudent = new Map();
  const rr = rng(seedOf(seed, S, "renegotiations"));
  for (const key of p.renegotiations?.classes ?? []) {
    const cand = rr.shuffle(plan.get(key).regular.filter((e) => !avoid.has(e.st.id)));
    const e = cand[0];
    avoid.add(e.st.id);
    renegByStudent.set(e.st.id, { entry: e, rid: id("renegotiation", e.st.id) });
  }

  // ------------------------------------------------------------ mensalidades
  const methodFor = (rr2) => rr2.pick(TUITION_METHODS);
  const pushTuition = (c, due, extra) => {
    ds.tuitions.push({
      id: id("tuition", c.id, due), school_id: S, student_id: c.student_id, contract_id: c.id, amount: c.final_amount,
      due_date: due, description: `Mensalidade ${monthLabel(monthKey(due))}`, category: "mensalidade",
      discount_applied: 0, penalty_amount: 0, final_amount: null, paid_date: null, payment_method: null,
      renegotiation_id: null, ...extra,
    });
  };
  const paidRow = (amount, due, late) => {
    if (late) {
      const days = pay.int(p.latePayment.minDays, p.latePayment.maxDays);
      const paidDate = addDays(due, days);
      if (paidDate < today) {
        const pen = latePenalty(amount, days);
        return { status: "paid", paid_date: paidDate, penalty_amount: pen, final_amount: round2(amount + pen), payment_method: methodFor(pay) };
      }
    }
    return { status: "paid", paid_date: addDays(due, -pay.int(0, 4)), final_amount: amount, payment_method: methodFor(pay) };
  };

  for (const e of [...regular, ...scholarships, ...[...plan.values()].flatMap((i) => i.suspended)]) {
    const c = e.contract;
    const reneg = renegByStudent.get(e.st.id);
    for (const due of dueDates(c.start_date, c.end_date, c.due_day)) {
      const m = monthKey(due);
      if (c.final_amount === 0) { pushTuition(c, due, { status: "scholarship", amount: 0 }); continue; }
      if (c.status === "suspended" && due >= p.suspendedFrom) { pushTuition(c, due, { status: "cancelled" }); continue; }
      if (reneg && p.renegotiations.months.includes(m)) {
        pushTuition(c, due, { status: "cancelled", renegotiation_id: reneg.rid });
        continue;
      }
      if (due >= today) { pushTuition(c, due, { status: "pending" }); continue; }
      if (unpaid.has(`${e.st.id}|${m}`)) { pushTuition(c, due, { status: "overdue" }); continue; }
      pushTuition(c, due, paidRow(c.final_amount, due, pay.next() < p.latePayment.share));
    }
  }

  // parcelas das renegociações (mesma forma do RPC renegotiate_tuitions)
  for (const { entry, rid } of renegByStudent.values()) {
    const orig = ds.tuitions.filter((t) => t.renegotiation_id === rid && t.status === "cancelled");
    const original = round2(orig.reduce((s, t) => s + t.amount, 0));
    const n = p.renegotiations.installments;
    const inst = round2(original / n);
    ds.renegotiations.push({
      id: rid, school_id: S, student_id: entry.st.id, original_amount: original, new_installment_amount: inst,
      installments: n, total_renegotiated: round2(inst * n), first_due_date: p.renegotiations.firstDue,
      notes: "Renegociação de mensalidades em atraso", created_by: null, created_at: `${p.renegotiations.createdAt}T15:00:00Z`,
    });
    for (let i = 0; i < n; i++) {
      const due = addMonthsToDate(p.renegotiations.firstDue, i);
      const base = {
        id: id("installment", rid, i), school_id: S, student_id: entry.st.id, contract_id: entry.contract.id, amount: inst,
        final_amount: inst, due_date: due, description: `Parcela renegociada ${i + 1}/${n}`, category: "tuition",
        discount_applied: 0, penalty_amount: 0, renegotiation_id: rid, paid_date: null, payment_method: null,
      };
      ds.tuitions.push(due >= today ? { ...base, status: "pending" } : { ...base, status: "paid", paid_date: addDays(due, -pay.int(0, 3)), payment_method: methodFor(pay) });
    }
  }

  // alunos inativos com histórico (contrato cancelado no meio do ano, histórico pago)
  const ir = rng(seedOf(seed, S, "inactive"));
  for (const [key, count] of Object.entries(p.inactive.byClass)) {
    const cls = classByKey.get(key);
    for (let i = 0; i < count; i++) {
      const st = newStudent(cls, "inactive");
      const c = newContract(st, cls, { period: "meio_periodo", discount: 0, status: "cancelled", start: yStart, end: p.inactive.endDate, dueDay: ir.pick(p.dueDays) });
      for (const due of dueDates(c.start_date, c.end_date, c.due_day))
        pushTuition(c, due, due >= today ? { status: "cancelled" } : paidRow(c.final_amount, due, ir.next() < p.latePayment.share));
    }
  }

  // pagamentos adiantados do primeiro mês ainda não vencido
  const nextDueMonth = monthKey(ds.tuitions.filter((t) => t.status === "pending" && t.category === "mensalidade").map((t) => t.due_date).sort()[0] ?? today);
  const er = rng(seedOf(seed, S, "early"));
  const earlyCand = er.shuffle(ds.tuitions.filter((t) => t.status === "pending" && t.category === "mensalidade" && monthKey(t.due_date) === nextDueMonth && !avoid.has(t.student_id)));
  const { beforeToday = 0, onToday = 0, from } = p.earlyPayments ?? {};
  earlyCand.slice(0, beforeToday + onToday).forEach((t, i) => {
    const span = Math.max(0, (Date.parse(today) - Date.parse(from)) / 86400000 - 1);
    t.status = "paid";
    t.paid_date = i < beforeToday ? addDays(from, er.int(0, span)) : today;
    t.final_amount = t.amount;
    t.payment_method = methodFor(er);
  });

  // ------------------------------------------------------------ rematrícula do ano seguinte
  const rn = rng(seedOf(seed, S, "renewals"));
  const renewable = rn.shuffle(regular.filter((e) => !avoid.has(e.st.id) && e.contract.end_date === yEnd));
  const R = p.renewals;
  let ri = 0;
  for (let i = 0; i < R.renewed; i++, ri++) {
    const e = renewable[ri];
    const c = newContract(e.st, e.cls, {
      period: e.contract.period, discount: e.contract.discount, status: "active", start: p.nextYear.start, end: p.nextYear.end,
      dueDay: e.contract.due_day, renewedFrom: e.contract.id, key: `${e.st.id}|next`,
    });
    for (const due of dueDates(c.start_date, c.end_date, c.due_day)) pushTuition(c, due, { status: "pending" });
    ds.renewal_decisions.push({ id: id("decision", e.contract.id), school_id: S, contract_id: e.contract.id, status: "will_renew", reason: null, note: null });
  }
  const decide = (n, status, reasons) => {
    for (let i = 0; i < n; i++, ri++) {
      const e = renewable[ri];
      ds.renewal_decisions.push({ id: id("decision", e.contract.id), school_id: S, contract_id: e.contract.id, status, reason: reasons ? reasons[i % reasons.length] : null, note: null });
    }
  };
  decide(R.willRenew, "will_renew");
  decide(R.willNotRenew, "will_not_renew", R.reasons);
  decide(R.contacted, "contacted");
  if (ri > renewable.length) throw new Error("contratos insuficientes para o cenário de rematrícula");

  // ------------------------------------------------------------ serviços
  const sv = rng(seedOf(seed, S, "services"));
  const activeStudents = ds.students.filter((s) => s.status === "active");
  const chronicByClass = (key) => plan.get(key).regular.filter((e) => windowMonths.every((m) => unpaid.has(`${e.st.id}|${m}`))).map((e) => e.st.id);
  const overdueTargets = new Set(p.serviceOverdue ? chronicByClass(p.serviceOverdue.classKey) : []);
  for (const svc of p.services) {
    const sid = id("service", svc.name);
    ds.school_services.push({ id: sid, school_id: S, name: svc.name, price: svc.price, active: true, type: svc.type, default_installments: svc.installments ?? null });
    const subs = svc.includeOverdueTargets ? [...overdueTargets] : [];
    for (const st of sv.shuffle(activeStudents)) { if (subs.length >= svc.subscribers) break; if (!subs.includes(st.id)) subs.push(st.id); }
    for (const studentId of subs) {
      const ssid = id("student_service", sid, studentId);
      const start = svc.start;
      const months = svc.type === "mensal" ? null : svc.type === "anual_parcelado" ? svc.installments : 1;
      ds.student_services.push({
        id: ssid, school_id: S, student_id: studentId, service_id: sid, price: svc.price, due_day: svc.dueDay, start_date: start,
        end_date: svc.type === "mensal" ? yEnd : null, active: true, installments: svc.type === "anual_parcelado" ? svc.installments : null,
      });
      const amount = svc.type === "anual_parcelado" ? round2(svc.price / svc.installments) : svc.price;
      let dues = dueDates(start, yEnd, svc.dueDay);
      if (months) dues = dues.slice(0, months);
      dues.forEach((due, i) => {
        const base = {
          id: id("charge", ssid, due), school_id: S, student_service_id: ssid, service_id: sid, student_id: studentId,
          description: svc.type === "anual_parcelado" ? `${svc.name} ${i + 1}/${svc.installments}` : `${svc.name} ${monthLabel(monthKey(due))}`,
          amount, due_date: due, paid_date: null, payment_method: null,
        };
        ds.service_charges.push(due >= today ? { ...base, status: "pending" } : { ...base, status: "paid", paid_date: addDays(due, -sv.int(0, 3)), payment_method: sv.pick(TUITION_METHODS) });
      });
    }
  }
  if (p.serviceOverdue) {
    const cand = ds.service_charges.filter((c) => overdueTargets.has(c.student_id) && c.status === "paid" && windowMonths.slice(1).includes(monthKey(c.due_date)));
    cand.sort((a, b) => (a.id < b.id ? -1 : 1)).slice(0, p.serviceOverdue.count).forEach((c) => Object.assign(c, { status: "overdue", paid_date: null, payment_method: null }));
  }

  // ------------------------------------------------------------ despesas
  for (const cat of p.expenses.newCategories ?? [])
    ds.expense_categories.push({ id: id("category", cat.name), school_id: S, name: cat.name, color: cat.color ?? "#64748b", is_fixed_cost: !!cat.fixed, allocation_method: cat.allocation });
  const xr = rng(seedOf(seed, S, "expenses"));
  const overdueRec = new Set(p.expenses.overdueInLastMonth ?? []);
  for (const rec of p.expenses.recurring) {
    const rid = id("recurring", rec.description);
    const classId = rec.classKey ? classByKey.get(rec.classKey).id : null;
    ds.recurring_expenses.push({ id: rid, school_id: S, category_name: rec.category, class_id: classId, description: rec.description, amount: rec.amount, due_day: rec.dueDay, start_date: yStart, end_date: null, active: true });
    for (const due of dueDates(yStart, yEnd, rec.dueDay)) {
      const amount = rec.variation ? round2(rec.amount * (1 + (xr.next() * 2 - 1) * rec.variation)) : rec.amount;
      const base = { id: id("expense", rid, due), school_id: S, category_name: rec.category, recurring_expense_id: rid, class_id: classId, description: rec.description, amount, due_date: due, notes: null };
      if (due >= today) ds.expenses.push({ ...base, status: "pending", paid_date: null, payment_method: null });
      else if (overdueRec.has(rec.description) && monthKey(due) === windowEnd) ds.expenses.push({ ...base, status: "overdue", paid_date: null, payment_method: null });
      else ds.expenses.push({ ...base, status: "paid", paid_date: addDays(due, -xr.int(0, 3)), payment_method: xr.pick(EXPENSE_METHODS) });
    }
  }
  for (const one of p.expenses.oneOff ?? []) {
    const base = { id: id("expense-one", one.description, one.date), school_id: S, category_name: one.category, recurring_expense_id: null, class_id: one.classKey ? classByKey.get(one.classKey).id : null, description: one.description, amount: one.amount, due_date: one.date, notes: null };
    ds.expenses.push(one.date >= today ? { ...base, status: "pending", paid_date: null, payment_method: null } : { ...base, status: "paid", paid_date: one.date, payment_method: xr.pick(EXPENSE_METHODS) });
  }

  return { dataset: ds, expected: expectations(ds, p, { today, windowEnd }), meta: { today, windowEnd, windowMonths } };
}

/** Números esperados por turma e da escola, calculados com as mesmas regras do card e do Dashboard. */
export function expectations(ds, p, { today, windowEnd }) {
  const months = [windowEnd, monthKey(today)].filter((m, i, a) => a.indexOf(m) === i);
  const stored = ds.tuitions.map(asStored);
  const contractClass = new Map(ds.contracts.map((c) => [c.id, c.class_id]));
  const activeIds = new Set(ds.students.filter((s) => s.status === "active").map((s) => s.id));
  const perClass = ds.classes.map((cls) => {
    const key = p.classes?.find((c) => c.name === cls.name)?.key ?? cls.name;
    const active = ds.enrollments.filter((e) => e.class_id === cls.id && activeIds.has(e.student_id)).length;
    const occ = cls.max_capacity ? (active / cls.max_capacity) * 100 : null;
    const rows = stored.filter((t) => contractClass.get(t.contract_id) === cls.id);
    const byMonth = {};
    for (const m of months) {
      const [y, mo] = m.split("-").map(Number);
      const start = `${m}-01`;
      const end = ymd(y, mo, new Date(Date.UTC(y, mo, 0)).getUTCDate());
      const inForce = ds.contracts.filter((c) => c.class_id === cls.id && c.status === "active" && activeIds.has(c.student_id) && c.start_date <= end && c.end_date >= start).length;
      const rate = delinquencyRate(rows, rollingWindow(m), today);
      byMonth[m] = { contractsInForce: inForce, rate3m: rate === null ? null : round2(rate), status: classStatus(occ, rate) };
    }
    const enrolledActive = ds.enrollments.filter((e) => e.class_id === cls.id && activeIds.has(e.student_id)).map((e) => e.student_id);
    const withContract = new Set(ds.contracts.filter((c) => c.class_id === cls.id && c.status === "active" && c.start_date <= today && c.end_date >= today).map((c) => c.student_id));
    return {
      key, class_id: cls.id, name: cls.name, capacity: cls.max_capacity, active, occupancy: occ === null ? null : round2(occ),
      withoutContract: enrolledActive.filter((s) => !withContract.has(s)).length,
      tuitions: rows.length, tuitionsAmount: round2(rows.reduce((s, t) => s + Number(t.amount), 0)),
      months: byMonth, expectedStatus: p.classes?.find((c) => c.name === cls.name)?.expectedStatus ?? null,
    };
  });
  const school = {};
  for (const m of months) {
    const inMonth = (d) => d && monthKey(d) === m;
    const received = round2(
      stored.filter((t) => t.status === "paid" && inMonth(t.paid_date)).reduce((s, t) => s + Number(t.final_amount ?? t.amount), 0) +
        (ds.service_charges ?? []).filter((c) => c.status === "paid" && inMonth(c.paid_date)).reduce((s, c) => s + Number(c.amount), 0),
    );
    const month = delinquencyRate(stored, monthWindow(m), today);
    const r3 = delinquencyRate(stored, rollingWindow(m), today);
    school[m] = { received, delinquencyMonth: month === null ? null : round2(month), delinquency3m: r3 === null ? null : round2(r3) };
  }
  return { perClass, school, months };
}
