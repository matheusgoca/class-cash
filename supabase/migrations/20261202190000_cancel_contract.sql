-- Cancelar contrato de forma transacional.
--
-- Antes: a tela fazia dois updates soltos (contrato e, depois, mensalidades futuras) e ignorava o erro do segundo, podendo
-- deixar o contrato cancelado com cobranças futuras abertas. Aqui os dois acontecem na mesma transação: tudo ou nada.
--
-- Mensalidades canceladas: as do contrato, da escola, com status 'pending' e vencimento DEPOIS de hoje (America/Sao_Paulo).
-- Atrasadas, a que vence hoje, pagas, bolsa (já quitada) e canceladas não mudam.
-- Mensalidades vindas de renegociação (renegotiation_id preenchido) NUNCA são canceladas aqui: são um acordo sobre dívida já
-- existente e seguem abertas.
-- Só admin e financeiro da escola (ou master), assert_mfa_gate primeiro, auditoria pela trigger genérica.

create or replace function public.cancel_contract(p_school_id uuid, p_contract_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_allowed boolean;
  v_status text;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  n_cancelled int := 0;
begin
  perform public.assert_mfa_gate();

  select
    (p_school_id = public.get_user_school_id() and public.get_current_user_role() in ('admin', 'financial'))
    or public.is_master_admin()
  into v_allowed;
  if not coalesce(v_allowed, false) then
    raise exception 'CONTRACT_NOT_ALLOWED' using errcode = '42501';
  end if;

  -- Trava o contrato: dois cancelamentos simultâneos se serializam aqui.
  select c.status::text into v_status from public.contracts c
   where c.id = p_contract_id and c.school_id = p_school_id for update;
  if not found then
    raise exception 'CONTRACT_NOT_FOUND' using errcode = '22023';
  end if;
  if v_status = 'cancelled' then
    raise exception 'CONTRACT_ALREADY_CANCELLED' using errcode = '22023';
  end if;

  update public.contracts set status = 'cancelled' where id = p_contract_id and school_id = p_school_id;

  update public.tuitions set status = 'cancelled'
   where contract_id = p_contract_id and school_id = p_school_id and status = 'pending' and due_date > v_today
     and renegotiation_id is null; -- parcelas de acordo permanecem
  get diagnostics n_cancelled = row_count;

  return jsonb_build_object('cancelled_tuitions', n_cancelled);
end;
$$;

revoke all on function public.cancel_contract(uuid, uuid) from public, anon;
grant execute on function public.cancel_contract(uuid, uuid) to authenticated;

comment on function public.cancel_contract(uuid, uuid) is
  'Cancela o contrato e, na mesma transação, as mensalidades pendentes dele com vencimento futuro (America/Sao_Paulo). Parcelas de renegociação permanecem.';
