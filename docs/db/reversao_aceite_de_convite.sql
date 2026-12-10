-- Reversão da migration 20261210140000. Só junto com a reversão do front e das funções de convite.
-- Depois: supabase migration repair --status reverted 20261210140000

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
begin
  perform public.assert_mfa_gate();

  if v_uid is null then
    raise exception 'SCHOOL_NO_OWNER_INVITE' using errcode = '42501';
  end if;

  if exists (select 1 from public.profiles p where p.user_id = v_uid and p.school_id is not null)
     or exists (select 1 from public.schools s where s.owner_user_id = v_uid) then
    raise exception 'SCHOOL_ALREADY_LINKED' using errcode = '22023';
  end if;

  select lower(u.email) into v_email
    from auth.users u
   where u.id = v_uid and u.email_confirmed_at is not null;

  -- FOR UPDATE: uma segunda chamada simultânea espera esta e já não encontra o convite pendente.
  select i.id, coalesce(nullif(i.pending_school_plan, ''), 'starter')
    into v_invite_id, v_plan
    from public.invitations i
   where i.role = 'owner'
     and i.status = 'pending'
     and i.school_id is null
     and lower(i.email) = v_email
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

drop function if exists public.claim_my_invite();
drop function if exists public.invite_still_valid(timestamptz, timestamptz);

create policy invitations_insert on public.invitations for insert with check (((school_id = public.get_user_school_id()) AND (public.get_current_user_role() = 'admin'::text)) OR public.is_master_admin());
create policy invitations_update on public.invitations for update using (((school_id = public.get_user_school_id()) AND (public.get_current_user_role() = 'admin'::text)) OR public.is_master_admin());
