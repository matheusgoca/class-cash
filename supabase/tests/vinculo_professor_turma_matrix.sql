-- Matriz do vínculo professor–turma (migration 20261211120000).
--
-- Tudo dentro de BEGIN ... ROLLBACK (nada persiste). Contas, professores, turmas e a segunda escola são FICTÍCIOS,
-- criados aqui dentro; a escola usada é só a de testes.
-- Para rodar: gerar um arquivo trocando @@ESCOLA@@ pelo id da escola de testes.
-- Saída: uma linha por célula; "ok" deve ser true em todas.

begin;

create temp table t_res (n serial, fase text, cenario text, got text, esperado text, ok boolean);
create temp table t_ids (k text primary key, v uuid);
grant select, insert, update on t_ids to authenticated;

create function pg_temp.uid(k int) returns uuid language sql as $f$ select ('c7a00000-0000-0000-0000-' || lpad(k::text, 12, '0'))::uuid $f$;
create function pg_temp.teste() returns uuid language sql as $f$ select '@@ESCOLA@@'::uuid $f$;
create function pg_temp.outra() returns uuid language sql as $f$ select 'c7a00000-0000-0000-0000-0000000000a2'::uuid $f$;
create function pg_temp.prof(k int) returns uuid language sql as $f$ select ('c7a00000-0000-0000-0000-0000000000b' || k)::uuid $f$;

create function pg_temp.rec(p_fase text, p_cenario text, p_got text, p_esperado text) returns void language sql as $f$
  insert into t_res (fase, cenario, got, esperado, ok)
  values (p_fase, p_cenario, left(coalesce(p_got, '(nulo)'), 90), p_esperado,
          coalesce(p_got = p_esperado or (p_esperado like 'ERR:%' and p_got like p_esperado || '%'), false))
$f$;

-- Executa uma consulta de um valor como a conta k (sessão com 2FA).
create function pg_temp.como(k int, p_sql text) returns text language plpgsql as $f$
declare v text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.uid(k), 'aal', 'aal2', 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    execute p_sql into v;
  exception when others then v := 'ERR:' || sqlstate || ':' || sqlerrm;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return v;
end $f$;

-- 1 admin da escola de testes | 2 financeiro da escola de testes | 3 admin de outra escola | 4 master
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at)
select pg_temp.uid(k), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'vinculo' || k || '@example.invalid', now(), now()
  from generate_series(1, 4) k;
insert into public.schools (id, name, segments, owner_user_id)
values (pg_temp.outra(), 'Escola Vínculo B', array['infantil'], pg_temp.uid(3));
update public.profiles set school_id = pg_temp.teste() where user_id in (pg_temp.uid(1), pg_temp.uid(2));
update public.profiles set school_id = pg_temp.outra() where user_id = pg_temp.uid(3);
update public.profiles set is_master_admin = true where user_id = pg_temp.uid(4);
insert into public.user_roles (user_id, role) values (pg_temp.uid(1), 'admin'), (pg_temp.uid(2), 'financial')
  on conflict (user_id) do update set role = excluded.role;
insert into public.teachers (id, school_id, full_name, email, salary, status) values
  (pg_temp.prof(1), pg_temp.teste(), 'Professor Fictício 1', 'p1@example.invalid', 1111, 'active'),
  (pg_temp.prof(2), pg_temp.teste(), 'Professor Fictício 2', 'p2@example.invalid', 2222, 'active'),
  (pg_temp.prof(3), pg_temp.outra(), 'Professor Fictício 3', 'p3@example.invalid', 3333, 'active');

-- Como a tela: "Salários sem turma" = folha do mês menos os professores com vínculo que a conta enxerga.
create function pg_temp.sem_turma(k int) returns text language sql as $f$
  select pg_temp.como(k, format(
    $q$select (coalesce((select payroll from public.get_payroll_by_month(%1$L, current_date, current_date)), 0)
              - coalesce((select sum(t.salary) from public.teachers t
                           where t.school_id = %1$L and t.status = 'active'
                             and exists (select 1 from public.class_teachers ct where ct.teacher_id = t.id and ct.school_id = %1$L)), 0))::text$q$,
    pg_temp.teste()))
$f$;
-- Como a tela Turmas: professores que a conta enxerga na turma.
create function pg_temp.na_turma(k int, p_turma text) returns text language sql as $f$
  select pg_temp.como(k, format(
    'select count(t.id)::text from public.classes c join public.class_teachers ct on ct.class_id = c.id join public.teachers t on t.id = ct.teacher_id where c.id = %L',
    (select v from t_ids where k = p_turma)))
$f$;
create function pg_temp.gravado(p_turma text) returns text language sql as $f$
  select coalesce(string_agg(case when ct.school_id is null then 'sem escola' when ct.school_id = c.school_id then 'da turma' else 'outra' end, ',' order by ct.teacher_id), '-')
    from public.class_teachers ct join public.classes c on c.id = ct.class_id where c.id = (select v from t_ids where k = p_turma)
$f$;
-- Salva pela função como a conta k. p_turma é a chave em t_ids (cria se não existir).
create function pg_temp.salva(k int, p_turma text, p_escola uuid, p_prof uuid) returns text language plpgsql as $f$
declare r text;
begin
  r := pg_temp.como(salva.k, format(
    'select public.save_class_with_teachers(%L::uuid, %L::uuid, ''Turma Fictícia'', ''1'', null, 20, 100, null, ''#000000'', array[%L]::uuid[])::text',
    (select i.v from t_ids i where i.k = p_turma), p_escola, p_prof));
  if r like 'ERR:%' then return r; end if;
  insert into t_ids values (p_turma, r::uuid) on conflict do nothing;
  return 'salvo';
end $f$;

create temp table t_base as select pg_temp.sem_turma(1)::numeric as v;

-- Salvar de novo as mesmas turmas (caminho de edição) e criar outra (caminho de criação).
select pg_temp.rec('funcao', 'D1 admin edita a turma', pg_temp.salva(1, 'turma_admin', pg_temp.teste(), pg_temp.prof(1)), 'salvo');
select pg_temp.rec('funcao', 'D2 vínculo gravado', pg_temp.gravado('turma_admin'), 'da turma');
select pg_temp.rec('funcao', 'D3 admin vê o professor na turma', pg_temp.na_turma(1, 'turma_admin'), '1');
select pg_temp.rec('funcao', 'D4 salário passa a contar na turma (quanto)', ((select v from t_base) - pg_temp.sem_turma(1)::numeric)::int::text, '1111');
select pg_temp.rec('funcao', 'D5 financeiro edita e vê', pg_temp.salva(2, 'turma_fin', pg_temp.teste(), pg_temp.prof(2)) || ' ' || pg_temp.na_turma(2, 'turma_fin'), 'salvo 1');
select pg_temp.rec('funcao', 'D6 os dois salários passam a contar nas turmas', ((select v from t_base) - pg_temp.sem_turma(2)::numeric)::int::text, '3333');
select pg_temp.rec('funcao', 'D7 admin cria turma nova', pg_temp.salva(1, 'turma_nova', pg_temp.teste(), pg_temp.prof(1)) || ' ' || pg_temp.gravado('turma_nova'), 'salvo da turma');
select pg_temp.rec('funcao', 'D8 master vê', pg_temp.na_turma(4, 'turma_admin'), '1');
select pg_temp.rec('funcao', 'D9 outra escola não vê', pg_temp.na_turma(3, 'turma_admin'), '0');
select pg_temp.rec('funcao', 'D10 outra escola não vê o vínculo direto', pg_temp.como(3, format('select count(*)::text from public.class_teachers where class_id = %L', (select v from t_ids where k = 'turma_admin'))), '0');
select pg_temp.rec('funcao', 'D11 outra escola não salva na escola de testes', pg_temp.salva(3, 'invasao', pg_temp.teste(), pg_temp.prof(1)), 'ERR:P0001:Sem permissão');
select pg_temp.rec('funcao', 'D12 admin não salva em outra escola', pg_temp.salva(1, 'invasao', pg_temp.outra(), pg_temp.prof(3)), 'ERR:P0001:Sem permissão');
select pg_temp.rec('funcao', 'D13 master salva em outra escola: vínculo leva a escola da turma', pg_temp.salva(4, 'turma_b', pg_temp.outra(), pg_temp.prof(3)) || ' ' || pg_temp.gravado('turma_b'), 'salvo da turma');

-- ===== Nenhum vínculo sem a escola da turma =====
select pg_temp.rec('dados', 'E1 sem escola', (select count(*)::text from public.class_teachers where school_id is null), '0');
select pg_temp.rec('dados', 'E2 diferente da turma', (select count(*)::text from public.class_teachers ct join public.classes c on c.id = ct.class_id where ct.school_id is distinct from c.school_id), '0');

select n, fase, cenario, got, esperado, ok from t_res order by n;

rollback;
