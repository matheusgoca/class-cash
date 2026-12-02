-- supabase/tests/renegotiation_matrix.sql
-- Matriz das validações de renegotiate_tuitions. Migration: 20261202200000_renegotiate_validation.sql.
-- Tudo dentro de BEGIN ... ROLLBACK: nada persiste. NUNCA remova o "rollback;".
-- ATENÇÃO: roda contra PRODUÇÃO, cria escolas de teste, move dois usuários de teste para a escola X, muda papéis e liga
-- require_2fa dentro da transação. Não rodar perto das 08:00 UTC.
-- Migration ainda NÃO aplicada: trocar a linha marcadora MIGRATION (sozinha na linha) pelo conteúdo do arquivo.
-- Migration já aplicada: npx supabase@2.117.0 db query --linked -f supabase/tests/renegotiation_matrix.sql
-- Saída: uma linha por verificação; "ok" deve ser true em TODAS.

begin;
set local lock_timeout = '3s';

-- @@MIGRATION@@

create temp table t_res (n serial, cenario text, got text, esperado text, ok boolean);

create function pg_temp.run_as(p_uid uuid, p_aal text, p_sql text)
returns text language plpgsql as $f$
declare v text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'aal', p_aal, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute p_sql into v;
  exception when others then
    v := 'ERR:' || sqlstate || ':' || sqlerrm;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return v;
end $f$;

create function pg_temp.rec(p_cenario text, p_got text, p_esperado text) returns void language sql as $f$
  insert into t_res (cenario, got, esperado, ok)
  values (p_cenario, p_got, p_esperado, coalesce(p_got = p_esperado or (p_esperado like 'ERR:%' and p_got like p_esperado || '%'), false))
$f$;

-- devolve 'OK' quando a renegociação é criada, ou o erro
create function pg_temp.reneg(p_uid uuid, p_school uuid, p_student uuid, p_ids uuid[], p_amount numeric, p_n int, p_date date, p_aal text default 'aal1')
returns text language plpgsql as $f$
declare v text;
begin
  v := pg_temp.run_as(p_uid, p_aal, format('select public.renegotiate_tuitions(%L, %L, %L::uuid[], %s, %s, %L, ''matriz'', null)::text',
         p_student, p_school, p_ids::text, coalesce(quote_literal(p_amount::text) || '::numeric', 'null'), coalesce(p_n::text, 'null'), p_date));
  return case when v like 'ERR:%' then v else 'OK' end;
end $f$;

-- tentativa que deve ser recusada: roda numa subtransação sempre desfeita, para um aceite indevido não contaminar os casos seguintes
create function pg_temp.recusa(p_uid uuid, p_school uuid, p_student uuid, p_ids uuid[], p_amount numeric, p_n int, p_date date, p_aal text default 'aal1')
returns text language plpgsql as $f$
declare v text;
begin
  begin
    v := pg_temp.reneg(p_uid, p_school, p_student, p_ids, p_amount, p_n, p_date, p_aal);
    raise exception 'DESFAZER';
  exception when raise_exception then
    return v;
  end;
end $f$;

create function pg_temp.mks(p_school uuid) returns uuid language sql as $f$
  insert into public.students (full_name, birth_date, school_id) values ('Aluno matriz', date '2015-01-01', p_school) returning id
$f$;

create function pg_temp.mkt(p_school uuid, p_student uuid, p_amount numeric, p_status text default 'overdue', p_penalty numeric default 0)
returns uuid language sql as $f$
  insert into public.tuitions (student_id, school_id, amount, due_date, status, penalty_amount, paid_date, final_amount, payment_method, description)
  values (p_student, p_school, p_amount, current_date - 40, p_status, p_penalty,
          case when p_status = 'paid' then current_date - 30 end, case when p_status = 'paid' then p_amount end,
          case when p_status = 'paid' then 'pix' end, 'matriz')
  returning id
$f$;

-- "renegociações do aluno / mensalidades canceladas / parcelas novas"
create function pg_temp.rastro(p_student uuid) returns text language sql as $f$
  select (select count(*) from public.renegotiations where student_id = p_student)::text || '/' ||
         (select count(*) from public.tuitions where student_id = p_student and status = 'cancelled')::text || '/' ||
         (select count(*) from public.tuitions where student_id = p_student and renegotiation_id is not null and status <> 'cancelled')::text
$f$;

do $$
declare
  u_master uuid; u_admin uuid; u_fin uuid; s_orig uuid; s_x uuid; s_y uuid; s_z uuid;
  st uuid; st2 uuid; sty uuid; stz uuid; st3 uuid; t1 uuid; t2 uuid; t_outro uuid; t_paga uuid; t_canc uuid; ty uuid; tz uuid; x uuid;
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  perform set_config('request.jwt.claims', '', true);
  select p.user_id, p.school_id into u_master, s_orig from public.profiles p where p.is_master_admin and p.school_id is not null order by p.user_id limit 1;
  select p.user_id into u_admin from public.profiles p join public.user_roles r on r.user_id = p.user_id
   where p.school_id = s_orig and not p.is_master_admin and r.role = 'admin' order by p.user_id limit 1;
  -- segundo admin da escola de origem: vira financeiro só dentro da transação
  select p.user_id into u_fin from public.profiles p join public.user_roles r on r.user_id = p.user_id
   where p.school_id = s_orig and not p.is_master_admin and r.role in ('admin', 'financial') and p.user_id <> u_admin order by p.user_id limit 1;
  if u_master is null or u_admin is null or u_fin is null then raise exception 'personagens nao encontrados'; end if;

  insert into public.schools (name, owner_user_id) values ('Escola Matriz Reneg X', u_master) returning id into s_x;
  insert into public.schools (name, owner_user_id) values ('Escola Matriz Reneg Y', u_master) returning id into s_y;
  update public.profiles set school_id = s_x where user_id in (u_admin, u_fin);
  delete from auth.mfa_factors where user_id in (u_admin, u_fin);
  delete from public.mfa_grace where user_id in (u_admin, u_fin);
  update public.user_roles set role = 'financial' where user_id = u_fin;
  perform set_config('app.audit_source', '', true);

  -- dívida de 1000,00 (2 x 500) com 35,00 de multa já aplicada
  st := pg_temp.mks(s_x); t1 := pg_temp.mkt(s_x, st, 500, 'overdue', 20); t2 := pg_temp.mkt(s_x, st, 500, 'overdue', 15);
  t_paga := pg_temp.mkt(s_x, st, 500, 'paid'); t_canc := pg_temp.mkt(s_x, st, 500, 'cancelled');
  st2 := pg_temp.mks(s_x); t_outro := pg_temp.mkt(s_x, st2, 500);

  -- 1. recusas: valor da parcela
  perform pg_temp.rec('1a parcela zero', pg_temp.recusa(u_admin, s_x, st, array[t1, t2], 0, 2, hoje), 'ERR:22023:RENEG_INVALID_AMOUNT');
  perform pg_temp.rec('1b parcela negativa', pg_temp.recusa(u_admin, s_x, st, array[t1, t2], -500, 2, hoje), 'ERR:22023:RENEG_INVALID_AMOUNT');
  perform pg_temp.rec('1c parcela nula', pg_temp.recusa(u_admin, s_x, st, array[t1, t2], null, 2, hoje), 'ERR:22023:RENEG_INVALID_AMOUNT');
  perform pg_temp.rec('1d parcela acima de 30.000', pg_temp.recusa(u_admin, s_x, st, array[t1, t2], 30000.01, 1, hoje), 'ERR:22023:RENEG_INVALID_AMOUNT');
  perform pg_temp.rec('1e parcela que arredonda para zero', pg_temp.recusa(u_admin, s_x, st, array[t1, t2], 0.004, 2, hoje), 'ERR:22023:RENEG_INVALID_AMOUNT');
  perform pg_temp.rec('1f parcela NaN', pg_temp.recusa(u_admin, s_x, st, array[t1, t2], 'NaN'::numeric, 2, hoje), 'ERR:22023:RENEG_INVALID_AMOUNT');

  -- 2. recusas: número de parcelas
  perform pg_temp.rec('2a 13 parcelas', pg_temp.recusa(u_admin, s_x, st, array[t1, t2], 100, 13, hoje), 'ERR:22023:RENEG_INVALID_INSTALLMENTS');
  perform pg_temp.rec('2b zero parcelas', pg_temp.recusa(u_admin, s_x, st, array[t1, t2], 1000, 0, hoje), 'ERR:22023:RENEG_INVALID_INSTALLMENTS');
  perform pg_temp.rec('2c parcelas negativas', pg_temp.recusa(u_admin, s_x, st, array[t1, t2], 1000, -1, hoje), 'ERR:22023:RENEG_INVALID_INSTALLMENTS');
  perform pg_temp.rec('2d parcelas nulas', pg_temp.recusa(u_admin, s_x, st, array[t1, t2], 1000, null, hoje), 'ERR:22023:RENEG_INVALID_INSTALLMENTS');

  -- 3. recusas: total e data
  perform pg_temp.rec('3a total menor que a dívida (2 x 400 < 1000)', pg_temp.recusa(u_admin, s_x, st, array[t1, t2], 400, 2, hoje), 'ERR:22023:RENEG_TOTAL_BELOW_DEBT');
  perform pg_temp.rec('3b um centavo abaixo (2 x 499,99)', pg_temp.recusa(u_admin, s_x, st, array[t1, t2], 499.99, 2, hoje), 'ERR:22023:RENEG_TOTAL_BELOW_DEBT');
  perform pg_temp.rec('3c arredondamento não fura a dívida (3 x 333,334 = 999,99)', pg_temp.recusa(u_admin, s_x, st, array[t1, t2], 333.334, 3, hoje), 'ERR:22023:RENEG_TOTAL_BELOW_DEBT');
  perform pg_temp.rec('3d data no passado (ontem em São Paulo)', pg_temp.recusa(u_admin, s_x, st, array[t1, t2], 500, 2, hoje - 1), 'ERR:22023:RENEG_PAST_DATE');
  perform pg_temp.rec('3e data nula', pg_temp.recusa(u_admin, s_x, st, array[t1, t2], 500, 2, null), 'ERR:22023:RENEG_PAST_DATE');

  -- 4. recusas: mensalidades
  perform pg_temp.rec('4a mensalidade de outro aluno', pg_temp.recusa(u_admin, s_x, st, array[t1, t_outro], 500, 2, hoje), 'ERR:22023:RENEG_TUITIONS_CHANGED');
  perform pg_temp.rec('4b mensalidade já paga', pg_temp.recusa(u_admin, s_x, st, array[t1, t_paga], 500, 2, hoje), 'ERR:22023:RENEG_TUITIONS_CHANGED');
  perform pg_temp.rec('4c mensalidade cancelada', pg_temp.recusa(u_admin, s_x, st, array[t1, t_canc], 500, 2, hoje), 'ERR:22023:RENEG_TUITIONS_CHANGED');
  perform pg_temp.rec('4d id repetido', pg_temp.recusa(u_admin, s_x, st, array[t1, t1], 500, 2, hoje), 'ERR:22023:RENEG_TUITIONS_CHANGED');
  perform pg_temp.rec('4e lista vazia', pg_temp.recusa(u_admin, s_x, st, array[]::uuid[], 500, 2, hoje), 'ERR:22023:RENEG_NO_TUITIONS');
  perform pg_temp.rec('4f nenhuma recusa gravou nada (renegociações/canceladas/novas)', pg_temp.rastro(st), '0/1/0');
  perform pg_temp.rec('4g mensalidade do outro aluno intacta', (select status::text from public.tuitions where id = t_outro), 'overdue');

  -- 5. permissões
  update public.user_roles set role = 'teacher' where user_id = u_fin;
  perform pg_temp.rec('5a professor', pg_temp.recusa(u_fin, s_x, st, array[t1, t2], 500, 2, hoje), 'ERR:42501:RENEG_NOT_ALLOWED');
  delete from public.user_roles where user_id = u_fin;
  perform pg_temp.rec('5b usuário sem papel (fail closed)', pg_temp.recusa(u_fin, s_x, st, array[t1, t2], 500, 2, hoje), 'ERR:42501:RENEG_NOT_ALLOWED');
  insert into public.user_roles (user_id, role) values (u_fin, 'financial'::public.app_role);
  sty := pg_temp.mks(s_y); ty := pg_temp.mkt(s_y, sty, 500);
  perform pg_temp.rec('5c admin da X passando a escola Y', pg_temp.recusa(u_admin, s_y, sty, array[ty], 500, 1, hoje), 'ERR:42501:RENEG_NOT_ALLOWED');
  perform pg_temp.rec('5d admin da X com mensalidade da Y na própria escola', pg_temp.recusa(u_admin, s_x, sty, array[ty], 500, 1, hoje), 'ERR:22023:RENEG_TUITIONS_CHANGED');
  update public.schools set require_2fa = true where id = s_x;
  perform pg_temp.rec('5e 2FA exigido e sessão aal1: barrado', case when pg_temp.recusa(u_admin, s_x, st, array[t1, t2], 500, 2, hoje) like 'ERR:%MFA_REQUIRED%' then 'barrado' else 'passou' end, 'barrado');
  update public.schools set require_2fa = false where id = s_x;
  perform pg_temp.rec('5f anon sem EXECUTE; authenticated com EXECUTE',
    has_function_privilege('anon', 'public.renegotiate_tuitions(uuid, uuid, uuid[], numeric, integer, date, text, uuid)', 'execute')::text || '/' ||
    has_function_privilege('authenticated', 'public.renegotiate_tuitions(uuid, uuid, uuid[], numeric, integer, date, text, uuid)', 'execute')::text, 'false/true');

  -- 6. acordos válidos
  perform pg_temp.rec('6a total igual à dívida, primeira parcela hoje (financeiro)', pg_temp.reneg(u_fin, s_x, st, array[t1, t2], 500, 2, hoje), 'OK');
  perform pg_temp.rec('6b rastro: 1 renegociação, 2 originais canceladas (+1 antiga), 2 novas', pg_temp.rastro(st), '1/3/2');
  perform pg_temp.rec('6c multa fica fora: dívida 1000,00 e total 1000,00',
    (select original_amount::numeric(12,2)::text || '/' || total_renegotiated::numeric(12,2)::text from public.renegotiations where student_id = st), '1000.00/1000.00');
  perform pg_temp.rec('6d parcelas sem multa; a multa continua registrada nas originais',
    (select sum(penalty_amount) filter (where status <> 'cancelled')::numeric(12,2)::text || '/' || sum(penalty_amount) filter (where status = 'cancelled')::numeric(12,2)::text
       from public.tuitions where student_id = st), '0.00/35.00');
  st3 := pg_temp.mks(s_x); x := pg_temp.mkt(s_x, st3, 1200);
  perform pg_temp.rec('6e 12 parcelas (máximo)', pg_temp.reneg(u_admin, s_x, st3, array[x], 100, 12, hoje + 5), 'OK');
  perform pg_temp.rec('6f ...12 parcelas criadas', pg_temp.rastro(st3), '1/1/12');
  st3 := pg_temp.mks(s_x); x := pg_temp.mkt(s_x, st3, 1000);
  perform pg_temp.rec('6g 1 parcela de 30.000 (teto)', pg_temp.reneg(u_admin, s_x, st3, array[x], 30000, 1, hoje), 'OK');
  st3 := pg_temp.mks(s_x); x := pg_temp.mkt(s_x, st3, 1000);
  perform pg_temp.rec('6h parcela com 3 casas é gravada em centavos', pg_temp.reneg(u_admin, s_x, st3, array[x], 333.336, 3, hoje), 'OK');
  perform pg_temp.rec('6i ...333,34 por parcela e total 1000,02',
    (select new_installment_amount::numeric(12,2)::text || '/' || total_renegotiated::numeric(12,2)::text from public.renegotiations where student_id = st3), '333.34/1000.02');
  insert into public.schools (name, owner_user_id) values ('Escola Matriz Reneg Z', u_admin) returning id into s_z;
  stz := pg_temp.mks(s_z); tz := pg_temp.mkt(s_z, stz, 500);
  delete from public.mfa_grace where user_id = u_master;
  perform pg_temp.rec('6j master renegocia em escola alheia (aal2)', pg_temp.reneg(u_master, s_z, stz, array[tz], 500, 1, hoje, 'aal2'), 'OK');
end $$;

select n, cenario, got, esperado, ok from t_res order by n;

rollback;
