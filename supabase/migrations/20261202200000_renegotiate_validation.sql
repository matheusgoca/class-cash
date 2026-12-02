-- Renegociação: validações no servidor.
--
-- Antes: valor da parcela, número de parcelas, total e data só eram checados na tela; uma chamada direta podia renegociar
-- por zero, em 100 parcelas, abaixo da dívida ou com data passada.
-- Agora: parcela (arredondada para centavos) > 0 e <= 30.000; 1 a 12 parcelas; total >= dívida (soma do valor base das
-- mensalidades, como a tela já calculava; multa fora); primeira data >= hoje em America/Sao_Paulo.
-- Os erros viram códigos RENEG_* (texto em português em src/lib/friendlyError.ts).
-- Mantidos: assert_mfa_gate, papel, mensalidades abertas e do aluno/escola (FOR UPDATE). Assinatura igual.

CREATE OR REPLACE FUNCTION public.renegotiate_tuitions(p_student_id uuid, p_school_id uuid, p_tuition_ids uuid[], p_new_installment_amount numeric, p_installments integer, p_first_due_date date, p_notes text, p_created_by uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$

DECLARE

  c_max_installments constant integer := 12;
  c_max_amount constant numeric := 30000;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_amount numeric := round(p_new_installment_amount, 2);

  v_allowed boolean;

  v_renegotiation_id uuid;

  v_original_amount numeric;

  v_contract_id uuid;

  v_distinct_contracts integer;

  v_locked_count integer;

  i integer;

BEGIN

  -- created_by é sempre o usuário autenticado; o parâmetro p_created_by é mantido só por compatibilidade e ignorado.
  perform public.assert_mfa_gate();

  SELECT

    (p_school_id = public.get_user_school_id()

      AND public.get_current_user_role() IN ('admin', 'financial'))

    OR public.is_master_admin()

  INTO v_allowed;

  IF NOT COALESCE(v_allowed, false) THEN

    RAISE EXCEPTION 'RENEG_NOT_ALLOWED' USING ERRCODE = '42501';

  END IF;

  IF p_tuition_ids IS NULL OR array_length(p_tuition_ids, 1) IS NULL THEN

    RAISE EXCEPTION 'RENEG_NO_TUITIONS' USING ERRCODE = '22023';

  END IF;

  -- Validações do acordo (as mesmas da tela: src/lib/renegotiation.ts).
  IF v_amount IS NULL OR v_amount <= 0 OR v_amount > c_max_amount THEN
    RAISE EXCEPTION 'RENEG_INVALID_AMOUNT' USING ERRCODE = '22023';
  END IF;
  IF p_installments IS NULL OR p_installments < 1 OR p_installments > c_max_installments THEN
    RAISE EXCEPTION 'RENEG_INVALID_INSTALLMENTS' USING ERRCODE = '22023';
  END IF;
  IF p_first_due_date IS NULL OR p_first_due_date < v_today THEN
    RAISE EXCEPTION 'RENEG_PAST_DATE' USING ERRCODE = '22023';
  END IF;

  -- Trava e revalida as mensalidades — a lista do client pode estar

  -- desatualizada se um pagamento chegou enquanto o modal estava aberto.

  -- FOR UPDATE roda isolado numa subquery porque o Postgres não permite

  -- combiná-lo com count()/sum() na mesma SELECT.

  SELECT count(*), sum(COALESCE(locked.final_amount, locked.amount))

  INTO v_locked_count, v_original_amount

  FROM (

    SELECT final_amount, amount

    FROM public.tuitions

    WHERE id = ANY(p_tuition_ids)

      AND student_id = p_student_id

      AND school_id = p_school_id

      AND status IN ('pending', 'overdue')

    FOR UPDATE

  ) locked;

  IF v_locked_count IS NULL OR v_locked_count <> array_length(p_tuition_ids, 1) THEN

    RAISE EXCEPTION 'RENEG_TUITIONS_CHANGED' USING ERRCODE = '22023';

  END IF;

  -- Dívida = valor base das mensalidades (multa e desconto fora), calculada aqui, nunca recebida do cliente.
  IF v_amount * p_installments < v_original_amount THEN
    RAISE EXCEPTION 'RENEG_TOTAL_BELOW_DEBT' USING ERRCODE = '22023';
  END IF;

  SELECT count(DISTINCT contract_id) INTO v_distinct_contracts

  FROM public.tuitions WHERE id = ANY(p_tuition_ids);

  IF v_distinct_contracts = 1 THEN

    SELECT contract_id INTO v_contract_id FROM public.tuitions WHERE id = p_tuition_ids[1];

  ELSE

    v_contract_id := NULL;

  END IF;

  INSERT INTO public.renegotiations (

    student_id, school_id, original_amount, new_installment_amount,

    installments, total_renegotiated, first_due_date, notes, created_by

  ) VALUES (

    p_student_id, p_school_id, v_original_amount, v_amount,

    p_installments, v_amount * p_installments, p_first_due_date, p_notes, auth.uid()

  )

  RETURNING id INTO v_renegotiation_id;

  UPDATE public.tuitions

  SET status = 'cancelled', renegotiation_id = v_renegotiation_id

  WHERE id = ANY(p_tuition_ids);

  FOR i IN 0..(p_installments - 1) LOOP

    INSERT INTO public.tuitions (

      student_id, school_id, contract_id, amount, final_amount, due_date,

      status, description, renegotiation_id, category, discount_applied, penalty_amount

    ) VALUES (

      p_student_id, p_school_id, v_contract_id, v_amount, v_amount,

      (p_first_due_date + (i::text || ' months')::interval)::date,

      'pending',

      'Parcela renegociada ' || (i + 1) || '/' || p_installments,

      v_renegotiation_id, 'tuition', 0, 0

    );

  END LOOP;

  RETURN v_renegotiation_id;

END;

$function$;

revoke all on function public.renegotiate_tuitions(uuid, uuid, uuid[], numeric, integer, date, text, uuid) from public, anon;
grant execute on function public.renegotiate_tuitions(uuid, uuid, uuid[], numeric, integer, date, text, uuid) to authenticated, service_role;
