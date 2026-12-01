// Monta o SQL de uma execução do seed. Tudo vai num único envio ao `supabase db query --linked`, que roda as
// instruções numa transação implícita: qualquer erro desfaz tudo. Dry-run termina com um RAISE que carrega o
// relatório (e desfaz a carga); --apply termina com um SELECT do relatório (e efetiva).
import { OCCUPANCY_CUTS as O, DEFAULT_RATE_CUTS as D } from "./core.mjs";

const TAG = "$seedjson$";
const lit = (v) => (v === null || v === undefined ? "null" : `'${String(v).replace(/'/g, "''")}'`);
const json = (v) => {
  const s = JSON.stringify(v);
  if (s.includes(TAG)) throw new Error("dado contém o delimitador do SQL");
  return `${TAG}${s}${TAG}::jsonb`;
};

/** Tabelas com school_id cujas linhas de OUTRAS escolas não podem mudar (checksum antes e depois). */
export const CHECKSUM_TABLES = [
  "audit_logs", "class_teachers", "classes", "contracts", "debug_reports", "email_outbox", "expense_categories", "expenses",
  "invitations", "notification_preferences", "notification_settings", "notifications", "profiles", "recurring_expenses",
  "renegotiations", "renewal_decisions", "school_services", "service_charges", "student_services", "students", "teachers", "tuitions",
];

function checksumSelect(S) {
  // class_teachers tem linhas antigas com school_id nulo: a escola também é identificada pela turma e pelo professor
  const extra = {
    class_teachers: ` and not exists (select 1 from public.classes c where c.id = x.class_id and c.school_id = ${lit(S)}) and not exists (select 1 from public.teachers t where t.id = x.teacher_id and t.school_id = ${lit(S)})`,
  };
  const parts = CHECKSUM_TABLES.map(
    (t) => `select '${t}' t, count(*) n, md5(coalesce(string_agg(x::text, '|' order by x.id), '')) h from public.${t} x where x.school_id is distinct from ${lit(S)}${extra[t] ?? ""}`,
  );
  parts.push(`select 'enrollments' t, count(*) n, md5(coalesce(string_agg(x::text, '|' order by x.id), '')) h from public.enrollments x where not exists (select 1 from public.students s where s.id = x.student_id and s.school_id = ${lit(S)}) and not exists (select 1 from public.classes c where c.id = x.class_id and c.school_id = ${lit(S)})`);
  parts.push(`select 'schools' t, count(*) n, md5(coalesce(string_agg(x::text, '|' order by x.id), '')) h from public.schools x`);
  parts.push(`select 'user_roles' t, count(*) n, md5(coalesce(string_agg(x::text, '|' order by x.id), '')) h from public.user_roles x`);
  return parts.join("\nunion all ");
}

export function header({ schoolId: S, schoolName, apply, today }) {
  return `-- seed: ${apply ? "APPLY" : "DRY-RUN"} | escola ${S} | hoje ${today}
create temp table seed_report (k text primary key, v jsonb) on commit drop;
do $$ declare n text; e boolean; begin
  select name, email_enabled into n, e from public.schools where id = ${lit(S)};
  if n is null then raise exception 'SEED_GUARD escola % não existe', ${lit(S)}; end if;
  if n <> ${lit(schoolName)} then raise exception 'SEED_GUARD a escola % não confere com a lista do seed', ${lit(S)}; end if;
  if e then
    ${apply ? "raise exception 'SEED_GUARD e-mail ligado na escola: desligue antes de aplicar';" : "insert into seed_report values ('bloqueio_apply', to_jsonb('email_enabled = true: o --apply seria recusado'::text));"}
  end if;
end $$;
select set_config('app.audit_source', 'import', true);
create temp table seed_cs_before on commit drop as ${checksumSelect(S)};
`;
}

/** Apaga os dados operacionais da escola, na ordem das FKs. Preserva escola, usuários, convites, categorias e auditoria. */
export function deleteOperational(S) {
  const s = lit(S);
  return `delete from public.renewal_decisions where school_id = ${s};
delete from public.notifications where school_id = ${s};
delete from public.email_outbox where school_id = ${s};
delete from public.service_charges where school_id = ${s};
delete from public.student_services where school_id = ${s};
delete from public.school_services where school_id = ${s};
delete from public.tuitions where school_id = ${s};
delete from public.renegotiations where school_id = ${s};
delete from public.contracts where school_id = ${s};
delete from public.enrollments where student_id in (select id from public.students where school_id = ${s}) or class_id in (select id from public.classes where school_id = ${s});
delete from public.class_teachers where school_id = ${s} or class_id in (select id from public.classes where school_id = ${s}) or teacher_id in (select id from public.teachers where school_id = ${s});
delete from public.expenses where school_id = ${s};
delete from public.recurring_expenses where school_id = ${s};
delete from public.students where school_id = ${s};
delete from public.teachers where school_id = ${s};
delete from public.classes where school_id = ${s};
`;
}

function insert(table, rows, cols) {
  if (!rows.length) return "";
  const names = cols.map(([n]) => n);
  const defs = cols.map(([n, t]) => `${n} ${t}`).join(", ");
  return `insert into public.${table} (${names.join(", ")}) select ${names.map((n) => `r.${n}`).join(", ")} from jsonb_to_recordset(${json(rows)}) as r(${defs});\n`;
}

const catSel = (S, cols) =>
  cols.map(([n]) => (n === "category_name" ? `(select ec.id from public.expense_categories ec where ec.school_id = ${lit(S)} and ec.name = r.category_name) as category_id` : `r.${n}`)).join(", ");
const catTarget = (cols) => cols.map(([n]) => (n === "category_name" ? "category_id" : n));

export function rebuildBody(ds, { schoolId: S, today }) {
  const T = (rows, cols, table) => insert(table, rows, cols);
  const tuitions = ds.tuitions.map((t) =>
    t.status === "scholarship" ? { ...t, status: t.due_date >= today ? "pending" : "overdue", final_amount: null } : t,
  );
  const recCols = [["id", "uuid"], ["school_id", "uuid"], ["category_name", "text"], ["class_id", "uuid"], ["description", "text"], ["amount", "numeric"], ["due_day", "int"], ["start_date", "date"], ["end_date", "date"], ["active", "boolean"]];
  const expCols = [["id", "uuid"], ["school_id", "uuid"], ["category_name", "text"], ["recurring_expense_id", "uuid"], ["class_id", "uuid"], ["description", "text"], ["amount", "numeric"], ["due_date", "date"], ["paid_date", "date"], ["status", "text"], ["payment_method", "text"], ["notes", "text"]];
  const catInsert = ds.expense_categories.length
    ? `insert into public.expense_categories (id, school_id, name, color, is_fixed_cost, allocation_method) select r.id, r.school_id, r.name, r.color, r.is_fixed_cost, r.allocation_method from jsonb_to_recordset(${json(ds.expense_categories)}) as r(id uuid, school_id uuid, name text, color text, is_fixed_cost boolean, allocation_method text) where not exists (select 1 from public.expense_categories ec where ec.school_id = r.school_id and ec.name = r.name);\n`
    : "";
  return [
    deleteOperational(S),
    T(ds.teachers, [["id", "uuid"], ["school_id", "uuid"], ["full_name", "text"], ["email", "text"], ["phone", "text"], ["specialization", "text"], ["salary", "numeric"], ["status", "text"]], "teachers"),
    T(ds.classes, [["id", "uuid"], ["school_id", "uuid"], ["name", "text"], ["grade", "text"], ["level", "text"], ["max_capacity", "int"], ["monthly_fee", "numeric"], ["monthly_fee_integral", "numeric"], ["color", "text"], ["description", "text"]], "classes"),
    T(ds.class_teachers, [["id", "uuid"], ["school_id", "uuid"], ["class_id", "uuid"], ["teacher_id", "uuid"], ["weekly_hours", "numeric"]], "class_teachers"),
    T(ds.students, [["id", "uuid"], ["school_id", "uuid"], ["full_name", "text"], ["name", "text"], ["birth_date", "date"], ["email", "text"], ["phone", "text"], ["guardian_contact", "text"], ["enrollment_date", "date"], ["status", "text"]], "students"),
    T(ds.enrollments, [["id", "uuid"], ["student_id", "uuid"], ["class_id", "uuid"], ["enrolled_at", "timestamptz"]], "enrollments"),
    // contratos: final_amount é coluna gerada no banco, nunca gravada
    T(ds.contracts.filter((c) => !c.renewed_from_id), [["id", "uuid"], ["school_id", "uuid"], ["student_id", "uuid"], ["class_id", "uuid"], ["monthly_amount", "numeric"], ["discount", "numeric"], ["start_date", "date"], ["end_date", "date"], ["status", "text"], ["due_day", "int"], ["period", "text"], ["renewed_from_id", "uuid"]], "contracts"),
    T(ds.contracts.filter((c) => c.renewed_from_id), [["id", "uuid"], ["school_id", "uuid"], ["student_id", "uuid"], ["class_id", "uuid"], ["monthly_amount", "numeric"], ["discount", "numeric"], ["start_date", "date"], ["end_date", "date"], ["status", "text"], ["due_day", "int"], ["period", "text"], ["renewed_from_id", "uuid"]], "contracts"),
    T(ds.renegotiations, [["id", "uuid"], ["school_id", "uuid"], ["student_id", "uuid"], ["original_amount", "numeric"], ["new_installment_amount", "numeric"], ["installments", "int"], ["total_renegotiated", "numeric"], ["first_due_date", "date"], ["notes", "text"], ["created_at", "timestamptz"]], "renegotiations"),
    T(tuitions, [["id", "uuid"], ["school_id", "uuid"], ["student_id", "uuid"], ["contract_id", "uuid"], ["amount", "numeric"], ["due_date", "date"], ["description", "text"], ["category", "text"], ["discount_applied", "numeric"], ["penalty_amount", "numeric"], ["final_amount", "numeric"], ["paid_date", "date"], ["payment_method", "text"], ["status", "text"], ["renegotiation_id", "uuid"]], "tuitions"),
    T(ds.renewal_decisions, [["id", "uuid"], ["school_id", "uuid"], ["contract_id", "uuid"], ["status", "text"], ["reason", "text"], ["note", "text"]], "renewal_decisions"),
    T(ds.school_services, [["id", "uuid"], ["school_id", "uuid"], ["name", "text"], ["price", "numeric"], ["active", "boolean"], ["type", "text"], ["default_installments", "int"]], "school_services"),
    T(ds.student_services, [["id", "uuid"], ["school_id", "uuid"], ["student_id", "uuid"], ["service_id", "uuid"], ["price", "numeric"], ["due_day", "int"], ["start_date", "date"], ["end_date", "date"], ["active", "boolean"], ["installments", "int"]], "student_services"),
    T(ds.service_charges, [["id", "uuid"], ["school_id", "uuid"], ["student_service_id", "uuid"], ["service_id", "uuid"], ["student_id", "uuid"], ["description", "text"], ["amount", "numeric"], ["due_date", "date"], ["paid_date", "date"], ["status", "text"], ["payment_method", "text"]], "service_charges"),
    catInsert,
    ds.recurring_expenses.length ? `insert into public.recurring_expenses (${catTarget(recCols).join(", ")}) select ${catSel(S, recCols)} from jsonb_to_recordset(${json(ds.recurring_expenses)}) as r(${recCols.map(([n, t]) => `${n} ${t}`).join(", ")});\n` : "",
    ds.expenses.length ? `insert into public.expenses (${catTarget(expCols).join(", ")}) select ${catSel(S, expCols)} from jsonb_to_recordset(${json(ds.expenses)}) as r(${expCols.map(([n, t]) => `${n} ${t}`).join(", ")});\n` : "",
  ].join("");
}

/** Modo update: cada UPDATE confere o status de origem; se alguma linha mudou desde a leitura, aborta. */
export function updateBody(u, { schoolId: S }) {
  const s = lit(S);
  const guarded = (table, rows, setSql, cols) =>
    rows.length
      ? `do $$ declare n int; begin
  update public.${table} x set ${setSql} from jsonb_to_recordset(${json(rows)}) as r(${cols})
   where x.id = r.id and x.school_id = ${s} and x.status = r."from";
  get diagnostics n = row_count;
  if n <> ${rows.length} then raise exception 'SEED_CHECK_FAILED ${table}: % de ${rows.length} linhas atualizadas (alguma mudou desde a leitura)', n; end if;
end $$;\n`
      : "";
  return [
    guarded("tuitions", u.tuitions, "status = r.status, paid_date = r.paid_date, final_amount = r.final_amount, penalty_amount = r.penalty_amount, payment_method = r.payment_method",
      `id uuid, "from" text, status text, paid_date date, final_amount numeric, penalty_amount numeric, payment_method text`),
    guarded("tuitions", u.promotions, "status = r.status", `id uuid, "from" text, status text`),
    guarded("expenses", u.expenses, "status = r.status, paid_date = r.paid_date, payment_method = r.payment_method", `id uuid, "from" text, status text, paid_date date, payment_method text`),
    guarded("service_charges", u.service_charges, "status = r.status, paid_date = r.paid_date, payment_method = r.payment_method", `id uuid, "from" text, status text, paid_date date, payment_method text`),
  ].join("");
}

const fail = (cond, msg) => `do $$ begin if ${cond} then raise exception 'SEED_CHECK_FAILED %', ${msg}; end if; end $$;\n`;

/** Verificações pós-carga (qualquer falha aborta) e montagem do relatório. */
export function checksAndReport({ schoolId: S, today, expected, sqlBytes }) {
  const s = lit(S);
  const months = expected.months.map((m) => {
    const [y, mo] = m.split("-").map(Number);
    const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    const ws = new Date(Date.UTC(y, mo - 3, 1)).toISOString().slice(0, 10);
    return { m, ms: `${m}-01`, me: `${m}-${String(last).padStart(2, "0")}`, ws };
  });
  const params = `(values ${months.map((x) => `(${lit(x.m)}, ${lit(x.ms)}::date, ${lit(x.me)}::date, ${lit(x.ws)}::date)`).join(", ")}) as p(m, ms, me, ws)`;
  const exp = expected.perClass.flatMap((c) =>
    expected.months.map((m) => ({ class_id: c.class_id, m, status: c.months[m].status, contracts: c.months[m].contractsInForce, active: c.active, tuitions: c.tuitions, amount: c.tuitionsAmount, expected_status: c.expectedStatus })),
  );
  const tu = `select k.class_id, t.status, t.due_date, t.paid_date, t.amount, coalesce(t.final_amount, t.amount)::numeric v, t.payment_method from public.tuitions t left join public.contracts k on k.id = t.contract_id where t.school_id = ${s}`;
  const base = `status <> 'cancelled' and coalesce(payment_method, '') <> 'bolsa' and due_date < ${lit(today)}::date`;
  const lvlOcc = (x) => `case when ${x} is null then 0 when ${x} >= ${O.excellent} then 0 when ${x} >= ${O.good} then 1 when ${x} >= ${O.warning} then 2 else 3 end`;
  const lvlRate = (x) => `case when ${x} is null then 0 when ${x} < ${D.excellent} then 0 when ${x} < ${D.good} then 1 when ${x} < ${D.warning} then 2 else 3 end`;
  const calc = `create temp table seed_calc on commit drop as
with p as (select * from ${params}),
cls as (select id, name, max_capacity cap from public.classes where school_id = ${s}),
act as (select e.class_id, count(*)::numeric n from public.enrollments e join public.students st on st.id = e.student_id where st.school_id = ${s} and st.status = 'active' group by 1),
tu as (${tu}),
r as (select c.id, p.m, sum(tu.v) filter (where tu.status <> 'paid') o, sum(tu.v) d
        from cls c cross join p left join tu on tu.class_id = c.id and tu.due_date between p.ws and p.me
         and tu.status <> 'cancelled' and coalesce(tu.payment_method, '') <> 'bolsa' and tu.due_date < ${lit(today)}::date
       group by 1, 2),
k as (select c.id, p.m, count(k.id) n from cls c cross join p left join public.contracts k on k.class_id = c.id and k.status = 'active'
        and k.start_date <= p.me and k.end_date >= p.ms and exists (select 1 from public.students st where st.id = k.student_id and st.status = 'active') group by 1, 2),
tc as (select class_id, count(*) n, sum(amount) a from tu group by 1)
select c.id class_id, c.name, c.cap, coalesce(a.n, 0)::int active, r.m,
       case when c.cap > 0 then round(coalesce(a.n, 0) * 100 / c.cap, 2) end occ,
       case when r.d > 0 then round(coalesce(r.o, 0) * 100 / r.d, 2) end rate,
       case when r.d > 0 then coalesce(r.o, 0) * 100 / r.d end rate_raw,
       k.n::int contracts, coalesce(tc.n, 0)::int tuitions, coalesce(tc.a, 0) amount
  from cls c join r on r.id = c.id join k on k.id = c.id and k.m = r.m left join act a on a.class_id = c.id left join tc on tc.class_id = c.id;
alter table seed_calc add column status text;
update seed_calc set status = case when occ is null and rate is null then 'nodata'
  else (array['excellent','good','warning','critical'])[greatest(${lvlOcc("(case when cap > 0 then active * 100.0 / cap end)")}, ${lvlRate("rate_raw")}) + 1] end;
`;
  return [
    // 1. final_amount do contrato
    fail(`exists (select 1 from public.contracts where school_id = ${s} and final_amount <> round(monthly_amount * (1 - coalesce(discount, 0) / 100), 2))`, `'final_amount de contrato fora da regra'`),
    // 2. contratos ativos sobrepostos
    fail(`exists (select 1 from public.contracts c where c.school_id = ${s} and c.status = 'active' and public.contract_overlaps(c.school_id, c.student_id, c.start_date, c.end_date, c.id))`, `'contrato ativo sobreposto'`),
    // 3. bolsista nasce paga, bolsa, valor 0
    fail(`exists (select 1 from public.tuitions t join public.contracts c on c.id = t.contract_id where t.school_id = ${s} and c.final_amount = 0 and t.status <> 'cancelled' and not (t.status = 'paid' and t.payment_method = 'bolsa' and coalesce(t.final_amount, -1) = 0))`, `'mensalidade de bolsista fora da regra'`),
    // 4. nenhuma pendente com vencimento passado (data do seed e data real de São Paulo)
    fail(`exists (select 1 from public.tuitions where school_id = ${s} and status = 'pending' and due_date < least(${lit(today)}::date, (now() at time zone 'America/Sao_Paulo')::date))`, `'mensalidade pendente com vencimento passado'`),
    calc,
    `insert into seed_report select 'turmas', jsonb_agg(to_jsonb(x) - 'rate_raw' order by x.name, x.m) from seed_calc x;\n`,
    // 5 e 6. contagens, somas e status por turma iguais ao esperado
    `insert into seed_report select 'divergencias', coalesce(jsonb_agg(jsonb_build_object('turma', c.name, 'mes', c.m, 'campo', d.campo, 'banco', d.banco, 'esperado', d.esperado)), '[]'::jsonb)
  from seed_calc c join jsonb_to_recordset(${json(exp)}) as e(class_id uuid, m text, status text, contracts int, active int, tuitions int, amount numeric, expected_status text) on e.class_id = c.class_id and e.m = c.m
  cross join lateral (values ('status', c.status, e.status), ('status_do_plano', c.status, coalesce(e.expected_status, c.status)), ('contratos', c.contracts::text, e.contracts::text),
    ('ativos', c.active::text, e.active::text), ('mensalidades', c.tuitions::text, e.tuitions::text), ('soma', round(c.amount, 2)::text, round(e.amount, 2)::text)) as d(campo, banco, esperado)
 where d.banco is distinct from d.esperado;\n`,
    `do $$ begin if (select jsonb_array_length(v) from seed_report where k = 'divergencias') > 0 then raise exception 'SEED_CHECK_FAILED divergências: %', (select v from seed_report where k = 'divergencias'); end if; end $$;\n`,
    // indicadores da escola
    `insert into seed_report select 'indicadores', jsonb_object_agg(p.m, jsonb_build_object(
   'recebido', (select coalesce(sum(v), 0) from (${tu}) t where t.status = 'paid' and t.paid_date between p.ms and p.me)
             + (select coalesce(sum(amount), 0) from public.service_charges where school_id = ${s} and status = 'paid' and paid_date between p.ms and p.me),
   'inadimplencia_mes', (select round(sum(v) filter (where status <> 'paid') * 100 / nullif(sum(v), 0), 2) from (${tu}) t where ${base} and due_date between p.ms and p.me),
   'inadimplencia_3m', (select round(sum(v) filter (where status <> 'paid') * 100 / nullif(sum(v), 0), 2) from (${tu}) t where ${base} and due_date between p.ws and p.me)))
  from ${params};\n`,
    `insert into seed_report select 'indicadores_esperados', ${json(expected.school)};\n`,
    `insert into seed_report select 'contagens', jsonb_build_object(${["students", "teachers", "classes", "class_teachers", "contracts", "tuitions", "renegotiations", "renewal_decisions", "school_services", "student_services", "service_charges", "expense_categories", "recurring_expenses", "expenses", "notifications", "email_outbox"].map((t) => `'${t}', (select count(*) from public.${t} where school_id = ${s})`).join(", ")}, 'enrollments', (select count(*) from public.enrollments e join public.students st on st.id = e.student_id where st.school_id = ${s}));\n`,
    `insert into seed_report select 'auditoria_adicionada', (select to_jsonb(count(*)) from public.audit_logs where school_id = ${s} and created_at >= now());\n`,
    `insert into seed_report select 'auditoria_por_origem', coalesce((select jsonb_object_agg(source || '/' || action, n) from (select source, action, count(*) n from public.audit_logs where school_id = ${s} and created_at >= now() group by 1, 2) z), '{}'::jsonb);\n`,
    // 7. nenhuma linha de outra escola mudou
    `create temp table seed_cs_after on commit drop as ${checksumSelect(S)};\n`,
    `insert into seed_report select 'checksums_outras_escolas', jsonb_build_object('iguais', not exists (select 1 from seed_cs_before b full join seed_cs_after a using (t) where b.h is distinct from a.h or b.n is distinct from a.n), 'antes', (select jsonb_object_agg(t, h) from seed_cs_before));\n`,
    `do $$ begin if not (select (v ->> 'iguais')::boolean from seed_report where k = 'checksums_outras_escolas') then raise exception 'SEED_CHECK_FAILED linhas de outra escola mudaram'; end if; end $$;\n`,
    `insert into seed_report select 'sql_bytes', to_jsonb(${Number(sqlBytes) || 0});\n`,
  ].join("");
}

export const finishDryRun = `do $$ begin raise exception 'SEED_DRYRUN_REPORT %', (select jsonb_object_agg(k, v) from seed_report); end $$;\n`;
export const finishApply = `select jsonb_object_agg(k, v) as seed_report from seed_report;\n`;

/** SQL completo de uma execução. `sqlBytes` é medido numa primeira montagem e reportado. */
export function renderRun(ctx, body) {
  const build = (bytes) => header(ctx) + body + checksAndReport({ ...ctx, sqlBytes: bytes }) + (ctx.apply ? finishApply : finishDryRun);
  const first = build(0);
  return build(Buffer.byteLength(first));
}

