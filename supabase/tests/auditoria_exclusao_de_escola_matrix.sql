-- Matriz da auditoria na exclusão de escola (migration 20261210130000).
--
-- Tudo dentro de BEGIN ... ROLLBACK (nada persiste). Contas e escolas são FICTÍCIAS, criadas aqui dentro.
-- Para rodar antes de aplicar: gerar um arquivo trocando a linha marcadora MIG pelo conteúdo da migration e a linha
-- marcadora REV pelo conteúdo de docs/db/reversao_auditoria_exclusao_de_escola.sql. Com a migration já aplicada,
-- tirar as duas linhas marcadoras e as fases "antes" e "reversao".
-- Saída: uma linha por célula; "ok" deve ser true em todas.

begin;

create temp table t_res (n serial, fase text, cenario text, got text, esperado text, ok boolean);

-- Chamada de cliente. p_keep = false desfaz o que a sonda gravou. Devolve linhas afetadas ou 'ERR:<sqlstate>:<mensagem>'.
create function pg_temp.run(p_uid uuid, p_sql text, p_keep boolean default false, p_aal text default 'aal2') returns text language plpgsql as $f$
declare v text; n int := 0;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'aal', p_aal, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    execute p_sql;
    get diagnostics n = row_count;
    v := n::text;
    if not p_keep then raise exception 'probe_rollback'; end if;
  exception when others then
    if sqlerrm <> 'probe_rollback' then v := 'ERR:' || sqlstate || ':' || sqlerrm; end if;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return v;
end $f$;

create function pg_temp.rec(p_fase text, p_cenario text, p_got text, p_esperado text) returns void language sql as $f$
  insert into t_res (fase, cenario, got, esperado, ok)
  values (p_fase, p_cenario, left(coalesce(p_got, '(nulo)'), 90), p_esperado,
          coalesce(p_got = p_esperado or (p_esperado like 'ERR:%' and p_got like p_esperado || '%'), false))
$f$;

create function pg_temp.uid(k int) returns uuid language sql as $f$ select ('c5d00000-0000-0000-0000-' || lpad(k::text, 12, '0'))::uuid $f$;
create function pg_temp.esc(k int) returns uuid language sql as $f$ select ('c5d00000-0000-0000-0000-0000000000a' || k)::uuid $f$;
create function pg_temp.del(k int) returns text language sql as $f$ select format('delete from public.schools where id = %L', pg_temp.esc(k)) $f$;

-- 1 master | 2 admin da escola 1 (fica) | 3 dono da escola 2 (vazia), mas vinculado à escola 1
-- 4 dono da escola 3 (com convite pendente) | 5 dono da escola 4 (para a reversão)
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at)
select pg_temp.uid(k), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'matriz-del' || k || '@example.invalid', now()
from generate_series(1, 5) k;
update public.profiles set is_master_admin = true where user_id = pg_temp.uid(1);

insert into public.schools (id, name, segments, owner_user_id)
select pg_temp.esc(e), 'Escola Matriz ' || e, array['infantil'], pg_temp.uid(u)
from (values (1, 2), (2, 3), (3, 4), (4, 5)) v(e, u);
update public.profiles set school_id = pg_temp.esc(1) where user_id in (pg_temp.uid(2), pg_temp.uid(3));
insert into public.invitations (email, role, school_id, invited_by, status)
values ('matriz-del9@example.invalid', 'financial', pg_temp.esc(3), pg_temp.uid(1), 'pending');

-- Retrato da escola que fica: linha da escola, perfis, papéis e quantidade de auditoria.
create function pg_temp.retrato() returns text language sql as $f$
  select md5(
    (select to_jsonb(s)::text from public.schools s where s.id = pg_temp.esc(1))
    || (select string_agg(to_jsonb(p)::text, '' order by p.user_id) from public.profiles p where p.school_id = pg_temp.esc(1))
    || (select string_agg(r.user_id::text || r.role::text, '' order by r.user_id) from public.user_roles r where r.user_id in (pg_temp.uid(2), pg_temp.uid(3)))
    || (select count(*)::text from public.audit_logs where school_id = pg_temp.esc(1)))
$f$;
create temp table t_antes as select pg_temp.retrato() as r,
  (select count(*) from public.audit_logs where school_id = pg_temp.esc(2)) as aud_esc2;

select pg_temp.rec('antes', 'A1 master exclui escola vazia', pg_temp.run(pg_temp.uid(1), pg_temp.del(2)), 'ERR:23503:');

-- @@MIG@@

select pg_temp.rec('depois', 'D1 admin de outra escola não exclui (0 linhas)', pg_temp.run(pg_temp.uid(2), pg_temp.del(2)), '0');
select pg_temp.rec('depois', 'D2 master exclui escola vazia', pg_temp.run(pg_temp.uid(1), pg_temp.del(2), true), '1');
select pg_temp.rec('depois', 'D3 escola não existe mais', (select count(*)::text from public.schools where id = pg_temp.esc(2)), '0');
select pg_temp.rec('depois', 'D4 exclusão registrada: school_id nulo, autor e old_data',
  (select format('%s|%s|%s|%s|%s|%s', count(*), bool_and(school_id is null), bool_and(actor_user_id = pg_temp.uid(1)),
                 bool_and(is_master_action), max(old_data ->> 'name'), bool_and(new_data is null))
     from public.audit_logs where table_name = 'schools' and action = 'delete' and record_id = pg_temp.esc(2)),
  '1|t|t|t|Escola Matriz 2|t');
select pg_temp.rec('depois', 'D5 auditoria anterior da escola continua (FK deixa nulo)',
  (select count(*)::text from public.audit_logs where record_id = pg_temp.esc(2) and action = 'insert' and school_id is null),
  (select case when aud_esc2 > 0 then '1' else 'cenário sem auditoria anterior' end from t_antes));
select pg_temp.rec('depois', 'D6 escola que fica: nada mudou', (select (pg_temp.retrato() = r)::text from t_antes), 'true');
select pg_temp.rec('depois', 'D7 dono segue na escola 1 como admin',
  (select (p.school_id = pg_temp.esc(1))::text || '|' || r.role::text from public.profiles p join public.user_roles r using (user_id) where p.user_id = pg_temp.uid(3)),
  'true|admin');
select pg_temp.rec('depois', 'D8 admin de escola não lê o registro da exclusão',
  pg_temp.run(pg_temp.uid(2), format('select 1 from public.audit_logs where record_id = %L and action = ''delete''', pg_temp.esc(2))), '0');

-- Sem mudança nos outros casos.
update public.schools set name = 'Escola Matriz 1b' where id = pg_temp.esc(1);
select pg_temp.rec('depois', 'D9 update de escola continua gravando o school_id',
  (select count(*)::text from public.audit_logs where table_name = 'schools' and action = 'update' and school_id = pg_temp.esc(1)), '1');
delete from public.invitations where school_id = pg_temp.esc(1);
insert into public.invitations (email, role, school_id, invited_by, status)
values ('matriz-del8@example.invalid', 'financial', pg_temp.esc(1), pg_temp.uid(1), 'pending');
delete from public.invitations where email = 'matriz-del8@example.invalid';
select pg_temp.rec('depois', 'D10 delete em outra tabela continua gravando o school_id',
  (select count(*)::text from public.audit_logs where table_name = 'invitations' and action = 'delete' and school_id = pg_temp.esc(1)), '1');

-- Limite conhecido: filho auditado apagado em cascata ainda barra a exclusão.
select pg_temp.rec('depois', 'D11 LIMITE: escola com convite (cascata auditada) ainda falha',
  pg_temp.run(pg_temp.uid(1), pg_temp.del(3)), 'ERR:23503:');

-- @@REV@@

select pg_temp.rec('reversao', 'V1 com a função antiga a exclusão volta a falhar', pg_temp.run(pg_temp.uid(1), pg_temp.del(4)), 'ERR:23503:');

select n, fase, cenario, got, esperado, ok from t_res order by n;

rollback;
