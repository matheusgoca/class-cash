-- Aceite de convite no servidor e validade do convite.
--
-- 1. invite_still_valid: um convite vale por 30 dias a partir do último envio (created_at é renovado no reenvio) e só
--    para uma conta que já existia quando ele foi enviado. Vale para convite de equipe e de dono.
-- 2. claim_my_invite: vincula a conta logada ao convite de equipe pendente do e-mail confirmado, numa transação só.
--    Pode ser chamada várias vezes. Nunca move quem já tem escola. Devolve {status}:
--    member | linked | owner | conflict | none.
-- 3. create_school_from_invite passa a exigir convite dentro da validade.
-- 4. A escola deixa de poder inserir ou alterar convites pela API: quem grava são as funções de servidor. Ler e apagar
--    (cancelar) continuam; o master mantém a política própria.
--
-- Reversão: docs/db/reversao_aceite_de_convite.sql

create or replace function public.invite_still_valid(p_sent_at timestamptz, p_account_created timestamptz)
returns boolean
language sql
stable
set search_path = ''
as $$
  -- Folga de 5 minutos: a conta e o convite são datados por relógios diferentes.
  select p_sent_at > now() - interval '30 days'
     and p_sent_at >= coalesce(p_account_created, p_sent_at) - interval '5 minutes'
$$;

revoke all on function public.invite_still_valid(timestamptz, timestamptz) from public, anon, authenticated, service_role;

create or replace function public.claim_my_invite()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_account_created timestamptz;
  v_school uuid;
  v_master boolean;
  v_has_profile boolean;
  v_owner boolean;
  v_schools uuid[];
  v_role text;
begin
  perform public.assert_mfa_gate();

  if v_uid is null then
    raise exception 'INVITE_NOT_AUTHENTICATED' using errcode = '42501';
  end if;

  -- FOR UPDATE no perfil: uma segunda chamada simultânea espera esta e já encontra o vínculo.
  select p.school_id, coalesce(p.is_master_admin, false) into v_school, v_master
    from public.profiles p where p.user_id = v_uid for update;
  v_has_profile := found;

  if v_school is not null or exists (select 1 from public.schools s where s.owner_user_id = v_uid) then
    return jsonb_build_object('status', 'member');
  end if;
  if coalesce(v_master, false) then
    return jsonb_build_object('status', 'none');
  end if;

  select lower(btrim(u.email)), u.created_at into v_email, v_account_created
    from auth.users u where u.id = v_uid and u.email_confirmed_at is not null;
  if v_email is null then
    return jsonb_build_object('status', 'none');
  end if;

  select coalesce(bool_or(i.role = 'owner' and i.school_id is null), false),
         array_agg(distinct i.school_id) filter (where i.role in ('admin', 'financial') and i.school_id is not null)
    into v_owner, v_schools
    from public.invitations i
   where i.status = 'pending'
     and lower(btrim(i.email)) = v_email
     and public.invite_still_valid(i.created_at, v_account_created);

  if v_schools is null then
    return jsonb_build_object('status', case when v_owner then 'owner' else 'none' end);
  end if;
  -- Convites para destinos diferentes: ninguém decide pela pessoa.
  if v_owner or cardinality(v_schools) > 1 then
    return jsonb_build_object('status', 'conflict');
  end if;

  select i.role into v_role
    from public.invitations i
   where i.status = 'pending'
     and i.school_id = v_schools[1]
     and i.role in ('admin', 'financial')
     and lower(btrim(i.email)) = v_email
     and public.invite_still_valid(i.created_at, v_account_created)
   order by i.created_at desc
   limit 1;

  if v_has_profile then
    update public.profiles set school_id = v_schools[1] where user_id = v_uid;
  else
    insert into public.profiles (user_id, full_name, email, school_id)
    values (v_uid, v_email, v_email, v_schools[1]);
  end if;

  insert into public.user_roles (user_id, role)
  values (v_uid, v_role::public.app_role)
  on conflict (user_id) do update set role = excluded.role;

  update public.invitations set status = 'accepted'
   where status = 'pending' and school_id = v_schools[1] and lower(btrim(email)) = v_email;

  return jsonb_build_object('status', 'linked', 'role', v_role, 'school_id', v_schools[1]);
end;
$$;

revoke all on function public.claim_my_invite() from public, anon, service_role;
grant execute on function public.claim_my_invite() to authenticated;

create or replace function public.create_school_from_invite(
  p_name text,
  p_segments text[]
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_name text := nullif(btrim(coalesce(p_name, '')), '');
  v_invite_id uuid;
  v_plan text;
  v_school uuid;
  v_account_created timestamptz;
begin
  perform public.assert_mfa_gate();

  if v_uid is null then
    raise exception 'SCHOOL_NO_OWNER_INVITE' using errcode = '42501';
  end if;

  if exists (select 1 from public.profiles p where p.user_id = v_uid and p.school_id is not null)
     or exists (select 1 from public.schools s where s.owner_user_id = v_uid) then
    raise exception 'SCHOOL_ALREADY_LINKED' using errcode = '22023';
  end if;

  select lower(btrim(u.email)), u.created_at into v_email, v_account_created
    from auth.users u
   where u.id = v_uid and u.email_confirmed_at is not null;

  -- FOR UPDATE: uma segunda chamada simultânea espera esta e já não encontra o convite pendente.
  select i.id, coalesce(nullif(i.pending_school_plan, ''), 'starter')
    into v_invite_id, v_plan
    from public.invitations i
   where i.role = 'owner'
     and i.status = 'pending'
     and i.school_id is null
     and lower(btrim(i.email)) = v_email
     and public.invite_still_valid(i.created_at, v_account_created)
   order by i.created_at desc
   limit 1
   for update;

  if v_invite_id is null then
    raise exception 'SCHOOL_NO_OWNER_INVITE' using errcode = '42501';
  end if;

  if v_name is null or length(v_name) < 2 or coalesce(array_length(p_segments, 1), 0) = 0 then
    raise exception 'SCHOOL_INVALID_DATA' using errcode = '22023';
  end if;

  insert into public.schools (name, segments, plan, owner_user_id)
  values (v_name, p_segments, v_plan, v_uid)
  returning id into v_school;

  update public.profiles set school_id = v_school where user_id = v_uid;
  if not found then
    insert into public.profiles (user_id, full_name, email, school_id)
    values (v_uid, v_email, v_email, v_school);
  end if;

  insert into public.user_roles (user_id, role)
  values (v_uid, 'admin'::public.app_role)
  on conflict (user_id) do update set role = 'admin'::public.app_role;

  update public.invitations set status = 'accepted' where id = v_invite_id;

  return v_school;
end;
$$;

revoke all on function public.create_school_from_invite(text, text[]) from public, anon, service_role;
grant execute on function public.create_school_from_invite(text, text[]) to authenticated;

drop policy if exists invitations_insert on public.invitations;
drop policy if exists invitations_update on public.invitations;
