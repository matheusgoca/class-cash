-- supabase/tests/payroll_inactive_since_matrix.sql
-- Matriz de "professor inativo desde". Migration: 20261206120000_professor_inativo_desde.sql.
-- Tudo dentro de BEGIN ... ROLLBACK: nada persiste. NUNCA remova o "rollback;". Dados 100% sintéticos (escola e professores
-- criados aqui); só o usuário master existente é usado como chamador (aal2), sem mudar perfil de ninguém.
-- Migration ainda NÃO aplicada: trocar a linha marcadora MIGRATION (sozinha na linha) pelo conteúdo do arquivo.
-- Migration já aplicada: npx supabase@2.117.0 db query --linked -f supabase/tests/payroll_inactive_since_matrix.sql
-- Saída: uma linha por verificação; "ok" deve ser true em TODAS.

begin;
set local lock_timeout = '3s';

-- @@MIGRATION@@

create temp table t_res (n serial, cenario text, got text, esperado text, ok boolean);

create function pg_temp.rec(p_cenario text, p_got text, p_esperado text) returns void language sql as $f$
  insert into t_res (cenario, got, esperado, ok)
  values (p_cenario, p_got, p_esperado, coalesce(p_got = p_esperado or (p_esperado like 'ERR:%' and p_got like p_esperado || '%'), false))
$f$;

-- chama a RPC como o master (aal2) e devolve "mês=folha mês=folha ..."
create function pg_temp.folha(p_uid uuid, p_school uuid, p_from date, p_to date) returns text language plpgsql as $f$
declare v text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    select string_agg(to_char(month, 'YYYY-MM') || '=' || trim_scale(payroll)::text, ' ' order by month) into v from public.get_payroll_by_month(p_school, p_from, p_to);
  exception when others then
    v := 'ERR:' || sqlstate || ':' || sqlerrm;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return v;
end $f$;

-- professor sintético; salário cheio redondo para somar de cabeça
create function pg_temp.prof(p_school uuid, p_nome text, p_salary numeric, p_status text, p_since date default null) returns uuid language plpgsql as $f$
declare v uuid;
begin
  insert into public.teachers (full_name, email, salary, status, school_id, inactive_since)
    values (p_nome, lower(p_nome) || '@matriz.test', p_salary, p_status, p_school, p_since) returning id into v;
  return v;
end $f$;

create function pg_temp.since(p_id uuid) returns text language sql as $f$ select coalesce(inactive_since::text, 'null') from public.teachers where id = p_id $f$;

do $$
declare
  u_master uuid; s uuid; s2 uuid; s3 uuid;
  a uuid; b uuid; c uuid; d uuid; e uuid; f uuid; g uuid; h uuid;
  v text;
begin
  perform set_config('request.jwt.claims', '', true);
  select p.user_id into u_master from public.profiles p where p.is_master_admin order by p.user_id limit 1;
  if u_master is null then raise exception 'master nao encontrado'; end if;
  delete from public.mfa_grace where user_id = u_master;
  insert into public.schools (name, owner_user_id) values ('Escola Matriz Folha', u_master) returning id into s;
  insert into public.schools (name, owner_user_id) values ('Escola Matriz Folha Outra', u_master) returning id into s2;
  perform set_config('app.audit_source', '', true);

  -- 0. a regra pura, nos limites (dia 1, meio do mês, último dia, sem data, ativo) -----------------------------------------
  perform pg_temp.rec('0a ativo entra em qualquer mês', public.teacher_in_payroll('active', null, date '2026-12-01')::text, 'true');
  perform pg_temp.rec('0b inativo em 15/12 entra em dezembro', public.teacher_in_payroll('inactive', date '2026-12-15', date '2026-12-01')::text, 'true');
  perform pg_temp.rec('0c inativo em 15/12 não entra em janeiro', public.teacher_in_payroll('inactive', date '2026-12-15', date '2027-01-01')::text, 'false');
  perform pg_temp.rec('0d inativo em 01/12 NÃO entra em dezembro', public.teacher_in_payroll('inactive', date '2026-12-01', date '2026-12-01')::text, 'false');
  perform pg_temp.rec('0e inativo em 31/01 entra em janeiro', public.teacher_in_payroll('inactive', date '2027-01-31', date '2027-01-01')::text, 'true');
  perform pg_temp.rec('0f inativo em 31/01 não entra em fevereiro', public.teacher_in_payroll('inactive', date '2027-01-31', date '2027-02-01')::text, 'false');
  perform pg_temp.rec('0g inativo sem data não entra em mês nenhum', public.teacher_in_payroll('inactive', null, date '2026-12-01')::text, 'false');
  perform pg_temp.rec('0h o dia do mês passado em p_month não muda a regra (dia 20 = mês de dezembro)', public.teacher_in_payroll('inactive', date '2026-12-15', date '2026-12-20')::text, 'true');
  perform pg_temp.rec('0i fevereiro bissexto: inativo em 29/02/2028 entra em fevereiro', public.teacher_in_payroll('inactive', date '2028-02-29', date '2028-02-01')::text, 'true');
  perform pg_temp.rec('0j fevereiro bissexto: inativo em 29/02/2028 não entra em março', public.teacher_in_payroll('inactive', date '2028-02-29', date '2028-03-01')::text, 'false');
  perform pg_temp.rec('0k fevereiro não bissexto: inativo em 28/02/2027 não entra em março', public.teacher_in_payroll('inactive', date '2027-02-28', date '2027-03-01')::text, 'false');

  -- 1. hoje em São Paulo, nunca UTC: 22h30 de SP em 31/12 já é 01/01 em UTC --------------------------------------------------
  perform pg_temp.rec('1a 22h30 de SP no último dia do mês (UTC já é o dia seguinte)', public.today_sp(timestamptz '2027-01-01 01:30:00+00')::text, '2026-12-31');
  perform pg_temp.rec('1b 02h30 UTC de 01/12 ainda é 30/11 em SP', public.today_sp(timestamptz '2026-12-01 02:30:00+00')::text, '2026-11-30');
  perform pg_temp.rec('1c meio-dia UTC é o mesmo dia', public.today_sp(timestamptz '2026-12-15 12:00:00+00')::text, '2026-12-15');

  perform pg_temp.rec('1d sem parâmetro, today_sp() é a data de agora em SP', (public.today_sp() = (now() at time zone 'America/Sao_Paulo')::date)::text, 'true');

  -- A partir daqui "hoje" é fixo (2030-01-01), para a matriz não depender do dia em que roda. Só vale dentro da transação.
  create or replace function public.today_sp(p_now timestamptz default now()) returns date language sql stable
    set search_path = public, pg_temp as $fx$ select date '2030-01-01' $fx$;

  -- 2. trigger: gravação da data (hoje = o hoje real de SP, via today_sp()) ---------------------------------------------------
  a := pg_temp.prof(s, 'ativo', 1000, 'active');
  perform pg_temp.rec('2a insert ativo: sem data', pg_temp.since(a), 'null');
  update public.teachers set status = 'inactive' where id = a;
  perform pg_temp.rec('2b ativo -> inativo sem data: grava hoje (SP)', pg_temp.since(a), public.today_sp()::text);
  update public.teachers set status = 'active' where id = a;
  perform pg_temp.rec('2c reativar apaga a data', pg_temp.since(a), 'null');
  update public.teachers set status = 'inactive' where id = a;
  perform pg_temp.rec('2d reinativar grava a data de novo', pg_temp.since(a), public.today_sp()::text);
  update public.teachers set status = 'active', inactive_since = date '2026-01-01' where id = a;
  perform pg_temp.rec('2e ativo com data informada: a data é apagada', pg_temp.since(a), 'null');

  b := pg_temp.prof(s, 'nasceu-inativo', 1000, 'inactive');
  perform pg_temp.rec('2f insert já inativo sem data: grava hoje (cobre a importação)', pg_temp.since(b), public.today_sp()::text);
  c := pg_temp.prof(s, 'explicita-insert', 1000, 'inactive', date '2026-03-10');
  perform pg_temp.rec('2g insert inativo com data explícita: respeita', pg_temp.since(c), '2026-03-10');

  d := pg_temp.prof(s, 'explicita-update', 1000, 'active');
  update public.teachers set status = 'inactive', inactive_since = date '2026-02-20' where id = d;
  perform pg_temp.rec('2h update para inativo com data explícita: respeita', pg_temp.since(d), '2026-02-20');
  update public.teachers set salary = 1200 where id = d;
  perform pg_temp.rec('2i editar outro campo do inativo não mexe na data', pg_temp.since(d), '2026-02-20');

  e := pg_temp.prof(s, 'legado-sem-data', 1000, 'inactive');
  update public.teachers set inactive_since = null where id = e;
  update public.teachers set salary = 1100 where id = e;
  perform pg_temp.rec('2j inativo antigo (data vazia) continua vazio ao editar outro campo (sem backfill)', pg_temp.since(e), 'null');

  -- 3. data no futuro é rejeitada -----------------------------------------------------------------------------------------
  begin
    perform pg_temp.prof(s, 'futuro-insert', 1000, 'inactive', public.today_sp() + 1);
    v := 'sem erro';
  exception when others then v := 'ERR:' || sqlstate || ':' || sqlerrm; end;
  perform pg_temp.rec('3a insert com data futura é rejeitado, em português', v, 'ERR:22023:A data de inativação do professor não pode ser no futuro.');
  begin
    update public.teachers set status = 'inactive', inactive_since = public.today_sp() + 30 where id = d;
    v := 'sem erro';
  exception when others then v := 'ERR:' || sqlstate || ':' || sqlerrm; end;
  perform pg_temp.rec('3b update com data futura é rejeitado', v, 'ERR:22023:A data de inativação do professor não pode ser no futuro.');
  begin
    update public.teachers set inactive_since = public.today_sp() where id = d;
    v := 'ok';
  exception when others then v := 'ERR'; end;
  perform pg_temp.rec('3c a data de hoje é aceita (o limite é "no futuro")', v, 'ok');

  -- 4. a folha por mês (RPC): cenário fixo, só datas fixas e salários redondos --------------------------------------------
  -- escola s2 isolada para os números
  perform pg_temp.prof(s2, 'p-ativo', 1000, 'active');                               -- entra sempre
  perform pg_temp.prof(s2, 'p-meio-mes', 2000, 'inactive', date '2026-12-15');       -- entra dez, sai em jan
  perform pg_temp.prof(s2, 'p-dia-1', 4000, 'inactive', date '2026-12-01');          -- não entra em dez
  perform pg_temp.prof(s2, 'p-mes-anterior', 8000, 'inactive', date '2026-11-20');   -- entra nov, não entra dez
  perform pg_temp.prof(s2, 'p-sem-data', 16000, 'inactive');
  update public.teachers set inactive_since = null where school_id = s2 and full_name = 'p-sem-data';
  perform pg_temp.prof(s2, 'p-virada', 32000, 'inactive', date '2026-12-31');        -- entra dez, não entra jan
  perform pg_temp.prof(s2, 'p-bissexto', 64000, 'inactive', date '2028-02-29');      -- entra fev/2028, não entra mar/2028

  perform pg_temp.rec('4a nov/2026: ativo + meio + dia1 + mês anterior + virada + bissexto (sem o sem-data)',
    pg_temp.folha(u_master, s2, date '2026-11-01', date '2026-11-30'), '2026-11=111000');
  perform pg_temp.rec('4b dez/2026: ativo + meio-mês + virada + bissexto (dia 1 e mês anterior saem)',
    pg_temp.folha(u_master, s2, date '2026-12-01', date '2026-12-31'), '2026-12=99000');
  perform pg_temp.rec('4c jan/2027 (virada de ano): só ativo + bissexto',
    pg_temp.folha(u_master, s2, date '2027-01-01', date '2027-01-01'), '2027-01=65000');
  perform pg_temp.rec('4d intervalo de 3 meses atravessando o ano, uma linha por mês',
    pg_temp.folha(u_master, s2, date '2026-11-15', date '2027-01-20'), '2026-11=111000 2026-12=99000 2027-01=65000');
  perform pg_temp.rec('4e fevereiro de 2028 (bissexto): o do dia 29/02 ainda entra',
    pg_temp.folha(u_master, s2, date '2028-02-01', date '2028-02-29'), '2028-02=65000');
  perform pg_temp.rec('4f março de 2028: o do dia 29/02 saiu',
    pg_temp.folha(u_master, s2, date '2028-03-01', date '2028-03-31'), '2028-03=1000');
  insert into public.schools (name, owner_user_id) values ('Escola Matriz Folha Vazia', u_master) returning id into s3;
  perform pg_temp.rec('4g escola sem professor: folha zero', pg_temp.folha(u_master, s3, date '2026-01-01', date '2026-01-31'), '2026-01=0');

  -- reativar volta a entrar em todos os meses
  update public.teachers set status = 'active' where school_id = s2 and full_name = 'p-mes-anterior';
  perform pg_temp.rec('4h reativado (era o de nov): entra em dez e jan com salário cheio',
    pg_temp.folha(u_master, s2, date '2026-12-01', date '2027-01-01'), '2026-12=107000 2027-01=73000');

  -- 5. permissões e validação de entrada ----------------------------------------------------------------------------------
  perform pg_temp.rec('5a intervalo invertido é rejeitado', pg_temp.folha(u_master, s2, date '2027-01-01', date '2026-12-01'), 'ERR:22023');
  perform pg_temp.rec('5b mais de 60 meses é rejeitado', pg_temp.folha(u_master, s2, date '2020-01-01', date '2026-01-01'), 'ERR:22023');
  perform pg_temp.rec('5c exatamente 60 meses é aceito', (pg_temp.folha(u_master, s2, date '2026-01-01', date '2030-12-01') not like 'ERR:%')::text, 'true');
  -- chamador sem escola e sem master: nega
  perform set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'aal', 'aal2', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    perform * from public.get_payroll_by_month(s2, date '2026-12-01', date '2026-12-01');
    v := 'sem erro';
  exception when others then v := 'ERR:' || sqlstate; end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform pg_temp.rec('5d usuário desconhecido (sem escola, não master) é negado', v, 'ERR:42501');
  perform pg_temp.rec('5e anon não executa a RPC', has_function_privilege('anon', 'public.get_payroll_by_month(uuid,date,date)', 'execute')::text, 'false');
  perform pg_temp.rec('5f authenticated executa a RPC', has_function_privilege('authenticated', 'public.get_payroll_by_month(uuid,date,date)', 'execute')::text, 'true');

  -- 6. auditoria: a coluna nova entra no log pela trigger genérica ---------------------------------------------------------
  perform pg_temp.rec('6a a auditoria registrou a inativação com a data', (select count(*) > 0 from public.audit_logs l
      where l.table_name = 'teachers' and l.record_id = b and l.new_data->>'inactive_since' is not null)::text, 'true');
end $$;

select n, cenario, got, esperado, ok from t_res order by n;

rollback;
