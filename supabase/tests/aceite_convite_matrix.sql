-- Matriz do aceite de convite (migration 20261210140000).
--
-- Tudo dentro de BEGIN ... ROLLBACK (nada persiste). Contas, escolas e convites são FICTÍCIOS, criados aqui dentro.
-- Para rodar antes de aplicar: gerar um arquivo trocando a linha marcadora MIG pelo conteúdo da migration e a linha
-- marcadora REV pelo conteúdo de docs/db/reversao_aceite_de_convite.sql. Com a migration já aplicada, tirar as duas
-- linhas marcadoras e as fases "antes" e "reversao".
-- Saída: uma linha por célula; "ok" deve ser true em todas.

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
create function pg_temp.uid(k int) returns uuid language sql as $f$ select ('c5e00000-0000-0000-0000-' || lpad(k::text, 12, '0'))::uuid $f$;
create function pg_temp.esc(k int) returns uuid language sql as $f$ select ('c5e00000-0000-0000-0000-0000000000a' || k)::uuid $f$;
create function pg_temp.mail(k int) returns text language sql as $f$ select 'aceite' || k || '@example.invalid' $f$;
-- 1 admin da A | 2 admin da B | 3 convidado da A | 4 dono convidado | 5 sem convite | 6 duas escolas
-- 7 convite vencido | 8 convite anterior à conta | 9 e-mail não confirmado | 10 e-mail com maiúsculas e espaços
-- 11 já é da B com convite da A | 12 sem escola e com papel admin antigo | 13 dono com convite vencido
-- 14 dono e equipe ao mesmo tempo | 15 master | 16 convite "expired"
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at)
select pg_temp.uid(k), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       pg_temp.mail(k), case when k = 9 then null else now() end,
       case when k = 7 then now() - interval '60 days' else now() end
from generate_series(1, 16) k;
update public.profiles set is_master_admin = true where user_id = pg_temp.uid(15);

insert into public.schools (id, name, segments, owner_user_id) values
  (pg_temp.esc(1), 'Escola Aceite A', array['infantil'], pg_temp.uid(1)),
  (pg_temp.esc(2), 'Escola Aceite B', array['infantil'], pg_temp.uid(2));
update public.profiles set school_id = pg_temp.esc(1) where user_id = pg_temp.uid(1);
update public.profiles set school_id = pg_temp.esc(2) where user_id in (pg_temp.uid(2), pg_temp.uid(11));
insert into public.user_roles (user_id, role) values (pg_temp.uid(11), 'financial'), (pg_temp.uid(12), 'admin');

create function pg_temp.inv(k int, p_role text, p_school int, p_age interval default '0', p_status text default 'pending', p_email text default null)
returns void language sql as $f$
  insert into public.invitations (email, role, school_id, status, created_at, pending_school_plan)
  values (coalesce(p_email, pg_temp.mail(k)), p_role, case when p_school is null then null else pg_temp.esc(p_school) end,
          p_status, now() - p_age, case when p_role = 'owner' then 'pro' end)
$f$;
select pg_temp.inv(3, 'financial', 1);
select pg_temp.inv(4, 'owner', null);
select pg_temp.inv(6, 'financial', 1);
select pg_temp.inv(6, 'financial', 2);
select pg_temp.inv(7, 'financial', 1, interval '31 days');
select pg_temp.inv(8, 'financial', 1, interval '2 days');
select pg_temp.inv(9, 'financial', 1);
select pg_temp.inv(10, 'admin', 1, '0', 'pending', '  ACEITE10@Example.invalid ');
select pg_temp.inv(11, 'admin', 1);
select pg_temp.inv(12, 'financial', 1);
select pg_temp.inv(14, 'owner', null);
select pg_temp.inv(14, 'financial', 1);
select pg_temp.inv(15, 'financial', 1);
select pg_temp.inv(16, 'financial', 1, '0', 'expired');
update auth.users set created_at = now() - interval '60 days' where id = pg_temp.uid(13);
select pg_temp.inv(13, 'owner', null, interval '31 days');

-- Chama a RPC como a conta k e devolve o status (ou o erro), mantendo o que ela gravar.
create function pg_temp.claim(k int) returns text language plpgsql as $f$
declare v text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.uid(k), 'aal', 'aal1', 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    v := public.claim_my_invite() ->> 'status';
  exception when others then v := 'ERR:' || sqlstate || ':' || sqlerrm;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return v;
end $f$;
create function pg_temp.estado(k int) returns text language sql as $f$
  select coalesce((select case p.school_id when pg_temp.esc(1) then 'A' when pg_temp.esc(2) then 'B' else '?' end
                     from public.profiles p where p.user_id = pg_temp.uid(k) and p.school_id is not null), '-')
      || '/' || coalesce((select role::text from public.user_roles where user_id = pg_temp.uid(k)), '-')
$f$;
create function pg_temp.ins_conv(p_school int) returns text language sql as $f$
  select format('insert into public.invitations (email, role, school_id) values (''novo@example.invalid'', ''financial'', %L)', pg_temp.esc(p_school))
$f$;
create function pg_temp.upd_conv() returns text language sql as $f$
  select format('update public.invitations set role = ''admin'' where email = %L', pg_temp.mail(3))
$f$;

select pg_temp.rec('antes', 'A1 admin insere convite pela API', pg_temp.run(pg_temp.uid(1), pg_temp.ins_conv(1)), '1');
select pg_temp.rec('antes', 'A2 admin altera convite pela API', pg_temp.run(pg_temp.uid(1), pg_temp.upd_conv()), '1');

-- @@MIG@@

select pg_temp.rec('depois', 'D1 admin não insere convite pela API', pg_temp.run(pg_temp.uid(1), pg_temp.ins_conv(1)), 'BLOQ');
select pg_temp.rec('depois', 'D2 admin não altera convite pela API', pg_temp.run(pg_temp.uid(1), pg_temp.upd_conv()), 'BLOQ');
select pg_temp.rec('depois', 'D3 admin continua cancelando convite', pg_temp.run(pg_temp.uid(1), format('delete from public.invitations where email = %L', pg_temp.mail(3))), '1');
select pg_temp.rec('depois', 'D4 admin continua lendo os convites da escola', pg_temp.run(pg_temp.uid(1), format('select 1 from public.invitations where email = %L', pg_temp.mail(3))), '1');
select pg_temp.rec('depois', 'D5 master continua alterando', pg_temp.run(pg_temp.uid(15), pg_temp.upd_conv(), false, 'aal2'), '1');

select pg_temp.rec('depois', 'D6 equipe: vincula', pg_temp.claim(3), 'linked');
select pg_temp.rec('depois', 'D7 perfil e papel', pg_temp.estado(3), 'A/financial');
select pg_temp.rec('depois', 'D8 convite aceito', (select status from public.invitations where email = pg_temp.mail(3)), 'accepted');
select pg_temp.rec('depois', 'D9 chamada repetida', pg_temp.claim(3), 'member');
select pg_temp.rec('depois', 'D10 repetir não duplica papel', (select count(*)::text from public.user_roles where user_id = pg_temp.uid(3)), '1');
select pg_temp.rec('depois', 'D11 dono convidado', pg_temp.claim(4), 'owner');
select pg_temp.rec('depois', 'D12 dono: nada gravado', pg_temp.estado(4) || '/' || (select status from public.invitations where email = pg_temp.mail(4)), '-/-/pending');
select pg_temp.rec('depois', 'D13 sem convite', pg_temp.claim(5), 'none');
select pg_temp.rec('depois', 'D14 convites de duas escolas', pg_temp.claim(6) || ' ' || pg_temp.estado(6), 'conflict -/-');
select pg_temp.rec('depois', 'D15 convite com mais de 30 dias', pg_temp.claim(7) || ' ' || pg_temp.estado(7), 'none -/-');
select pg_temp.rec('depois', 'D16 convite anterior à conta', pg_temp.claim(8) || ' ' || pg_temp.estado(8), 'none -/-');
select pg_temp.rec('depois', 'D17 e-mail não confirmado', pg_temp.claim(9) || ' ' || pg_temp.estado(9), 'none -/-');
select pg_temp.rec('depois', 'D18 maiúsculas e espaços no convite', pg_temp.claim(10) || ' ' || pg_temp.estado(10), 'linked A/admin');
select pg_temp.rec('depois', 'D19 quem já tem escola não é movido', pg_temp.claim(11) || ' ' || pg_temp.estado(11), 'member B/financial');
select pg_temp.rec('depois', 'D20 papel antigo é trocado pelo do convite', pg_temp.claim(12) || ' ' || pg_temp.estado(12), 'linked A/financial');
select pg_temp.rec('depois', 'D21 dono e equipe ao mesmo tempo', pg_temp.claim(14) || ' ' || pg_temp.estado(14), 'conflict -/-');
select pg_temp.rec('depois', 'D22 master sem 2FA é barrado e não é vinculado', pg_temp.claim(15) || ' ' || pg_temp.estado(15), 'ERR:42501:MFA_REQUIRED -/-');
select pg_temp.rec('depois', 'D23 convite marcado como expirado', pg_temp.claim(16) || ' ' || pg_temp.estado(16), 'none -/-');
select pg_temp.rec('depois', 'D24 dono de escola já é membro', pg_temp.claim(2), 'member');
select pg_temp.rec('depois', 'D25 anon não executa', pg_temp.run(null, 'select public.claim_my_invite()', false, 'aal1', 'anon'), 'ERR:42501:');
select pg_temp.rec('depois', 'D26 dono com convite vencido: sem criação de escola',
  pg_temp.run(pg_temp.uid(13), 'select public.create_school_from_invite(''Escola Vencida'', array[''infantil''])'), 'ERR:42501:SCHOOL_NO_OWNER_INVITE');
select pg_temp.rec('depois', 'D27 dono com convite vencido: aceite responde none', pg_temp.claim(13), 'none');
select pg_temp.rec('depois', 'D28 dono com convite válido cria a escola',
  pg_temp.run(pg_temp.uid(4), 'select public.create_school_from_invite(''Escola Nova'', array[''infantil''])', true), '1');

-- @@REV@@

select pg_temp.rec('reversao', 'V1 RPC de aceite removida', (select count(*)::text from pg_proc where proname = 'claim_my_invite'), '0');
select pg_temp.rec('reversao', 'V2 admin volta a inserir', pg_temp.run(pg_temp.uid(1), pg_temp.ins_conv(1)), '1');
select pg_temp.rec('reversao', 'V3 admin volta a alterar', pg_temp.run(pg_temp.uid(1), format('update public.invitations set role = ''financial'' where email = %L', pg_temp.mail(11))), '1');

select n, fase, cenario, got, esperado, ok from t_res order by n;

rollback;
