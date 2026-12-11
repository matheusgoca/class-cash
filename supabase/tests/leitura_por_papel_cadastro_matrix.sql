-- Matriz da leitura por papel (migration 20261211140000): alunos, turmas, vínculos, matrículas, notificações,
-- preferências, fila de e-mails, diretório de professores e o CHECK de papel em user_roles.
--
-- Tudo dentro de BEGIN ... ROLLBACK (nada persiste). Contas, escola B e linhas de apoio são FICTÍCIAS; a única escola
-- real usada é a de testes. Cada sondagem é desfeita logo depois de contar as linhas.
-- Para rodar: gerar um arquivo trocando @@ESCOLA@@ pelo id da escola de testes e as linhas marcadoras MIG e REV pelos
-- conteúdos da migration e da reversão (sem o begin/commit da reversão).
-- Saída: uma linha por célula, com o resultado antes, depois e após a reversão; "ok" deve ser true em todas.
-- Resultado: número de linhas alcançadas pela instrução, ou ERR:<sqlstate>.

begin;
set local lock_timeout = '5s';

create temp table t_res (fase text, n int, got text);
create temp table t_casos (n serial, grupo text, cenario text, k int, aal text, q text, antes text, depois text);

create function pg_temp.uid(k int) returns uuid language sql as $f$ select ('c8b00000-0000-0000-0000-' || lpad(k::text, 12, '0'))::uuid $f$;
create function pg_temp.teste() returns uuid language sql as $f$ select '@@ESCOLA@@'::uuid $f$;
create function pg_temp.escola_b() returns uuid language sql as $f$ select 'c8b00000-0000-0000-0000-0000000000a2'::uuid $f$;
create function pg_temp.id(k int) returns uuid language sql as $f$ select ('c8b00000-0000-0000-0000-' || lpad((1000 + k)::text, 12, '0'))::uuid $f$;

-- Contas: 1 suporte (com fator; casa na escola B) | 2 admin da escola de testes | 3 financeiro da escola de testes
--         4 membro da escola de testes SEM papel | 5 admin da escola B | 6 membro da escola de testes, ainda sem papel (para o CHECK)
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at)
select pg_temp.uid(k), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'leitura' || k || '@example.invalid', now(), now()
  from generate_series(1, 6) k;
insert into public.schools (id, name, segments, owner_user_id)
values (pg_temp.escola_b(), 'Escola Fictícia B', array['infantil'], pg_temp.uid(5));
update public.profiles set school_id = pg_temp.escola_b() where user_id in (pg_temp.uid(1), pg_temp.uid(5));
update public.profiles set school_id = pg_temp.teste() where user_id in (pg_temp.uid(2), pg_temp.uid(3), pg_temp.uid(4), pg_temp.uid(6));
update public.profiles set is_master_admin = true where user_id = pg_temp.uid(1);
insert into public.user_roles (user_id, role)
select pg_temp.uid(k), case when k = 3 then 'financial' else 'admin' end::public.app_role from unnest(array[1, 2, 3, 5]) k
  on conflict (user_id) do update set role = excluded.role;
delete from public.user_roles where user_id in (pg_temp.uid(4), pg_temp.uid(6));
insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at, friendly_name)
values (gen_random_uuid(), pg_temp.uid(1), 'totp', 'verified', now(), now(), 'matriz');

-- Dados de apoio (id(1) = escola de testes, id(2) = escola B)
insert into public.classes (id, school_id, name) values (pg_temp.id(1), pg_temp.teste(), 'Turma Fictícia T'), (pg_temp.id(2), pg_temp.escola_b(), 'Turma Fictícia B');
insert into public.students (id, school_id, full_name, birth_date)
values (pg_temp.id(1), pg_temp.teste(), 'Aluno Fictício T', date '2015-01-01'), (pg_temp.id(2), pg_temp.escola_b(), 'Aluno Fictício B', date '2015-01-01');
insert into public.enrollments (id, student_id, class_id) values (pg_temp.id(1), pg_temp.id(1), pg_temp.id(1)), (pg_temp.id(2), pg_temp.id(2), pg_temp.id(2));
insert into public.teachers (id, school_id, full_name, email) values (pg_temp.id(1), pg_temp.teste(), 'Professor Fictício T', 'prof-ficticio@example.invalid');
insert into public.class_teachers (id, school_id, class_id, teacher_id) values (pg_temp.id(1), pg_temp.teste(), pg_temp.id(1), pg_temp.id(1));
insert into public.notifications (id, school_id, user_id, event, reference_date, offset_days, item_count)
select pg_temp.id(10 + k), case when k in (1, 5) then pg_temp.escola_b() else pg_temp.teste() end, pg_temp.uid(k), 'tuition_due', date '2026-12-01', 0, 1
  from unnest(array[1, 2, 3, 4, 5]) k;
insert into public.notification_preferences (id, school_id, user_id, event, in_app, email, offset_days)
select pg_temp.id(20 + k), case when k in (1, 5) then pg_temp.escola_b() else pg_temp.teste() end, pg_temp.uid(k), 'tuition_due', true, false, 0
  from unnest(array[1, 2, 3, 4, 5]) k;
insert into public.notification_settings (school_id, user_id)
select case when k in (1, 5) then pg_temp.escola_b() else pg_temp.teste() end, pg_temp.uid(k) from unnest(array[1, 2, 3, 4, 5]) k;
insert into public.email_outbox (id, school_id, user_id, event, reference_date, status)
select pg_temp.id(30 + k), case when k in (1, 5) then pg_temp.escola_b() else pg_temp.teste() end, pg_temp.uid(k), 'tuition_due', date '2026-12-01', 'sent'
  from unnest(array[1, 2, 3, 4, 5]) k;

-- ===== Casos =====
-- {S1T}/{S1B} aluno da escola de testes / B; {C1T}/{C1B} turma; {E1T}/{E1B} matrícula; {CT} vínculo; {P1T} professor.
-- {N<k>} {P<k>} {O<k>} notificação, preferência e e-mail da conta k (preferência e e-mail vêm das linhas 20+k e 30+k).
-- Suporte em aal1 já é barrado pelo gate de 2FA existente em todas estas tabelas (inclusive na escola de casa): 0 antes e depois.
-- Cada linha: cenário, consulta, antes e depois para cada conta (1 suporte aal1 | 1 suporte aal2 | 2 admin T | 3 financeiro T | 4 sem papel T | 5 admin B | anônimo)
insert into t_casos (grupo, cenario, k, aal, q, antes, depois)
select g.grupo, p.nome, g.k, g.aal, p.q,
       (array[p.a_s1, p.a_s2, p.a_adm, p.a_fin, p.a_sem, p.a_b, p.a_an])[g.i],
       (array[p.d_s1, p.d_s2, p.d_adm, p.d_fin, p.d_sem, p.d_b, p.d_an])[g.i]
  from (values
    ('suporte aal1', 1, 'aal1', 1), ('suporte aal2', 1, 'aal2', 2), ('admin da escola de testes', 2, 'aal1', 3),
    ('financeiro da escola de testes', 3, 'aal1', 4), ('sem papel na escola de testes', 4, 'aal1', 5),
    ('admin de outra escola', 5, 'aal1', 6), ('anônimo', 0, 'aal1', 7)
  ) g(grupo, k, aal, i),
  (values
    -- nome, consulta, antes (s1 s2 adm fin sem b an), depois (s1 s2 adm fin sem b an)
    ('lê aluno da escola de testes',   'select 1 from public.students where id = ''{S1T}''',    '0','1','1','1','1','0','0',  '0','1','1','1','0','0','0'),
    ('lê aluno da escola B',           'select 1 from public.students where id = ''{S1B}''',    '0','1','0','0','0','1','0',  '0','1','0','0','0','1','0'),
    ('lê turma da escola de testes',   'select 1 from public.classes where id = ''{C1T}''',     '0','1','1','1','1','0','0',  '0','1','1','1','0','0','0'),
    ('lê turma da escola B',           'select 1 from public.classes where id = ''{C1B}''',     '0','1','0','0','0','1','0',  '0','1','0','0','0','1','0'),
    ('lê vínculo professor–turma',     'select 1 from public.class_teachers where id = ''{CT}''','0','1','1','1','1','0','0',  '0','1','1','1','0','0','0'),
    ('lê matrícula da escola de testes','select 1 from public.enrollments where id = ''{E1T}''', '0','1','1','1','1','0','0',  '0','1','1','1','0','0','0'),
    ('lê matrícula da escola B',       'select 1 from public.enrollments where id = ''{E1B}''', '0','1','0','0','0','1','0',  '0','1','0','0','0','1','0'),
    ('lê diretório de professores',    'select 1 from public.teachers_directory where id = ''{P1T}''','0','1','1','1','1','0','ERR:42501',  '0','1','1','1','0','0','ERR:42501'),
    ('lê a própria notificação',       'select 1 from public.notifications where user_id = ''{SELF}''', '0','1','1','1','1','1','0',  '0','1','1','1','0','1','0'),
    ('lê notificação de outra conta',  'select 1 from public.notifications where user_id = ''{U2}''',   '0','1','1','0','0','0','0',  '0','1','1','0','0','0','0'),
    ('lê a própria preferência',       'select 1 from public.notification_preferences where user_id = ''{SELF}''', '0','1','1','1','1','1','0',  '0','1','1','1','0','1','0'),
    ('lê preferência de outra conta',  'select 1 from public.notification_preferences where user_id = ''{U2}''',   '0','1','1','0','0','0','0',  '0','1','1','0','0','0','0'),
    ('lê a própria configuração',      'select 1 from public.notification_settings where user_id = ''{SELF}''', '0','1','1','1','1','1','0',  '0','1','1','1','0','1','0'),
    ('lê configuração de outra conta', 'select 1 from public.notification_settings where user_id = ''{U2}''',   '0','1','1','0','0','0','0',  '0','1','1','0','0','0','0'),
    ('lê o próprio e-mail na fila',    'select 1 from public.email_outbox where user_id = ''{SELF}''', '0','1','1','1','1','1','0',  '0','1','0','0','0','0','0'),
    ('lê e-mail de outra conta na fila','select 1 from public.email_outbox where user_id = ''{U2}''',  '0','1','1','0','0','0','0',  '0','1','0','0','0','0','0'),
    -- controles: o que o app usa continua igual (RPCs de notificação são SECURITY DEFINER; a escrita não muda)
    ('RPC list_notifications',         'select public.list_notifications(0, 20, null, false)', 'ERR:42501','1','1','1','1','1','ERR:42501',  'ERR:42501','1','1','1','1','1','ERR:42501'),
    ('cria turma (escrita)',           'insert into public.classes (school_id, name) values (public.get_user_school_id(), ''Nova turma'')', 'ERR:42501','1','1','1','ERR:42501','1','ERR:42501',  'ERR:42501','1','1','1','ERR:42501','1','ERR:42501')
  ) p(nome, q, a_s1, a_s2, a_adm, a_fin, a_sem, a_b, a_an, d_s1, d_s2, d_adm, d_fin, d_sem, d_b, d_an);

-- CHECK de papel (executado como dono, sem papel de sessão): k = -1
insert into t_casos (grupo, cenario, k, aal, q, antes, depois) values
  ('user_roles', 'grava papel teacher (insert)',   -1, 'aal1', 'insert into public.user_roles (user_id, role) values (''{U6}'', ''teacher'')',   '1', 'ERR:23514'),
  ('user_roles', 'muda para teacher (update)',     -1, 'aal1', 'update public.user_roles set role = ''teacher'' where user_id = ''{U3}''',       '1', 'ERR:23514'),
  ('user_roles', 'grava papel financial (insert)', -1, 'aal1', 'insert into public.user_roles (user_id, role) values (''{U6}'', ''financial'')', '1', '1'),
  ('user_roles', 'grava papel admin (update)',     -1, 'aal1', 'update public.user_roles set role = ''admin'' where user_id = ''{U3}''',         '1', '1');

-- ===== Execução =====
create function pg_temp.sonda(p_k int, p_aal text, p_sql text) returns text language plpgsql as $f$
declare v text; n bigint;
begin
  if p_k = 0 then
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    set local role anon;
  elsif p_k > 0 then
    perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.uid(p_k), 'aal', p_aal, 'role', 'authenticated')::text, true);
    set local role authenticated;
  end if;
  begin
    execute p_sql;
    get diagnostics n = row_count;
    raise exception using errcode = 'P0099', message = n::text;   -- desfaz o que a sondagem alterou
  exception
    when sqlstate 'P0099' then v := sqlerrm;
    when others then v := 'ERR:' || sqlstate;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return v;
end $f$;

create function pg_temp.roda(p_fase text) returns void language plpgsql as $f$
declare c record; q text;
begin
  for c in select * from t_casos order by n loop
    q := c.q;
    q := replace(q, '{S1T}', pg_temp.id(1)::text);  q := replace(q, '{S1B}', pg_temp.id(2)::text);
    q := replace(q, '{C1T}', pg_temp.id(1)::text);  q := replace(q, '{C1B}', pg_temp.id(2)::text);
    q := replace(q, '{E1T}', pg_temp.id(1)::text);  q := replace(q, '{E1B}', pg_temp.id(2)::text);
    q := replace(q, '{CT}',  pg_temp.id(1)::text);  q := replace(q, '{P1T}', pg_temp.id(1)::text);
    q := replace(q, '{SELF}', case when c.k > 0 then pg_temp.uid(c.k)::text else pg_temp.uid(2)::text end);
    q := replace(q, '{U2}', pg_temp.uid(2)::text);  q := replace(q, '{U3}', pg_temp.uid(3)::text);
    q := replace(q, '{U6}', pg_temp.uid(6)::text);
    insert into t_res values (p_fase, c.n, pg_temp.sonda(c.k, c.aal, q));
  end loop;
end $f$;

select pg_temp.roda('antes');

-- @@MIG@@

select pg_temp.roda('depois');

-- @@REV@@

select pg_temp.roda('reversao');

select c.n, c.grupo, c.cenario, a.got as antes, d.got as depois, r.got as reversao, c.antes as esp_antes, c.depois as esp_depois,
       coalesce(a.got = c.antes and d.got = c.depois and r.got = a.got, false) as ok
  from t_casos c
  left join t_res a on a.n = c.n and a.fase = 'antes'
  left join t_res d on d.n = c.n and d.fase = 'depois'
  left join t_res r on r.n = c.n and r.fase = 'reversao'
 order by c.n;

rollback;
