-- Reversão da migration 20261209160000_endurece_leitura_por_papel.sql: devolve as políticas de leitura e as funções ao
-- estado anterior. Reverter o front por último não é necessário: ele continua funcionando com as leituras antigas.

drop policy if exists contracts_select on public.contracts;
create policy contracts_select on public.contracts
  for select
  using ((school_id = public.get_user_school_id()) or public.is_master_admin());

drop policy if exists tuitions_select on public.tuitions;
create policy tuitions_select on public.tuitions
  for select
  using ((school_id = public.get_user_school_id()) or public.is_master_admin());

drop policy if exists renegotiations_select on public.renegotiations;
create policy "School members can view own renegotiations" on public.renegotiations
  for select
  using ((school_id = public.get_user_school_id()) or public.is_master_admin());

drop policy if exists invitations_select on public.invitations;
create policy invitations_select on public.invitations
  for select
  using ((email = auth.email()) or (school_id = public.get_user_school_id()) or public.is_master_admin());

create or replace function public.get_active_teachers_salary_sum(p_school_id uuid)
returns numeric
language plpgsql
stable
security definer
set search_path to 'public'
as $$
begin
  perform public.assert_mfa_gate();
  return (
    select coalesce(sum(salary), 0)
    from public.teachers
    where school_id = p_school_id
      and status = 'active'
      and (p_school_id = public.get_user_school_id() or public.is_master_admin())
  );
end;
$$;

create or replace function public.get_payroll_by_month(p_school_id uuid, p_from date, p_to date)
returns table(month date, payroll numeric)
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_from date := date_trunc('month', p_from)::date;
  v_to date := date_trunc('month', p_to)::date;
begin
  perform public.assert_mfa_gate();

  if not coalesce(p_school_id = public.get_user_school_id() or public.is_master_admin(), false) then
    raise exception 'Sem permissão para ver a folha desta escola' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or v_from > v_to then
    raise exception 'Intervalo de meses inválido' using errcode = '22023';
  end if;
  if v_to > (v_from + interval '59 months')::date then
    raise exception 'Intervalo de meses grande demais (máximo 60)' using errcode = '22023';
  end if;

  return query
    select m::date,
           coalesce((select sum(t.salary) from public.teachers t
                      where t.school_id = p_school_id
                        and public.teacher_in_payroll(t.status, t.inactive_since, m::date)), 0)::numeric
      from generate_series(v_from::timestamp, v_to::timestamp, interval '1 month') as m
     order by 1;
end;
$$;

grant execute on function public.get_active_teachers_salary_sum(uuid) to authenticated, service_role;
grant execute on function public.get_payroll_by_month(uuid, date, date) to authenticated, service_role;

create or replace function public.admin_role_loss_reason(p_user uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_school uuid;
begin
  select p.school_id into v_school from public.profiles p where p.user_id = p_user;
  if v_school is null then
    return null;
  end if;
  if exists (select 1 from public.schools s where s.id = v_school and s.owner_user_id = p_user) then
    return 'owner';
  end if;
  if not exists (
    select 1
      from public.user_roles r
      join public.profiles p on p.user_id = r.user_id
     where p.school_id = v_school and r.role = 'admin' and r.user_id <> p_user
  ) then
    return 'ultimo_admin';
  end if;
  return null;
end $$;
