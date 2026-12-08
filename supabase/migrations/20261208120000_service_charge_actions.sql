-- PR 7b: ações sobre cobranças de serviço e assinaturas, cada uma numa RPC atômica.
-- Mesmo molde de reverse_tuition_payment e cancel_contract: SECURITY DEFINER, assert_mfa_gate() primeiro, papel admin ou
-- financeiro da escola (ou master), trava da linha (FOR UPDATE), validação do estado antes de gravar, auditoria pela
-- trigger genérica (audit_trigger em service_charges e student_services; origem 'manual'). Cada RPC devolve o número
-- de linhas afetadas; zero linhas levanta SVC_NOTHING_CHANGED (e a tela também trata zero como erro).
-- search_path vazio: todo objeto é qualificado com schema (as auxiliares fixam o próprio search_path).
-- "Hoje" é a data de São Paulo (public.today_sp()).
-- Códigos de erro próprios (SVC_*, SUB_*): o NOT_ALLOWED genérico é traduzido como preferências de notificação no front.

-- 1. Editar cobrança: só não paga e não cancelada. Valor > 0, vencimento, descrição (observação). Não troca serviço nem aluno.
create or replace function public.update_service_charge(
  p_school_id uuid,
  p_charge_id uuid,
  p_amount numeric,
  p_due_date date,
  p_description text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.service_charges%rowtype;
  v_allowed boolean;
  n int;
begin
  perform public.assert_mfa_gate();

  select (p_school_id = public.get_user_school_id() and public.get_current_user_role() in ('admin', 'financial'))
         or public.is_master_admin()
    into v_allowed;
  if not coalesce(v_allowed, false) then
    raise exception 'SVC_NOT_ALLOWED' using errcode = '42501';
  end if;

  select * into c from public.service_charges where id = p_charge_id and school_id = p_school_id for update;
  if not found then
    raise exception 'SVC_NOT_FOUND' using errcode = '22023';
  end if;
  if c.status = 'paid' then
    raise exception 'SVC_ALREADY_PAID' using errcode = '22023';
  end if;
  if c.status = 'cancelled' then
    raise exception 'SVC_CANCELLED' using errcode = '22023';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'SVC_INVALID_AMOUNT' using errcode = '22023';
  end if;
  if p_due_date is null then
    raise exception 'SVC_INVALID_DATE' using errcode = '22023';
  end if;

  update public.service_charges
     set amount = p_amount,
         due_date = p_due_date,
         description = coalesce(nullif(btrim(p_description), ''), c.description),
         -- vencimento levado para hoje ou depois: deixa de estar vencida
         status = case when c.status = 'overdue' and p_due_date >= public.today_sp() then 'pending' else c.status end
   where id = c.id and school_id = p_school_id;
  get diagnostics n = row_count;
  if n = 0 then
    raise exception 'SVC_NOTHING_CHANGED' using errcode = 'P0002';
  end if;

  return jsonb_build_object('updated', n);
end;
$$;

-- 2. Cancelar cobrança: só não paga (pending/overdue). Não apaga a linha. Sai de em aberto, vencidas e previsto.
create or replace function public.cancel_service_charge(p_school_id uuid, p_charge_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.service_charges%rowtype;
  v_allowed boolean;
  n int;
begin
  perform public.assert_mfa_gate();

  select (p_school_id = public.get_user_school_id() and public.get_current_user_role() in ('admin', 'financial'))
         or public.is_master_admin()
    into v_allowed;
  if not coalesce(v_allowed, false) then
    raise exception 'SVC_NOT_ALLOWED' using errcode = '42501';
  end if;

  select * into c from public.service_charges where id = p_charge_id and school_id = p_school_id for update;
  if not found then
    raise exception 'SVC_NOT_FOUND' using errcode = '22023';
  end if;
  if c.status = 'paid' then
    raise exception 'SVC_ALREADY_PAID' using errcode = '22023';
  end if;
  if c.status = 'cancelled' then
    raise exception 'SVC_CANCELLED' using errcode = '22023';
  end if;

  update public.service_charges set status = 'cancelled' where id = c.id and school_id = p_school_id;
  get diagnostics n = row_count;
  if n = 0 then
    raise exception 'SVC_NOTHING_CHANGED' using errcode = 'P0002';
  end if;

  return jsonb_build_object('cancelled', n);
end;
$$;

-- 3. Estornar cobrança paga: só paga. Volta a pendente e limpa data e forma de pagamento (sai do Recebido do mês).
--    Depois, a tela a classifica pelo vencimento (A vencer ou Atrasada, função única isTuitionLate).
create or replace function public.reverse_service_charge_payment(p_school_id uuid, p_charge_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.service_charges%rowtype;
  v_allowed boolean;
  n int;
begin
  perform public.assert_mfa_gate();

  select (p_school_id = public.get_user_school_id() and public.get_current_user_role() in ('admin', 'financial'))
         or public.is_master_admin()
    into v_allowed;
  if not coalesce(v_allowed, false) then
    raise exception 'SVC_NOT_ALLOWED' using errcode = '42501';
  end if;

  select * into c from public.service_charges where id = p_charge_id and school_id = p_school_id for update;
  if not found then
    raise exception 'SVC_NOT_FOUND' using errcode = '22023';
  end if;
  if c.status <> 'paid' then
    raise exception 'SVC_NOT_PAID' using errcode = '22023';
  end if;

  update public.service_charges
     set status = 'pending', paid_date = null, payment_method = null
   where id = c.id and school_id = p_school_id;
  get diagnostics n = row_count;
  if n = 0 then
    raise exception 'SVC_NOTHING_CHANGED' using errcode = 'P0002';
  end if;

  return jsonb_build_object(
    'reversed', n,
    'previous_paid_date', c.paid_date,
    'previous_payment_method', c.payment_method
  );
end;
$$;

-- 4. Cancelar assinatura: desativa a assinatura e cancela as cobranças dela NÃO pagas com vencimento de hoje em diante
--    (ainda não vencidas). Vencidas e pagas permanecem. p_dry_run = true só conta (para o diálogo mostrar antes).
create or replace function public.cancel_student_service(p_school_id uuid, p_student_service_id uuid, p_dry_run boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.student_services%rowtype;
  v_allowed boolean;
  v_today date := public.today_sp();
  v_count int;
  v_total numeric;
  n_sub int;
  n_charges int;
begin
  perform public.assert_mfa_gate();

  select (p_school_id = public.get_user_school_id() and public.get_current_user_role() in ('admin', 'financial'))
         or public.is_master_admin()
    into v_allowed;
  if not coalesce(v_allowed, false) then
    raise exception 'SVC_NOT_ALLOWED' using errcode = '42501';
  end if;

  select * into s from public.student_services where id = p_student_service_id and school_id = p_school_id for update;
  if not found then
    raise exception 'SUB_NOT_FOUND' using errcode = '22023';
  end if;
  if not s.active then
    raise exception 'SUB_ALREADY_CANCELLED' using errcode = '22023';
  end if;

  select count(*), coalesce(sum(amount), 0) into v_count, v_total
    from public.service_charges
   where student_service_id = s.id and school_id = p_school_id
     and status in ('pending', 'overdue') and due_date >= v_today;

  if p_dry_run then
    return jsonb_build_object('dry_run', true, 'charges', v_count, 'total', v_total);
  end if;

  -- end_date precisa ser maior que start_date (CHECK); assinatura que ainda não começou fica só inativa.
  update public.student_services
     set active = false,
         end_date = case when v_today > s.start_date then least(coalesce(s.end_date, v_today), v_today) else s.end_date end
   where id = s.id and school_id = p_school_id;
  get diagnostics n_sub = row_count;
  if n_sub = 0 then
    raise exception 'SVC_NOTHING_CHANGED' using errcode = 'P0002';
  end if;

  update public.service_charges
     set status = 'cancelled'
   where student_service_id = s.id and school_id = p_school_id
     and status in ('pending', 'overdue') and due_date >= v_today;
  get diagnostics n_charges = row_count;

  return jsonb_build_object('dry_run', false, 'subscription', n_sub, 'charges', n_charges, 'total', v_total);
end;
$$;

revoke all on function public.update_service_charge(uuid, uuid, numeric, date, text) from public, anon;
revoke all on function public.cancel_service_charge(uuid, uuid) from public, anon;
revoke all on function public.reverse_service_charge_payment(uuid, uuid) from public, anon;
revoke all on function public.cancel_student_service(uuid, uuid, boolean) from public, anon;
grant execute on function public.update_service_charge(uuid, uuid, numeric, date, text) to authenticated;
grant execute on function public.cancel_service_charge(uuid, uuid) to authenticated;
grant execute on function public.reverse_service_charge_payment(uuid, uuid) to authenticated;
grant execute on function public.cancel_student_service(uuid, uuid, boolean) to authenticated;
