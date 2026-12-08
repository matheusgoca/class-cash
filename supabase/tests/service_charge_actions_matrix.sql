-- supabase/tests/service_charge_actions_matrix.sql
-- Matriz das RPCs de cobrança de serviço (PR 7b). Migration: 20261208120000_service_charge_actions.sql.
-- Tudo dentro de BEGIN ... ROLLBACK: nada persiste. NUNCA remova o "rollback;".
-- ATENÇÃO: roda contra PRODUÇÃO. Tudo é sintético e criado dentro da transação: usuários (auth.users, o perfil vem
-- do handle_new_user), escolas X e Y, alunos, serviços, assinaturas e cobranças. Nenhum dado existente é alterado.
-- Só rodar com autorização do PM. Não rodar perto das 03:00 e 08:00 UTC.
-- Migration ainda NÃO aplicada: trocar a linha marcadora MIGRATION (sozinha na linha) pelo conteúdo do arquivo.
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

do $$
declare
  u_master uuid := gen_random_uuid(); u_admin uuid := gen_random_uuid(); u_fin uuid := gen_random_uuid();
  s_x uuid; s_y uuid;
  st uuid; svc uuid; sub uuid; sub_y uuid;
  c_aberta uuid; c_paga uuid; c_vencida uuid; c_cancelar uuid; c_y uuid;
  f_hoje uuid; f_amanha uuid; f_vencida uuid; f_paga uuid;
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v text;
  n_audit int;
begin
  perform set_config('request.jwt.claims', '', true);
  -- usuários sintéticos (o perfil é criado pelo trigger handle_new_user)
  insert into auth.users (id, email, raw_user_meta_data) values
    (u_master, 'matriz-master-' || u_master || '@example.invalid', '{"full_name":"Matriz master"}'),
    (u_admin,  'matriz-admin-'  || u_admin  || '@example.invalid', '{"full_name":"Matriz admin"}'),
    (u_fin,    'matriz-prof-'   || u_fin    || '@example.invalid', '{"full_name":"Matriz professor"}');

  insert into public.schools (name, owner_user_id, require_2fa) values ('Escola Matriz Servicos X', u_master, false) returning id into s_x;
  insert into public.schools (name, owner_user_id, require_2fa) values ('Escola Matriz Servicos Y', u_master, false) returning id into s_y;
  update public.profiles set school_id = s_x where user_id in (u_admin, u_fin);
  update public.profiles set school_id = s_x, is_master_admin = true where user_id = u_master;
  insert into public.user_roles (user_id, role) values (u_admin, 'admin'), (u_fin, 'teacher');

  insert into public.students (full_name, birth_date, school_id) values ('Aluno matriz', date '2015-01-01', s_x) returning id into st;
  insert into public.school_services (school_id, name, price, type) values (s_x, 'Servico matriz', 100, 'mensal') returning id into svc;
  insert into public.student_services (school_id, student_id, service_id, price, due_day, start_date)
    values (s_x, st, svc, 100, 10, hoje - 60) returning id into sub;

  insert into public.service_charges (school_id, student_id, service_id, description, amount, due_date, status)
    values (s_x, st, svc, 'aberta', 100, hoje + 10, 'pending') returning id into c_aberta;
  insert into public.service_charges (school_id, student_id, service_id, description, amount, due_date, status, paid_date, payment_method)
    values (s_x, st, svc, 'paga', 100, hoje - 5, 'paid', hoje - 5, 'pix') returning id into c_paga;
  insert into public.service_charges (school_id, student_id, service_id, description, amount, due_date, status)
    values (s_x, st, svc, 'vencida', 100, hoje - 3, 'overdue') returning id into c_vencida;
  insert into public.service_charges (school_id, student_id, service_id, description, amount, due_date, status)
    values (s_x, st, svc, 'a-cancelar', 100, hoje + 3, 'pending') returning id into c_cancelar;
  -- cobranças da assinatura
  insert into public.service_charges (school_id, student_id, service_id, student_service_id, description, amount, due_date, status)
    values (s_x, st, svc, sub, 'sub-hoje', 100, hoje, 'pending') returning id into f_hoje;
  insert into public.service_charges (school_id, student_id, service_id, student_service_id, description, amount, due_date, status)
    values (s_x, st, svc, sub, 'sub-amanha', 120, hoje + 30, 'pending') returning id into f_amanha;
  insert into public.service_charges (school_id, student_id, service_id, student_service_id, description, amount, due_date, status)
    values (s_x, st, svc, sub, 'sub-vencida', 100, hoje - 20, 'overdue') returning id into f_vencida;
  insert into public.service_charges (school_id, student_id, service_id, student_service_id, description, amount, due_date, status, paid_date, payment_method)
    values (s_x, st, svc, sub, 'sub-paga', 100, hoje - 50, 'paid', hoje - 50, 'pix') returning id into f_paga;

  -- escola Y: dados que o admin de X não pode tocar
  insert into public.students (full_name, birth_date, school_id) values ('Aluno Y', date '2015-01-01', s_y) returning id into st;
  insert into public.school_services (school_id, name, price, type) values (s_y, 'Servico Y', 100, 'avulso') returning id into svc;
  insert into public.service_charges (school_id, student_id, service_id, description, amount, due_date, status)
    values (s_y, st, svc, 'y', 100, hoje + 10, 'pending') returning id into c_y;
  insert into public.student_services (school_id, student_id, service_id, price, due_day, start_date)
    values (s_y, st, svc, 100, 10, hoje - 60) returning id into sub_y;

  -- 1. editar -------------------------------------------------------------------------------------------------------
  v := pg_temp.run_as(u_admin, 'aal1', format('select public.update_service_charge(%L, %L, 150, %L::date, %L)::text', s_x, c_aberta, hoje + 15, 'obs nova'));
  perform pg_temp.rec('1a não paga edita (1 linha)', v::jsonb->>'updated', '1');
  perform pg_temp.rec('1b valor, vencimento e observação gravados',
    (select (amount = 150)::text || '|' || (due_date - hoje)::text || '|' || description from public.service_charges where id = c_aberta), 'true|15|obs nova');
  v := pg_temp.run_as(u_admin, 'aal1', format('select public.update_service_charge(%L, %L, 150, %L::date, null)::text', s_x, c_paga, hoje));
  perform pg_temp.rec('1c paga não edita', v, 'ERR:22023:SVC_ALREADY_PAID');
  v := pg_temp.run_as(u_admin, 'aal1', format('select public.update_service_charge(%L, %L, 0, %L::date, null)::text', s_x, c_aberta, hoje));
  perform pg_temp.rec('1d valor zero recusado', v, 'ERR:22023:SVC_INVALID_AMOUNT');
  v := pg_temp.run_as(u_admin, 'aal1', format('select public.update_service_charge(%L, %L, 50, %L::date, null)::text', s_x, c_vencida, hoje + 5));
  perform pg_temp.rec('1e vencida com novo vencimento futuro volta a pending', (select status from public.service_charges where id = c_vencida), 'pending');
  v := pg_temp.run_as(u_admin, 'aal1', format('select public.update_service_charge(%L, %L, -10, %L::date, null)::text', s_x, c_aberta, hoje));
  perform pg_temp.rec('1f valor negativo recusado', v, 'ERR:22023:SVC_INVALID_AMOUNT');
  perform pg_temp.rec('1g recusas não gravaram (valor continua 150)', (select (amount = 150)::text from public.service_charges where id = c_aberta), 'true');

  -- 2. cancelar -----------------------------------------------------------------------------------------------------
  v := pg_temp.run_as(u_admin, 'aal1', format('select public.cancel_service_charge(%L, %L)::text', s_x, c_cancelar));
  perform pg_temp.rec('2a não paga cancela (1 linha)', v::jsonb->>'cancelled', '1');
  perform pg_temp.rec('2b linha continua, cancelada', (select status from public.service_charges where id = c_cancelar), 'cancelled');
  v := pg_temp.run_as(u_admin, 'aal1', format('select public.cancel_service_charge(%L, %L)::text', s_x, c_paga));
  perform pg_temp.rec('2c paga não cancela', v, 'ERR:22023:SVC_ALREADY_PAID');
  v := pg_temp.run_as(u_admin, 'aal1', format('select public.cancel_service_charge(%L, %L)::text', s_x, c_cancelar));
  perform pg_temp.rec('2d cancelada não cancela de novo', v, 'ERR:22023:SVC_CANCELLED');
  v := pg_temp.run_as(u_admin, 'aal1', format('select public.update_service_charge(%L, %L, 10, %L::date, null)::text', s_x, c_cancelar, hoje));
  perform pg_temp.rec('2e cancelada não edita', v, 'ERR:22023:SVC_CANCELLED');

  -- 3. estornar -----------------------------------------------------------------------------------------------------
  v := pg_temp.run_as(u_admin, 'aal1', format('select public.reverse_service_charge_payment(%L, %L)::text', s_x, c_aberta));
  perform pg_temp.rec('3a não paga não estorna', v, 'ERR:22023:SVC_NOT_PAID');
  v := pg_temp.run_as(u_admin, 'aal1', format('select public.reverse_service_charge_payment(%L, %L)::text', s_x, c_paga));
  perform pg_temp.rec('3b paga estorna (1 linha)', v::jsonb->>'reversed', '1');
  perform pg_temp.rec('3c volta a pending sem data nem forma de pagamento',
    (select status || '|' || coalesce(paid_date::text, 'null') || '|' || coalesce(payment_method, 'null') from public.service_charges where id = c_paga), 'pending|null|null');
  select count(*) into n_audit from public.audit_logs where table_name = 'service_charges' and record_id::text = c_paga::text;
  v := pg_temp.run_as(u_admin, 'aal1', format('select public.reverse_service_charge_payment(%L, %L)::text', s_x, c_paga));
  perform pg_temp.rec('3d repetir o estorno: erro, nada gravado', v, 'ERR:22023:SVC_NOT_PAID');
  perform pg_temp.rec('3e repetir o estorno: nenhuma linha nova de auditoria',
    (select (count(*) = n_audit)::text from public.audit_logs where table_name = 'service_charges' and record_id::text = c_paga::text), 'true');

  -- 4. cancelar assinatura ------------------------------------------------------------------------------------------
  v := pg_temp.run_as(u_admin, 'aal1', format('select public.cancel_student_service(%L, %L, true)::text', s_x, sub));
  perform pg_temp.rec('4a dry-run: 2 cobranças (hoje e futura), total 220', (v::jsonb->>'charges') || '|' || (v::jsonb->>'total'), '2|220');
  perform pg_temp.rec('4b dry-run não grava', (select active::text from public.student_services where id = sub), 'true');
  v := pg_temp.run_as(u_admin, 'aal1', format('select public.cancel_student_service(%L, %L)::text', s_x, sub));
  perform pg_temp.rec('4c cancela 2 cobranças', v::jsonb->>'charges', '2');
  perform pg_temp.rec('4d assinatura inativa, fim = hoje', (select active::text || '|' || (end_date = hoje)::text from public.student_services where id = sub), 'false|true');
  perform pg_temp.rec('4e vencida e paga permanecem; hoje e futura canceladas',
    (select string_agg(description || '=' || status, ' ' order by description) from public.service_charges where student_service_id = sub),
    'sub-amanha=cancelled sub-hoje=cancelled sub-paga=paid sub-vencida=overdue');
  v := pg_temp.run_as(u_admin, 'aal1', format('select public.cancel_student_service(%L, %L)::text', s_x, sub));
  perform pg_temp.rec('4f assinatura já cancelada', v, 'ERR:22023:SUB_ALREADY_CANCELLED');

  -- 5. papel e escola errados ---------------------------------------------------------------------------------------
  v := pg_temp.run_as(u_fin, 'aal1', format('select public.cancel_service_charge(%L, %L)::text', s_x, c_vencida));
  perform pg_temp.rec('5a professor recusado', v, 'ERR:42501:SVC_NOT_ALLOWED');
  v := pg_temp.run_as(u_admin, 'aal1', format('select public.cancel_service_charge(%L, %L)::text', s_y, c_y));
  perform pg_temp.rec('5b admin de X na escola Y recusado', v, 'ERR:42501:SVC_NOT_ALLOWED');
  v := pg_temp.run_as(u_admin, 'aal1', format('select public.cancel_service_charge(%L, %L)::text', s_x, c_y));
  perform pg_temp.rec('5c cobrança de Y pela escola X: não encontrada', v, 'ERR:22023:SVC_NOT_FOUND');
  v := pg_temp.run_as(u_admin, 'aal1', format('select public.cancel_student_service(%L, %L)::text', s_x, sub_y));
  perform pg_temp.rec('5d assinatura de Y pela escola X: não encontrada', v, 'ERR:22023:SUB_NOT_FOUND');
  perform pg_temp.rec('5e nada mudou em Y', (select status from public.service_charges where id = c_y), 'pending');

  -- 7. 2FA e master --------------------------------------------------------------------------------------------------
  update public.schools set require_2fa = true where id = s_x;
  v := pg_temp.run_as(u_admin, 'aal1', format('select public.cancel_service_charge(%L, %L)::text', s_x, c_vencida));
  perform pg_temp.rec('7a admin sem 2FA (aal1, escola exige) recusado', v, 'ERR:42501:MFA_REQUIRED');
  v := pg_temp.run_as(u_admin, 'aal2', format('select public.update_service_charge(%L, %L, 60, %L::date, null)::text', s_x, c_vencida, hoje + 5));
  perform pg_temp.rec('7b admin com 2FA (aal2) edita', v::jsonb->>'updated', '1');
  v := pg_temp.run_as(u_master, 'aal1', format('select public.cancel_service_charge(%L, %L)::text', s_y, c_y));
  perform pg_temp.rec('7c master sem 2FA recusado', v, 'ERR:42501:MFA_REQUIRED');
  perform pg_temp.rec('7d Y intacta depois das recusas', (select status from public.service_charges where id = c_y), 'pending');
  v := pg_temp.run_as(u_master, 'aal2', format('select public.cancel_service_charge(%L, %L)::text', s_y, c_y));
  perform pg_temp.rec('7e master com 2FA cancela em outra escola', v::jsonb->>'cancelled', '1');

  -- 6. auditoria ----------------------------------------------------------------------------------------------------
  perform pg_temp.rec('6a auditoria das mudanças em X (origem manual)',
    (select (count(*) > 0)::text from public.audit_logs where table_name = 'service_charges' and record_id::text = c_paga::text and action = 'update' and source = 'manual'), 'true');
  perform pg_temp.rec('6b auditoria do estorno tem antes paid e depois pending',
    (select string_agg((old_data->>'status') || '>' || (new_data->>'status'), ',') from public.audit_logs
      where table_name = 'service_charges' and record_id::text = c_paga::text and action = 'update'), 'paid>pending');

  -- 8. catálogo (dentro da transação, depois da migration) ------------------------------------------------------------
  perform pg_temp.rec('8a as 4 funções: security definer e search_path vazio',
    (select count(*)::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.prosecdef and p.proconfig = array['search_path=""']
        and p.proname in ('update_service_charge','cancel_service_charge','reverse_service_charge_payment','cancel_student_service')), '4');
  perform pg_temp.rec('8b anon sem EXECUTE nas 4',
    (select bool_or(has_function_privilege('anon', p.oid, 'execute'))::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname in ('update_service_charge','cancel_service_charge','reverse_service_charge_payment','cancel_student_service')), 'false');
end $$;

select n, cenario, got, esperado, ok from t_res order by n;

rollback;
