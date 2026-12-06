-- Professor inativo desde (D6): a folha passa a saber QUANDO o professor saiu.
--
-- REGRA (única; vive em public.teacher_in_payroll e só nela). O mês M é identificado pelo dia 1 de M:
--   * professor ATIVO entra na folha de TODOS os meses;
--   * INATIVO com inactive_since preenchido entra no mês M somente se inactive_since > dia 1 de M
--     (inativado em 15/12 entra em dezembro e não em janeiro; em 01/12 NÃO entra em dezembro; em 31/01 entra em janeiro);
--   * INATIVO com inactive_since vazio não entra em mês nenhum;
--   * sem rateio por dias: salário cheio ou nada.
-- "Hoje" é sempre a data de São Paulo (public.today_sp), nunca UTC.
--
-- O que muda no banco:
--   1. teachers.inactive_since date null. SEM backfill: quem já está inativo continua com a data vazia.
--   2. Trigger BEFORE INSERT/UPDATE: ao inativar (insert já inativo ou ativo -> inativo) com a data vazia grava hoje (SP);
--      data explícita é respeitada; ao reativar apaga a data; data no futuro é rejeitada (trigger, não CHECK, porque
--      depende de "hoje"). Cobre também import_teacher, que só faz INSERT com status.
--   3. get_payroll_by_month(escola, de, até): folha total por mês, para o Dashboard e a Rentabilidade.
-- A leitura antiga get_active_teachers_salary_sum continua existindo (clientes antigos durante o deploy); o app novo
-- não a usa mais.
--
-- Reversão: docs/db/reversao_professor_inativo_desde.sql. Aplicar com `supabase db push` (não pelo SQL Editor).

alter table public.teachers add column if not exists inactive_since date;

comment on column public.teachers.inactive_since is
  'Data (America/Sao_Paulo) em que o professor foi inativado. Vazia para ativos e para os inativados antes desta coluna. Regra da folha: teacher_in_payroll.';

-- Hoje em São Paulo. O parâmetro existe só para testar a virada de dia (ex.: 22h de SP já é o dia seguinte em UTC).
create or replace function public.today_sp(p_now timestamptz default now())
returns date
language sql
stable
set search_path = public, pg_temp
as $$ select (p_now at time zone 'America/Sao_Paulo')::date $$;

-- A REGRA. Imutável e pura: o teste de paridade compara esta função com a do cliente (src/lib/payroll.ts).
create or replace function public.teacher_in_payroll(p_status text, p_inactive_since date, p_month date)
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $$
  select coalesce(p_status, '') = 'active'
      or (p_inactive_since is not null and p_inactive_since > date_trunc('month', p_month)::date)
$$;

create or replace function public.teachers_inactive_since_fn()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_today date := public.today_sp();
begin
  if coalesce(new.status, '') = 'active' then
    -- ativo (inclusive reativação): sem data de saída
    new.inactive_since := null;
    return new;
  end if;

  -- inativo. Só preenche na TRANSIÇÃO (insert já inativo, ou ativo -> inativo): o inativo antigo, com a data vazia,
  -- continua vazio quando outro campo dele é editado (sem backfill).
  if new.inactive_since is null
     and (tg_op = 'INSERT' or coalesce(old.status, '') = 'active') then
    new.inactive_since := v_today;
  end if;

  if new.inactive_since > v_today then
    raise exception 'A data de inativação do professor não pode ser no futuro.' using errcode = '22023';
  end if;
  return new;
end;
$$;

drop trigger if exists teachers_inactive_since on public.teachers;
create trigger teachers_inactive_since
  before insert or update on public.teachers
  for each row execute function public.teachers_inactive_since_fn();

-- Folha total por mês. Aberta a qualquer membro da escola (o Dashboard é aberto a todos os papéis e só vê o agregado, nunca
-- o salário individual). school_id validado: a escola do chamador ou master. Máximo de 60 meses por chamada.
create or replace function public.get_payroll_by_month(p_school_id uuid, p_from date, p_to date)
returns table (month date, payroll numeric)
language plpgsql
stable
security definer
set search_path = public, pg_temp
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

revoke all on function public.get_payroll_by_month(uuid, date, date) from public, anon;
grant execute on function public.get_payroll_by_month(uuid, date, date) to authenticated, service_role;

comment on function public.get_payroll_by_month(uuid, date, date) is
  'Folha total por mês (primeiro dia de cada mês) pela regra teacher_in_payroll. Escola do chamador ou master; MFA gate.';
