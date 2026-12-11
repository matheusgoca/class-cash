-- Matriz do segundo fator nos poderes de suporte e na escrita das tabelas de cadastro (migration 20261211130000).
--
-- Tudo dentro de BEGIN ... ROLLBACK (nada persiste). Contas, convite, relatório, anexo e as outras escolas são
-- FICTÍCIOS; a única escola real usada é a de testes. Cada sondagem é desfeita logo depois de contar as linhas.
-- Para rodar: gerar um arquivo trocando @@ESCOLA@@ pelo id da escola de testes e as linhas marcadoras MIG e REV pelos
-- conteúdos da migration e da reversão (sem o begin/commit da reversão).
-- Saída: uma linha por célula, com o resultado antes, depois e após a reversão; "ok" deve ser true em todas.
-- Resultado: número de linhas alcançadas pela instrução, ou ERR:<sqlstate>.

begin;
set local lock_timeout = '5s';

create temp table t_res (fase text, n int, got text);
create temp table t_casos (n serial, grupo text, cenario text, k int, aal text, exige boolean, q text, antes text, depois text);

create function pg_temp.uid(k int) returns uuid language sql as $f$ select ('c7b00000-0000-0000-0000-' || lpad(k::text, 12, '0'))::uuid $f$;
create function pg_temp.teste() returns uuid language sql as $f$ select '@@ESCOLA@@'::uuid $f$;
create function pg_temp.escola_b() returns uuid language sql as $f$ select 'c7b00000-0000-0000-0000-0000000000a2'::uuid $f$;
create function pg_temp.escola_c() returns uuid language sql as $f$ select 'c7b00000-0000-0000-0000-0000000000a3'::uuid $f$;

-- Contas: 1 suporte com fator | 2 suporte sem fator, em carência | 3 suporte sem fator e sem carência
--         4 admin da escola de testes | 5 financeiro da escola de testes | 6 admin/dono da escola B
--         7 dono da escola C | 8 admin da escola de testes sem fator, em carência | 9 idem, sem carência
--         10 membro da escola de testes ainda sem papel
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at)
select pg_temp.uid(k), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'fator' || k || '@example.invalid', now(), now()
  from generate_series(1, 10) k;
insert into public.schools (id, name, segments, owner_user_id) values
  (pg_temp.escola_b(), 'Escola Fictícia B', array['infantil'], pg_temp.uid(6)),
  (pg_temp.escola_c(), 'Escola Fictícia C', array['infantil'], pg_temp.uid(7));
update public.profiles set school_id = pg_temp.escola_b() where user_id in (pg_temp.uid(1), pg_temp.uid(2), pg_temp.uid(3), pg_temp.uid(6));
update public.profiles set school_id = pg_temp.escola_c() where user_id = pg_temp.uid(7);
update public.profiles set school_id = pg_temp.teste() where user_id in (pg_temp.uid(4), pg_temp.uid(5), pg_temp.uid(8), pg_temp.uid(9), pg_temp.uid(10));
update public.profiles set is_master_admin = true where user_id in (pg_temp.uid(1), pg_temp.uid(2), pg_temp.uid(3));
insert into public.user_roles (user_id, role)
select pg_temp.uid(k), case when k = 5 then 'financial' else 'admin' end::public.app_role from generate_series(1, 9) k
  on conflict (user_id) do update set role = excluded.role;
insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at, friendly_name)
select gen_random_uuid(), pg_temp.uid(k), 'totp', 'verified', now(), now(), 'matriz' || k from unnest(array[1, 4, 5, 6, 7]) k;

insert into public.invitations (id, email, role, school_id, status)
values ('c7b00000-0000-0000-0000-0000000000d1', 'convite-ficticio@example.invalid', 'financial', pg_temp.teste(), 'pending');
insert into public.debug_reports (id, school_id, user_id, comment, page_url)
values ('c7b00000-0000-0000-0000-0000000000d2', pg_temp.teste(), pg_temp.uid(4), 'ficticio', '/x');
insert into storage.objects (bucket_id, name) values ('debug-reports', pg_temp.teste() || '/ficticio-matriz/screenshot.png');

-- ===== Casos =====
-- {T} escola de testes, {B}/{C} escolas fictícias, {SELF} a própria conta, {U4}/{U5}/{U10} contas da escola de testes.
-- Suporte (conta 1, com fator): aal1 e aal2.
insert into t_casos (grupo, cenario, k, aal, exige, q, antes, depois)
select g.grupo, p.nome, g.k, g.aal, false, p.q,
       case g.grupo when 'suporte aal1' then p.a1 else p.a2 end,
       case g.grupo when 'suporte aal1' then p.d1 else p.d2 end
  from (values ('suporte aal1', 1, 'aal1'), ('suporte aal2', 1, 'aal2')) g(grupo, k, aal),
  (values
    ('is_master_admin()',               'select 1 where public.is_master_admin()',                                                '1','0', '1','1'),
    ('lê outra escola',                 'select 1 from public.schools where id = ''{T}''',                                        '1','0', '1','1'),
    ('lê perfil de outra escola',       'select 1 from public.profiles where user_id = ''{U4}''',                                 '1','0', '1','1'),
    ('lê papel de outra escola',        'select 1 from public.user_roles where user_id = ''{U4}''',                               '1','0', '1','1'),
    ('lê alunos de outra escola',       'select 1 from public.students where school_id = ''{T}'' limit 1',                        '0','0', '1','1'),
    ('altera outra escola',             'update public.schools set name = name where id = ''{T}''',                               '1','0', '1','1'),
    ('altera a própria escola',         'update public.schools set name = name where id = ''{B}''',                               '1','0', '1','1'),
    ('altera papel em outra escola',    'update public.user_roles set role = role where user_id = ''{U5}''',                      '1','0', '1','1'),
    ('lê convite de outra escola',      'select 1 from public.invitations where id = ''c7b00000-0000-0000-0000-0000000000d1''',   '1','0', '1','1'),
    ('cria convite',                    'insert into public.invitations (email, role, school_id) values (''novo@example.invalid'', ''financial'', ''{T}'')', '1','ERR:42501', '1','1'),
    ('apaga convite',                   'delete from public.invitations where id = ''c7b00000-0000-0000-0000-0000000000d1''',     '1','0', '1','1'),
    ('lê relatório de bug',             'select 1 from public.debug_reports where id = ''c7b00000-0000-0000-0000-0000000000d2''', '1','0', '1','1'),
    ('resolve relatório de bug',        'update public.debug_reports set status = ''resolved'' where id = ''c7b00000-0000-0000-0000-0000000000d2''', '1','0', '1','1'),
    ('envia relatório em outra escola', 'insert into public.debug_reports (school_id, user_id, comment, page_url) values (''{T}'', ''{SELF}'', ''x'', ''/x'')', '1','ERR:42501', '1','1'),
    ('lê anexo',                        'select 1 from storage.objects where bucket_id = ''debug-reports'' and name = ''{T}/ficticio-matriz/screenshot.png''', '1','0', '1','1'),
    ('envia anexo em outra escola',     'insert into storage.objects (bucket_id, name) values (''debug-reports'', ''{T}/x/y.png'')', '1','ERR:42501', '1','1'),
    ('altera o próprio perfil',         'update public.profiles set full_name = full_name where user_id = ''{SELF}''',            '1','0', '1','1'),
    ('RPC em outra escola',             'select * from public.get_payroll_by_month(''{T}'', date ''2026-11-01'', date ''2026-11-01'')', 'ERR:42501','ERR:42501', '1','1')
  ) p(nome, q, a1, d1, a2, d2);

-- Login, desafio e ativação: precisam continuar iguais em aal1 para qualquer conta.
insert into t_casos (grupo, cenario, k, aal, exige, q, antes, depois)
select 'entrada ' || g.nome, p.nome, g.k, 'aal1', g.exige, p.q, '1', '1'
  from (values ('suporte com fator', 1, false), ('suporte em carência', 2, false), ('suporte sem carência', 3, false),
               ('admin com fator', 4, true), ('admin sem fator', 9, true), ('financeiro', 5, true)) g(nome, k, exige),
  (values
    ('lê o próprio perfil',  'select 1 from public.profiles where user_id = ''{SELF}'''),
    ('lê a própria escola',  'select 1 from public.schools s join public.profiles p on p.school_id = s.id where p.user_id = ''{SELF}'''),
    ('lê o próprio papel',   'select 1 from public.user_roles where user_id = ''{SELF}'''),
    ('chama start_mfa_grace','select public.start_mfa_grace()')
  ) p(nome, q);

insert into t_casos (grupo, cenario, k, aal, exige, q, antes, depois) values
  ('entrada suporte sem carência', 'ativou o 2FA (aal2): volta a ter os poderes', 3, 'aal2', false, 'select 1 where public.is_master_admin()', '1', '1'),
  -- Suporte sem fator
  ('suporte em carência', 'is_master_admin()',                 2, 'aal1', false, 'select 1 where public.is_master_admin()', '1', '0'),
  ('suporte em carência', 'lê outra escola',                   2, 'aal1', false, 'select 1 from public.schools where id = ''{T}''', '1', '0'),
  ('suporte em carência', 'lê alunos de outra escola',         2, 'aal1', false, 'select 1 from public.students where school_id = ''{T}'' limit 1', '1', '0'),
  ('suporte em carência', 'altera outra escola',               2, 'aal1', false, 'update public.schools set name = name where id = ''{T}''', '1', '0'),
  ('suporte em carência', 'altera o próprio perfil',           2, 'aal1', false, 'update public.profiles set full_name = full_name where user_id = ''{SELF}''', '1', '1'),
  ('suporte sem carência', 'lê outra escola',                  3, 'aal1', false, 'select 1 from public.schools where id = ''{T}''', '1', '0'),
  ('suporte sem carência', 'altera outra escola',              3, 'aal1', false, 'update public.schools set name = name where id = ''{T}''', '1', '0'),
  ('suporte sem carência', 'altera o próprio perfil',          3, 'aal1', false, 'update public.profiles set full_name = full_name where user_id = ''{SELF}''', '1', '0');

-- Escola de testes: admin e financeiro, sem e com exigência de 2FA.
insert into t_casos (grupo, cenario, k, aal, exige, q, antes, depois)
select g.grupo, p.nome, g.k, g.aal, g.exige, p.q,
       (string_to_array(case p.ref when 'dados' then g.a_dados when 'esc' then g.a_cad else g.a_conv end, '|'))[1],
       (string_to_array(case p.ref when 'dados' then g.d_dados when 'esc' then g.d_cad else g.d_conv end, '|'))[1]
  from (values
    -- grupo, conta, aal, exige, dados(antes,depois), cadastro(antes,depois), apagar convite(antes,depois)
    ('admin, escola não exige, aal1',     4, 'aal1', false, '1','1', '1','1', '1','1'),
    ('financeiro, escola não exige, aal1',5, 'aal1', false, '1','1', '1','1', '0','0'),
    ('admin, escola exige, aal1',         4, 'aal1', true,  '0','0', '1','0', '1','0'),
    ('admin, escola exige, aal2',         4, 'aal2', true,  '1','1', '1','1', '1','1'),
    ('financeiro, escola exige, aal1',    5, 'aal1', true,  '1','1', '1','1', '0','0'),
    ('admin em carência, escola exige',   8, 'aal1', true,  '1','1', '1','1', '1','1'),
    ('admin sem carência, escola exige',  9, 'aal1', true,  '0','0', '1','0', '1','0')
  ) g(grupo, k, aal, exige, a_dados, d_dados, a_cad, d_cad, a_conv, d_conv),
  (values
    ('dados',  'lê alunos',              'select 1 from public.students where school_id = ''{T}'' limit 1'),
    ('esc',    'altera o próprio perfil','update public.profiles set full_name = full_name where user_id = ''{SELF}'''),
    ('esc',    'envia relatório de bug', 'insert into public.debug_reports (school_id, user_id, comment, page_url) values (''{T}'', ''{SELF}'', ''x'', ''/x'')'),
    ('esc',    'envia anexo',            'insert into storage.objects (bucket_id, name) values (''debug-reports'', ''{T}/x/y.png'')'),
    ('conv',   'apaga convite',          'delete from public.invitations where id = ''c7b00000-0000-0000-0000-0000000000d1''')
  ) p(ref, nome, q);
-- No envio de relatório e anexo a recusa aparece como erro, não como zero linhas.
update t_casos set depois = 'ERR:42501'
 where cenario in ('envia relatório de bug', 'envia anexo') and depois = '0';

insert into t_casos (grupo, cenario, k, aal, exige, q, antes, depois)
select g.grupo, 'altera papel de um membro', g.k, g.aal, g.exige, 'update public.user_roles set role = role where user_id = ''{U5}''', g.a, g.d
  from (values ('admin, escola não exige, aal1', 4, 'aal1', false, '1', '1'), ('admin, escola exige, aal1', 4, 'aal1', true, '0', '0'),
               ('admin, escola exige, aal2', 4, 'aal2', true, '1', '1'), ('admin em carência, escola exige', 8, 'aal1', true, '1', '1'),
               ('admin sem carência, escola exige', 9, 'aal1', true, '0', '0')) g(grupo, k, aal, exige, a, d);

insert into t_casos (grupo, cenario, k, aal, exige, q, antes, depois)
select g.grupo, 'atribui papel a um membro', g.k, g.aal, g.exige,
       'insert into public.user_roles (user_id, role) values (''{U10}'', ''financial'')', g.a, g.d
  from (values ('admin, escola não exige, aal1', 4, 'aal1', false, '1', '1'), ('admin, escola exige, aal1', 4, 'aal1', true, 'ERR:42501', 'ERR:42501'),
               ('admin, escola exige, aal2', 4, 'aal2', true, '1', '1'), ('admin em carência, escola exige', 8, 'aal1', true, '1', '1'),
               ('admin sem carência, escola exige', 9, 'aal1', true, 'ERR:42501', 'ERR:42501'), ('suporte aal1', 1, 'aal1', false, '1', 'ERR:42501'),
               ('suporte aal2', 1, 'aal2', false, '1', '1')) g(grupo, k, aal, exige, a, d);

insert into t_casos (grupo, cenario, k, aal, exige, q, antes, depois)
select g.grupo, 'altera a escola', 7, g.aal, g.exige, 'update public.schools set name = name where id = ''{C}''', g.a, g.d
  from (values ('dono, escola não exige, aal1', 'aal1', false, '1', '1'), ('dono, escola exige, aal1', 'aal1', true, '1', '0'),
               ('dono, escola exige, aal2', 'aal2', true, '1', '1')) g(grupo, aal, exige, a, d);

-- Outra escola: nada muda e nada alcança a escola de testes.
insert into t_casos (grupo, cenario, k, aal, exige, q, antes, depois)
select 'admin de outra escola, ' || a.aal, p.nome, 6, a.aal, false, p.q, p.r, p.r
  from (values ('aal1'), ('aal2')) a(aal),
  (values
    ('lê a escola de testes',     'select 1 from public.schools where id = ''{T}''', '0'),
    ('altera a escola de testes', 'update public.schools set name = name where id = ''{T}''', '0'),
    ('altera papel',              'update public.user_roles set role = role where user_id = ''{U5}''', '0'),
    ('lê convite',                'select 1 from public.invitations where school_id = ''{T}''', '0'),
    ('envia relatório',           'insert into public.debug_reports (school_id, user_id, comment, page_url) values (''{T}'', ''{SELF}'', ''x'', ''/x'')', 'ERR:42501'),
    ('envia anexo',               'insert into storage.objects (bucket_id, name) values (''debug-reports'', ''{T}/x/y.png'')', 'ERR:42501')
  ) p(nome, q, r);

-- Anônimo (conta 0).
insert into t_casos (grupo, cenario, k, aal, exige, q, antes, depois)
select 'anônimo', p.nome, 0, 'aal1', false, p.q, p.r, p.r
  from (values
    ('lê escola',     'select 1 from public.schools where id = ''{T}''', '0'),
    ('altera escola', 'update public.schools set name = name where id = ''{T}''', '0'),
    ('altera perfil', 'update public.profiles set full_name = full_name where user_id = ''{U4}''', '0'),
    ('altera papel',  'update public.user_roles set role = role where user_id = ''{U5}''', '0'),
    ('cria convite',  'insert into public.invitations (email, role, school_id) values (''novo@example.invalid'', ''financial'', ''{T}'')', 'ERR:42501'),
    ('envia relatório','insert into public.debug_reports (school_id, user_id, comment, page_url) values (''{T}'', ''{U4}'', ''x'', ''/x'')', 'ERR:42501'),
    ('envia anexo',   'insert into storage.objects (bucket_id, name) values (''debug-reports'', ''{T}/x/y.png'')', 'ERR:42501')
  ) p(nome, q, r);

-- ===== Execução =====
create function pg_temp.sonda(p_k int, p_aal text, p_sql text) returns text language plpgsql as $f$
declare v text; n bigint;
begin
  if p_k = 0 then
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    set local role anon;
  else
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
declare c record; v_atual boolean := null; q text;
begin
  for c in select * from t_casos order by exige, n loop
    if v_atual is distinct from c.exige then
      update public.schools set require_2fa = c.exige where id in (pg_temp.teste(), pg_temp.escola_c());
      delete from public.mfa_grace where user_id in (select pg_temp.uid(k) from generate_series(1, 10) k);
      insert into public.mfa_grace (user_id, grace_until) select pg_temp.uid(k), now() + interval '7 days' from unnest(array[2, 8]) k;
      v_atual := c.exige;
    end if;
    q := replace(replace(replace(replace(replace(replace(c.q,
           '{T}', pg_temp.teste()::text), '{B}', pg_temp.escola_b()::text), '{C}', pg_temp.escola_c()::text),
           '{SELF}', pg_temp.uid(c.k)::text), '{U4}', pg_temp.uid(4)::text), '{U5}', pg_temp.uid(5)::text);
    q := replace(q, '{U10}', pg_temp.uid(10)::text);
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
