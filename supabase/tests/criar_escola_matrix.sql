-- Matriz da criação de escola no servidor (migration 20261210120000).
--
-- Tudo dentro de BEGIN ... ROLLBACK (nada persiste). Contas, escola e convites são FICTÍCIOS, criados aqui dentro.
-- Para rodar antes de aplicar: gerar um arquivo trocando a linha marcadora MIG pelo conteúdo da migration e a linha
-- marcadora REV pelo conteúdo de docs/db/reversao_criar_escola_no_servidor.sql. Com a migration já aplicada, tirar as
-- duas linhas marcadoras e o bloco "antes".
-- Saída: uma linha por célula; "ok" deve ser true em todas as linhas das fases "depois" e "reversao". A fase "antes"
-- registra o comportamento anterior, para provar que os casos não passam por vácuo.

begin;

create temp table t_res (n serial, fase text, cenario text, got text, esperado text, ok boolean);

-- Chamada de cliente. p_keep = false desfaz o que a sonda gravou. Devolve linhas afetadas ou 'ERR:<sqlstate>:<mensagem>'.
create function pg_temp.run(p_uid uuid, p_sql text, p_keep boolean default false, p_aal text default 'aal1', p_role text default 'authenticated') returns text language plpgsql as $f$
declare v text; n int := 0;
begin
  perform set_config('request.jwt.claims', case when p_uid is null then '' else json_build_object('sub', p_uid, 'aal', p_aal, 'role', p_role)::text end, true);
  execute format('set local role %I', p_role);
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

-- 'BLOQ' = 0 linhas ou erro 42501; 'ERR:...' = prefixo do erro; o resto é comparação exata.
create function pg_temp.rec(p_fase text, p_cenario text, p_got text, p_esperado text) returns void language sql as $f$
  insert into t_res (fase, cenario, got, esperado, ok)
  values (p_fase, p_cenario, left(coalesce(p_got, '(nulo)'), 90), p_esperado,
          coalesce(p_got = p_esperado
            or (p_esperado = 'BLOQ' and (p_got = '0' or p_got like 'ERR:42501:%'))
            or (p_esperado like 'ERR:%' and p_got like p_esperado || '%'), false))
$f$;

-- ===== Cenário fictício =====
create function pg_temp.uid(k int) returns uuid language sql as $f$ select ('c5c00000-0000-0000-0000-' || lpad(k::text, 12, '0'))::uuid $f$;
-- 1 dono da escola A | 2 financeiro da A | 3 sem convite | 4 dono convidado | 5 convidado de equipe
-- 6 e-mail não confirmado | 7 master | 8 sem escola (alvo do gatilho) | 9 dono convidado (dados inválidos)
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at)
select pg_temp.uid(k), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'matriz' || k || '@example.invalid', case when k = 6 then null else now() end
from generate_series(1, 9) k;

update public.profiles set is_master_admin = true where user_id = pg_temp.uid(7);

insert into public.schools (id, name, segments, owner_user_id)
values ('c5c00000-0000-0000-0000-0000000000aa', 'Escola Matriz A', array['infantil'], pg_temp.uid(1));
update public.profiles set school_id = 'c5c00000-0000-0000-0000-0000000000aa' where user_id in (pg_temp.uid(1), pg_temp.uid(2));
insert into public.user_roles (user_id, role) values (pg_temp.uid(2), 'financial');

insert into public.invitations (email, role, school_id, invited_by, status, pending_school_name, pending_school_plan) values
  ('MATRIZ4@example.invalid', 'owner', null, pg_temp.uid(7), 'pending', 'Escola Convidada', 'pro'),
  ('matriz5@example.invalid', 'admin', 'c5c00000-0000-0000-0000-0000000000aa', pg_temp.uid(7), 'pending', null, null),
  ('matriz6@example.invalid', 'owner', null, pg_temp.uid(7), 'pending', 'Escola Sem Confirmacao', 'starter'),
  ('matriz9@example.invalid', 'owner', null, pg_temp.uid(7), 'pending', 'Escola Invalida', 'starter');

create function pg_temp.ins(k int) returns text language sql as $f$
  select format('insert into public.schools (name, segments, owner_user_id) values (''Escola Direta'', array[''infantil''], %L)', pg_temp.uid(k))
$f$;
create function pg_temp.rpc(p_name text default 'Escola Nova', p_segments text default 'array[''infantil'']') returns text language sql as $f$
  select format('select public.create_school_from_invite(%L, %s::text[])', p_name, p_segments)
$f$;
create function pg_temp.papel(k int) returns text language sql as $f$ select coalesce((select role::text from public.user_roles where user_id = pg_temp.uid(k)), '(sem papel)') $f$;
create function pg_temp.escolas(k int) returns text language sql as $f$ select count(*)::text from public.schools where owner_user_id = pg_temp.uid(k) $f$;

-- ===== Antes da migration (comportamento anterior) =====
select pg_temp.rec('antes', 'A1 financeiro: insert direto em schools', pg_temp.run(pg_temp.uid(2), pg_temp.ins(2)), '1');
select pg_temp.rec('antes', 'A2 sem convite: insert direto em schools', pg_temp.run(pg_temp.uid(3), pg_temp.ins(3)), '1');

-- @@MIG@@

-- ===== Depois =====
select pg_temp.rec('depois', 'D1 financeiro: insert direto', pg_temp.run(pg_temp.uid(2), pg_temp.ins(2), true), 'BLOQ');
select pg_temp.rec('depois', 'D2 financeiro: RPC', pg_temp.run(pg_temp.uid(2), pg_temp.rpc(), true), 'ERR:22023:SCHOOL_ALREADY_LINKED');
select pg_temp.rec('depois', 'D3 financeiro: papel continua financial', pg_temp.papel(2), 'financial');
select pg_temp.rec('depois', 'D4 sem convite: insert direto', pg_temp.run(pg_temp.uid(3), pg_temp.ins(3), true), 'BLOQ');
select pg_temp.rec('depois', 'D5 sem convite: RPC', pg_temp.run(pg_temp.uid(3), pg_temp.rpc(), true), 'ERR:42501:SCHOOL_NO_OWNER_INVITE');
select pg_temp.rec('depois', 'D6 sem convite: nada criado e sem papel', pg_temp.escolas(3) || '/' || pg_temp.papel(3), '0/(sem papel)');
select pg_temp.rec('depois', 'D7 convite de equipe não serve', pg_temp.run(pg_temp.uid(5), pg_temp.rpc(), true), 'ERR:42501:SCHOOL_NO_OWNER_INVITE');
select pg_temp.rec('depois', 'D8 admin de escola não cria convite de dono sem escola',
  pg_temp.run(pg_temp.uid(1), format('insert into public.invitations (email, role, school_id, invited_by) values (''matriz3@example.invalid'', ''owner'', null, %L)', pg_temp.uid(1))), 'BLOQ');
insert into public.invitations (email, role, school_id, invited_by, status)
values ('matriz3@example.invalid', 'owner', 'c5c00000-0000-0000-0000-0000000000aa', pg_temp.uid(1), 'pending');
select pg_temp.rec('depois', 'D9 convite "owner" ligado a uma escola não serve', pg_temp.run(pg_temp.uid(3), pg_temp.rpc(), true), 'ERR:42501:SCHOOL_NO_OWNER_INVITE');
select pg_temp.rec('depois', 'D10 e-mail não confirmado', pg_temp.run(pg_temp.uid(6), pg_temp.rpc(), true), 'ERR:42501:SCHOOL_NO_OWNER_INVITE');
select pg_temp.rec('depois', 'D11 anon não executa a RPC', pg_temp.run(null, pg_temp.rpc(), false, 'aal1', 'anon'), 'ERR:42501:');

select pg_temp.rec('depois', 'D12 dados inválidos: nome vazio', pg_temp.run(pg_temp.uid(9), pg_temp.rpc('  '), true), 'ERR:22023:SCHOOL_INVALID_DATA');
select pg_temp.rec('depois', 'D13 dados inválidos: sem segmento', pg_temp.run(pg_temp.uid(9), pg_temp.rpc('Escola X', 'array[]'), true), 'ERR:22023:SCHOOL_INVALID_DATA');
select pg_temp.rec('depois', 'D14 segmento fora da lista: falha no meio', pg_temp.run(pg_temp.uid(9), pg_temp.rpc('Escola X', 'array[''nenhum'']'), true), 'ERR:23514:');
select pg_temp.rec('depois', 'D15 após as falhas: nada criado, convite continua pendente',
  pg_temp.escolas(9) || '/' || pg_temp.papel(9) || '/' || (select status from public.invitations where email = 'matriz9@example.invalid'), '0/(sem papel)/pending');

-- Caminho feliz (o e-mail do convite está em maiúsculas de propósito).
select pg_temp.rec('depois', 'D16 dono convidado: RPC', pg_temp.run(pg_temp.uid(4), pg_temp.rpc('  Escola do Dono  '), true), '1');
select pg_temp.rec('depois', 'D17 escola com nome aparado e plano DO CONVITE',
  (select name || '/' || plan from public.schools where owner_user_id = pg_temp.uid(4)), 'Escola do Dono/pro');
select pg_temp.rec('depois', 'D18 perfil vinculado à escola criada',
  (select (p.school_id = s.id)::text from public.profiles p join public.schools s on s.owner_user_id = p.user_id where p.user_id = pg_temp.uid(4)), 'true');
select pg_temp.rec('depois', 'D19 papel admin e convite aceito',
  pg_temp.papel(4) || '/' || (select status from public.invitations where email = 'MATRIZ4@example.invalid'), 'admin/accepted');
select pg_temp.rec('depois', 'D20 chamada repetida', pg_temp.run(pg_temp.uid(4), pg_temp.rpc('Outra'), true), 'ERR:22023:SCHOOL_ALREADY_LINKED');
select pg_temp.rec('depois', 'D21 chamada repetida: continua com uma escola', pg_temp.escolas(4), '1');

-- Master e gatilho.
select pg_temp.rec('depois', 'D22 master: insert direto continua', pg_temp.run(pg_temp.uid(7), pg_temp.ins(7), false, 'aal2'), '1');
select pg_temp.rec('depois', 'D23 master sem convite: a RPC também recusa', pg_temp.run(pg_temp.uid(7), pg_temp.rpc(), false, 'aal2'), 'ERR:42501:SCHOOL_NO_OWNER_INVITE');
select pg_temp.rec('depois', 'D24 master cria escola para quem é de outra escola', pg_temp.run(pg_temp.uid(7), pg_temp.ins(2), true, 'aal2'), '1');
select pg_temp.rec('depois', 'D25 o papel dessa pessoa não muda', pg_temp.papel(2), 'financial');
select pg_temp.rec('depois', 'D26 master cria escola para quem não tem escola', pg_temp.run(pg_temp.uid(7), pg_temp.ins(8), true, 'aal2'), '1');
select pg_temp.rec('depois', 'D27 nesse caso o gatilho dá o papel admin', pg_temp.papel(8), 'admin');

-- ===== Reversão =====
-- @@REV@@
select pg_temp.rec('reversao', 'V1 RPC removida',
  (select count(*)::text from pg_proc where proname = 'create_school_from_invite' and pronamespace = 'public'::regnamespace), '0');
select pg_temp.rec('reversao', 'V2 insert direto do cliente volta a funcionar', pg_temp.run(pg_temp.uid(3), pg_temp.ins(3)), '1');
select pg_temp.rec('reversao', 'V3 política restaurada',
  (select count(*)::text from pg_policies where schemaname = 'public' and tablename = 'schools' and policyname = 'schools_insert'), '1');

select n, fase, cenario, got, esperado, ok from t_res order by n;

rollback;
