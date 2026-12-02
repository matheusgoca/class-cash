-- supabase/tests/cancel_contract_matrix.sql
-- Matriz de cancel_contract. Migration: 20261202190000_cancel_contract.sql.
-- Tudo dentro de BEGIN ... ROLLBACK: nada persiste. NUNCA remova o "rollback;".
-- ATENÇÃO: roda contra PRODUÇÃO, cria escolas de teste, move dois usuários de teste para a escola X, muda papéis, liga
-- require_2fa e cria um trigger temporário em tuitions (seção 7, no fim) dentro da transação. Não rodar perto das 08:00 UTC.
-- Migration ainda NÃO aplicada: trocar a linha marcadora MIGRATION (sozinha na linha) pelo conteúdo do arquivo.
-- Migration já aplicada: npx supabase@2.117.0 db query --linked -f supabase/tests/cancel_contract_matrix.sql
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

create function pg_temp.cancela(p_uid uuid, p_school uuid, p_contract uuid, p_aal text default 'aal1')
returns text language sql as $f$
  select pg_temp.run_as(p_uid, p_aal, format('select public.cancel_contract(%L, %L)::text', p_school, p_contract))
$f$;

create function pg_temp.mkt(p_school uuid, p_contract uuid, p_student uuid, p_due date, p_status text, p_amount numeric,
                            p_desc text, p_paid date default null, p_method text default null)
returns uuid language plpgsql as $f$
declare v uuid;
begin
  insert into public.tuitions (contract_id, student_id, school_id, amount, due_date, status, paid_date, final_amount, payment_method, description)
    values (p_contract, p_student, p_school, p_amount, p_due, p_status, p_paid, case when p_status = 'paid' then p_amount end, p_method, p_desc)
    returning id into v;
  return v;
end $f$;

-- um aluno por contrato (a trava de sobreposição não permite dois contratos ativos no mesmo período para o mesmo aluno)
create function pg_temp.mkk(p_school uuid, p_discount numeric default 0, p_status text default 'active')
returns uuid language plpgsql as $f$
declare st uuid; k uuid;
begin
  insert into public.students (full_name, birth_date, school_id) values ('Aluno matriz', date '2015-01-01', p_school) returning id into st;
  insert into public.contracts (student_id, period, start_date, end_date, monthly_amount, discount, due_day, status, school_id)
    values (st, 'meio_periodo', date '2025-01-01', date '2031-12-31', 1000, p_discount, 10, p_status, p_school) returning id into k;
  return k;
end $f$;

-- estado das mensalidades do contrato: "rótulo=status" em ordem de rótulo
create function pg_temp.estado(p_contract uuid) returns text language sql as $f$
  select string_agg(description || '=' || status, ' ' order by description) from public.tuitions where contract_id = p_contract
$f$;

do $$
declare
  u_master uuid; u_admin uuid; u_fin uuid; s_orig uuid;
  s_x uuid; s_y uuid; s_z uuid; st uuid;
  k uuid; k_outro uuid; k_bolsa uuid; k_susp uuid; k_vazio uuid; k_fin uuid; k_y uuid; k_z uuid; k_perm uuid; k_falha uuid; k_acordo uuid;
  a uuid; b uuid; hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  antes text; v text;
begin
  perform set_config('request.jwt.claims', '', true);
  select p.user_id, p.school_id into u_master, s_orig from public.profiles p where p.is_master_admin and p.school_id is not null order by p.user_id limit 1;
  select p.user_id into u_admin from public.profiles p join public.user_roles r on r.user_id = p.user_id
   where p.school_id = s_orig and not p.is_master_admin and r.role = 'admin' order by p.user_id limit 1;
  -- segundo admin da escola de origem: vira financeiro só dentro da transação
  select p.user_id into u_fin from public.profiles p join public.user_roles r on r.user_id = p.user_id
   where p.school_id = s_orig and not p.is_master_admin and r.role in ('admin', 'financial') and p.user_id <> u_admin order by p.user_id limit 1;
  if u_master is null or u_admin is null or u_fin is null then raise exception 'personagens nao encontrados'; end if;

  insert into public.schools (name, owner_user_id) values ('Escola Matriz Cancelar X', u_master) returning id into s_x;
  insert into public.schools (name, owner_user_id) values ('Escola Matriz Cancelar Y', u_master) returning id into s_y;
  update public.profiles set school_id = s_x where user_id in (u_admin, u_fin);
  delete from auth.mfa_factors where user_id in (u_admin, u_fin);
  delete from public.mfa_grace where user_id in (u_admin, u_fin);
  update public.user_roles set role = 'financial' where user_id = u_fin;
  perform set_config('app.audit_source', '', true);

  -- contrato principal: futuras, atrasadas, a que vence hoje, pagas, cancelada e renegociadas
  k := pg_temp.mkk(s_x);
  select student_id into st from public.contracts where id = k;
  perform pg_temp.mkt(s_x, k, st, hoje + 40, 'pending', 1000, 'f1');
  perform pg_temp.mkt(s_x, k, st, hoje + 70, 'pending', 1000, 'f2');
  perform pg_temp.mkt(s_x, k, st, hoje + 1,  'pending', 1000, 'f3-amanha');
  perform pg_temp.mkt(s_x, k, st, hoje,      'pending', 1000, 'h-hoje');
  perform pg_temp.mkt(s_x, k, st, hoje - 40, 'overdue', 1000, 'a1-atrasada');
  perform pg_temp.mkt(s_x, k, st, hoje - 10, 'pending', 1000, 'a2-atrasada-pending');
  perform pg_temp.mkt(s_x, k, st, hoje - 70, 'paid',    1000, 'p1-paga', hoje - 71, 'pix');
  perform pg_temp.mkt(s_x, k, st, hoje + 100,'paid',    1000, 'p2-paga-adiantada', hoje - 1, 'pix');
  perform pg_temp.mkt(s_x, k, st, hoje + 130,'cancelled', 1000, 'c1-cancelada');
  a := pg_temp.mkt(s_x, k, st, hoje - 100, 'overdue', 1000, 'r-original-1');
  b := pg_temp.mkt(s_x, k, st, hoje - 130, 'overdue', 1000, 'r-original-2');
  v := pg_temp.run_as(u_admin, 'aal1', format($q$select public.renegotiate_tuitions(%L, %L, array[%L, %L]::uuid[], 500::numeric, 4, %L::date, 'matriz', %L)::text$q$,
         st, s_x, a, b, hoje + 20, u_admin));
  -- parcelas do acordo em quatro situações: duas a vencer, uma paga e uma atrasada
  update public.tuitions t set description = (array['r-parcela-aberta-1', 'r-parcela-aberta-2', 'r-parcela-atrasada', 'r-parcela-paga'])[z.i]
    from (select id, row_number() over (order by due_date) i from public.tuitions where contract_id = k and renegotiation_id is not null and status = 'pending') z
   where t.id = z.id;
  update public.tuitions set status = 'overdue', due_date = hoje - 5 where contract_id = k and description = 'r-parcela-atrasada';
  update public.tuitions set status = 'paid', paid_date = hoje, final_amount = amount, payment_method = 'pix' where contract_id = k and description = 'r-parcela-paga';

  -- outro contrato (de outro aluno): não pode ser tocado
  k_outro := pg_temp.mkk(s_x);
  select student_id into st from public.contracts where id = k_outro;
  perform pg_temp.mkt(s_x, k_outro, st, hoje + 40, 'pending', 1000, 'outro-futura');

  perform pg_temp.rec('0 setup: 2 originais renegociadas canceladas; parcelas: 2 a vencer, 1 atrasada, 1 paga',
    (select count(*) filter (where description like 'r-original%' and status = 'cancelled')::text || '/' || count(*) filter (where description like 'r-parcela-aberta%' and status = 'pending' and due_date > hoje)::text
            || '/' || count(*) filter (where description = 'r-parcela-atrasada' and status = 'overdue')::text || '/' || count(*) filter (where description = 'r-parcela-paga' and status = 'paid')::text
       from public.tuitions where contract_id = k), '2/2/1/1');
  create temp table t_parcelas as select id, to_jsonb(t) as linha from public.tuitions t where contract_id = k and description like 'r-parcela%';

  -- 1. cancelamento --------------------------------------------------------------------------------------------
  v := pg_temp.cancela(u_admin, s_x, k);
  perform pg_temp.rec('1a retorno: 3 canceladas (só as futuras do contrato; parcelas de acordo não contam)', v::jsonb->>'cancelled_tuitions', '3');
  perform pg_temp.rec('1b contrato cancelado', (select status::text from public.contracts where id = k), 'cancelled');
  perform pg_temp.rec('1c futuras (inclusive amanhã) canceladas',
    (select string_agg(description || '=' || status, ' ' order by description) from public.tuitions where contract_id = k and description like 'f%'),
    'f1=cancelled f2=cancelled f3-amanha=cancelled');
  perform pg_temp.rec('1d atrasadas e a que vence hoje permanecem',
    (select string_agg(description || '=' || status, ' ' order by description) from public.tuitions where contract_id = k and (description like 'a%' or description like 'h%')),
    'a1-atrasada=overdue a2-atrasada-pending=pending h-hoje=pending');
  perform pg_temp.rec('1e pagas (inclusive adiantada com vencimento futuro) e cancelada intactas',
    (select string_agg(description || '=' || status, ' ' order by description) from public.tuitions where contract_id = k and (description like 'p%' or description like 'c%')),
    'c1-cancelada=cancelled p1-paga=paid p2-paga-adiantada=paid');
  perform pg_temp.rec('1f renegociadas: originais seguem canceladas; parcelas abertas, atrasada e paga permanecem',
    (select string_agg(description || '=' || status, ' ' order by description) from public.tuitions where contract_id = k and description like 'r-%'),
    'r-original-1=cancelled r-original-2=cancelled r-parcela-aberta-1=pending r-parcela-aberta-2=pending r-parcela-atrasada=overdue r-parcela-paga=paid');
  perform pg_temp.rec('1f2 as 4 parcelas do acordo ficam idênticas (nenhum campo muda)',
    (select count(*)::text from t_parcelas p join public.tuitions t on t.id = p.id where to_jsonb(t) = p.linha), '4');
  perform pg_temp.rec('1g contrato de outro aluno e sua mensalidade intactos',
    (select status::text from public.contracts where id = k_outro) || ' ' || pg_temp.estado(k_outro), 'active outro-futura=pending');
  perform pg_temp.rec('1h auditoria: 1 update no contrato e 3 nas mensalidades, origem manual, ator = admin',
    (select count(*) filter (where table_name = 'contracts' and record_id = k)::text || '/' ||
            count(*) filter (where table_name = 'tuitions' and new_data->>'status' = 'cancelled' and old_data->>'status' = 'pending' and record_id in (select id from public.tuitions where contract_id = k))::text
            || '/' || string_agg(distinct source::text, ',') || '/' || bool_and(actor_user_id = u_admin)::text
       from public.audit_logs where action = 'update' and actor_user_id = u_admin and school_id = s_x
        and ((table_name = 'contracts' and record_id = k) or (table_name = 'tuitions' and new_data->>'status' = 'cancelled' and old_data->>'status' = 'pending'))),
    '1/3/manual/true');
  antes := pg_temp.estado(k);
  perform pg_temp.rec('1i cancelar de novo: CONTRACT_ALREADY_CANCELLED', pg_temp.cancela(u_admin, s_x, k), 'ERR:22023:CONTRACT_ALREADY_CANCELLED');
  perform pg_temp.rec('1j ...e nada muda', (pg_temp.estado(k) = antes)::text, 'true');

  -- 1k. contrato cujas únicas abertas são parcelas de acordo: cancela o contrato e nenhuma mensalidade
  k_acordo := pg_temp.mkk(s_x);
  select student_id into st from public.contracts where id = k_acordo;
  a := pg_temp.mkt(s_x, k_acordo, st, hoje - 60, 'overdue', 600, 'so-original');
  v := pg_temp.run_as(u_admin, 'aal1', format($q$select public.renegotiate_tuitions(%L, %L, array[%L]::uuid[], 300::numeric, 2, %L::date, 'matriz', %L)::text$q$,
         st, s_x, a, hoje + 15, u_admin));
  v := pg_temp.cancela(u_admin, s_x, k_acordo);
  perform pg_temp.rec('1k só parcelas de acordo abertas: contrato cancelado, 0 mensalidades canceladas, 2 seguem abertas',
    (v::jsonb->>'cancelled_tuitions') || '/' || (select status::text from public.contracts where id = k_acordo) || '/' ||
    (select count(*)::text from public.tuitions where contract_id = k_acordo and renegotiation_id is not null and status = 'pending'), '0/cancelled/2');

  -- 2. bolsa 100% -------------------------------------------------------------------------------------------------
  k_bolsa := pg_temp.mkk(s_x, 100);
  select student_id into st from public.contracts where id = k_bolsa;
  perform pg_temp.mkt(s_x, k_bolsa, st, hoje + 40, 'pending', 0, 'b-futura');
  perform pg_temp.mkt(s_x, k_bolsa, st, hoje - 40, 'pending', 0, 'b-passada');
  perform pg_temp.rec('2a setup: o trigger de bolsa já quita as duas', pg_temp.estado(k_bolsa), 'b-futura=paid b-passada=paid');
  v := pg_temp.cancela(u_admin, s_x, k_bolsa);
  perform pg_temp.rec('2b cancelar contrato de bolsa: 0 mensalidades canceladas', v::jsonb->>'cancelled_tuitions', '0');
  perform pg_temp.rec('2c contrato cancelado e bolsas continuam quitadas',
    (select status::text from public.contracts where id = k_bolsa) || ' ' || pg_temp.estado(k_bolsa), 'cancelled b-futura=paid b-passada=paid');

  -- 3. suspenso e sem mensalidades ---------------------------------------------------------------------------------
  k_susp := pg_temp.mkk(s_x, 0, 'suspended');
  select student_id into st from public.contracts where id = k_susp;
  perform pg_temp.mkt(s_x, k_susp, st, hoje + 40, 'pending', 1000, 's-futura');
  v := pg_temp.cancela(u_admin, s_x, k_susp);
  perform pg_temp.rec('3a contrato suspenso pode ser cancelado e leva a futura', (v::jsonb->>'cancelled_tuitions') || ' ' || pg_temp.estado(k_susp), '1 s-futura=cancelled');
  k_vazio := pg_temp.mkk(s_x);
  v := pg_temp.cancela(u_admin, s_x, k_vazio);
  perform pg_temp.rec('3b contrato sem mensalidades', (v::jsonb->>'cancelled_tuitions') || '/' || (select status::text from public.contracts where id = k_vazio), '0/cancelled');

  -- 4. papéis ---------------------------------------------------------------------------------------------------------
  k_perm := pg_temp.mkk(s_x);
  select student_id into st from public.contracts where id = k_perm;
  perform pg_temp.mkt(s_x, k_perm, st, hoje + 40, 'pending', 1000, 'perm-futura');
  update public.user_roles set role = 'teacher' where user_id = u_fin;
  perform pg_temp.rec('4a professor não cancela', pg_temp.cancela(u_fin, s_x, k_perm), 'ERR:42501:CONTRACT_NOT_ALLOWED');
  delete from public.user_roles where user_id = u_fin;
  perform pg_temp.rec('4b usuário sem papel não cancela (fail closed)', pg_temp.cancela(u_fin, s_x, k_perm), 'ERR:42501:CONTRACT_NOT_ALLOWED');
  insert into public.user_roles (user_id, role) values (u_fin, 'financial'::public.app_role);
  perform pg_temp.rec('4c nada mudou', (select status::text from public.contracts where id = k_perm) || ' ' || pg_temp.estado(k_perm), 'active perm-futura=pending');
  v := pg_temp.cancela(u_fin, s_x, k_perm);
  perform pg_temp.rec('4d financeiro cancela', v::jsonb->>'cancelled_tuitions', '1');
  perform pg_temp.rec('4e anon sem EXECUTE; authenticated com EXECUTE',
    has_function_privilege('anon', 'public.cancel_contract(uuid, uuid)', 'execute')::text || '/' || has_function_privilege('authenticated', 'public.cancel_contract(uuid, uuid)', 'execute')::text, 'false/true');

  -- 5. outra escola -------------------------------------------------------------------------------------------------------
  k_y := pg_temp.mkk(s_y);
  select student_id into st from public.contracts where id = k_y;
  perform pg_temp.mkt(s_y, k_y, st, hoje + 40, 'pending', 1000, 'y-futura');
  perform pg_temp.rec('5a admin da X passando a escola Y: CONTRACT_NOT_ALLOWED', pg_temp.cancela(u_admin, s_y, k_y), 'ERR:42501:CONTRACT_NOT_ALLOWED');
  perform pg_temp.rec('5b admin da X com contrato da Y na própria escola: CONTRACT_NOT_FOUND', pg_temp.cancela(u_admin, s_x, k_y), 'ERR:22023:CONTRACT_NOT_FOUND');
  perform pg_temp.rec('5c contrato inexistente: CONTRACT_NOT_FOUND', pg_temp.cancela(u_admin, s_x, gen_random_uuid()), 'ERR:22023:CONTRACT_NOT_FOUND');
  perform pg_temp.rec('5d contrato da Y intacto', (select status::text from public.contracts where id = k_y) || ' ' || pg_temp.estado(k_y), 'active y-futura=pending');

  -- 6. 2FA e master em escola alheia ----------------------------------------------------------------------------------------
  k_fin := pg_temp.mkk(s_x);
  update public.schools set require_2fa = true where id = s_x;
  perform pg_temp.rec('6a escola exige 2FA e sessão aal1: barrado', case when pg_temp.cancela(u_admin, s_x, k_fin) like 'ERR:%MFA_REQUIRED%' then 'barrado' else 'passou' end, 'barrado');
  perform pg_temp.rec('6b ...contrato segue ativo', (select status::text from public.contracts where id = k_fin), 'active');
  update public.schools set require_2fa = false where id = s_x;
  insert into public.schools (name, owner_user_id) values ('Escola Matriz Cancelar Z', u_admin) returning id into s_z;
  k_z := pg_temp.mkk(s_z);
  select student_id into st from public.contracts where id = k_z;
  perform pg_temp.mkt(s_z, k_z, st, hoje + 40, 'pending', 1000, 'z-futura');
  delete from public.mfa_grace where user_id = u_master;
  v := pg_temp.cancela(u_master, s_z, k_z, 'aal2');
  perform pg_temp.rec('6c master cancela em escola alheia (aal2)', (v::jsonb->>'cancelled_tuitions') || ' ' || pg_temp.estado(k_z), '1 z-futura=cancelled');

  -- 7. falha no meio: o contrato já foi alterado quando a mensalidade falha; tudo volta -------------------------------------
  k_falha := pg_temp.mkk(s_x);
  select student_id into st from public.contracts where id = k_falha;
  perform pg_temp.mkt(s_x, k_falha, st, hoje + 40, 'pending', 1000, 'falha-1');
  perform pg_temp.mkt(s_x, k_falha, st, hoje + 70, 'pending', 1000, 'falha-2');
  execute 'create function pg_temp.explode() returns trigger language plpgsql as $t$ begin raise exception ''FALHA_SIMULADA''; end $t$';
  execute 'create trigger zz_matriz_falha before update on public.tuitions for each row when (old.description = ''falha-2'') execute function pg_temp.explode()';
  perform pg_temp.rec('7a a RPC devolve o erro da mensalidade', case when pg_temp.cancela(u_admin, s_x, k_falha) like 'ERR:%FALHA_SIMULADA%' then 'erro' else 'sem erro' end, 'erro');
  perform pg_temp.rec('7b rollback: contrato continua ativo', (select status::text from public.contracts where id = k_falha), 'active');
  perform pg_temp.rec('7c rollback: nenhuma mensalidade cancelada (nem a primeira)', pg_temp.estado(k_falha), 'falha-1=pending falha-2=pending');
  execute 'drop trigger zz_matriz_falha on public.tuitions';
  v := pg_temp.cancela(u_admin, s_x, k_falha);
  perform pg_temp.rec('7d contraprova: sem a falha, o mesmo contrato é cancelado', (v::jsonb->>'cancelled_tuitions') || ' ' || pg_temp.estado(k_falha), '2 falha-1=cancelled falha-2=cancelled');
end $$;

select n, cenario, got, esperado, ok from t_res order by n;

rollback;
