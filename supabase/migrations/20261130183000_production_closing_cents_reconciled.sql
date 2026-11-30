-- Only future financial obligations; existing paid/unpaid entries are preserved.
-- Precise production amounts remain unchanged in production_closing_items/sources.
CREATE OR REPLACE FUNCTION public.confirm_production_closing(p_closing_id uuid, p_due_date date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_closing public.production_closings%ROWTYPE;
  v_category_id uuid;
  v_entry_id uuid;
  v_count integer := 0;
  v_total numeric := 0;
  v_target_cents numeric := 0;
  v_floor_cents numeric := 0;
  v_delta_cents numeric := 0;
  v_entry_cents numeric := 0;
  v_entry_value numeric(18,2) := 0;
  v_integrity jsonb;
  v_integrity_reason text;
  r record;
BEGIN
  PERFORM public.assert_production_closing_manager();

  IF p_due_date IS NULL THEN
    RETURN jsonb_build_object('success', false, 'reason', 'due_date_required');
  END IF;

  SELECT * INTO v_closing
  FROM public.production_closings
  WHERE id = p_closing_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'reason', 'closing_not_found');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.production_closing_financial_entries
    WHERE closing_id = p_closing_id
  ) THEN
    PERFORM public.refresh_production_closing_financial_status(p_closing_id);
    SELECT count(*), COALESCE(sum(fe.value), 0)
      INTO v_count, v_total
    FROM public.production_closing_financial_entries l
    JOIN public.financial_entries fe ON fe.id = l.financial_entry_id
    WHERE l.closing_id = p_closing_id;

    RETURN jsonb_build_object(
      'success', true,
      'already_confirmed', true,
      'financial_entries', v_count,
      'total_value', v_total
    );
  END IF;

  IF v_closing.status <> 'aberto' THEN
    RETURN jsonb_build_object('success', false, 'reason', 'closing_not_open');
  END IF;

  v_integrity := public.validate_production_closing_integrity(p_closing_id);
  IF COALESCE((v_integrity->>'valid')::boolean, false) = false THEN
    v_integrity_reason := COALESCE(v_integrity->>'reason', 'closing_integrity_mismatch');
    RETURN jsonb_build_object(
      'success', false,
      'reason', v_integrity_reason,
      'integrity', v_integrity
    );
  END IF;

  SELECT id INTO v_category_id
  FROM public.financial_categories
  WHERE is_active
    AND type = 'pagar'
    AND lower(btrim(name)) = 'salários'
  ORDER BY created_at ASC
  LIMIT 1;

  IF v_category_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'reason', 'salary_category_missing');
  END IF;

  -- Financial obligations have exactly two decimal places. Preserve precise
  -- source values for production and reconcile the rounding residue across
  -- operators using the largest fractional cent, then a stable name tie-break.
  -- Existing linked obligations above are returned unchanged (idempotency).
  v_target_cents := round(v_closing.total_value * 100, 0);
  SELECT COALESCE(sum(floor(employee_total * 100)), 0), count(*)
    INTO v_floor_cents, v_count
  FROM (
    SELECT sum(total_value) AS employee_total
    FROM public.production_closing_items
    WHERE closing_id = p_closing_id
    GROUP BY lower(btrim(employee_name))
    HAVING sum(total_value) > 0
  ) positive_employees;
  v_delta_cents := v_target_cents - v_floor_cents;
  IF v_delta_cents < 0 OR v_delta_cents > v_count THEN
    RAISE EXCEPTION 'production_closing_cent_allocation_invalid';
  END IF;
  v_count := 0;

  FOR r IN
    SELECT min(employee_name) AS employee_name,
           floor(sum(total_value) * 100) AS floor_cents,
           row_number() OVER (
             ORDER BY (sum(total_value) * 100 - floor(sum(total_value) * 100)) DESC,
                      lower(btrim(min(employee_name))) ASC
           ) AS residue_rank
    FROM public.production_closing_items
    WHERE closing_id = p_closing_id
    GROUP BY lower(btrim(employee_name))
    HAVING sum(total_value) > 0
  LOOP
    v_entry_cents := r.floor_cents + CASE WHEN r.residue_rank <= v_delta_cents THEN 1 ELSE 0 END;
    v_entry_value := v_entry_cents / 100;
    INSERT INTO public.financial_entries(
      type, description, value, value_paid, due_date, category_id, notes,
      issue_date, competence_date, lifecycle_status
    )
    VALUES (
      'pagar',
      format(
        'Mão de obra Produção — %s — Fechamento %s a %s',
        r.employee_name,
        to_char(v_closing.start_date, 'DD/MM/YYYY'),
        to_char(v_closing.end_date, 'DD/MM/YYYY')
      ),
      v_entry_value,
      0,
      p_due_date,
      v_category_id,
      format('Gerado pelo Fechamento de Produção %s. Pagamento deve ser realizado no Financeiro.', p_closing_id),
      (now() AT TIME ZONE 'America/Sao_Paulo')::date,
      v_closing.end_date,
      'active'
    )
    RETURNING id INTO v_entry_id;

    INSERT INTO public.production_closing_financial_entries(
      closing_id, employee_name, financial_entry_id
    ) VALUES (p_closing_id, r.employee_name, v_entry_id);

    v_count := v_count + 1;
    v_total := v_total + v_entry_value;
  END LOOP;

  IF v_count = 0 THEN
    UPDATE public.production_closings
    SET status = 'fechado_sem_valor', closed_at = now()
    WHERE id = p_closing_id;

    RETURN jsonb_build_object(
      'success', true,
      'financial_entries', 0,
      'total_value', 0,
      'status', 'fechado_sem_valor'
    );
  END IF;

  IF v_total <> v_target_cents / 100 THEN
    RAISE EXCEPTION 'production_closing_cent_total_mismatch';
  END IF;

  PERFORM public.refresh_production_closing_financial_status(p_closing_id);
  RETURN jsonb_build_object(
    'success', true,
    'financial_entries', v_count,
    'total_value', v_total,
    'status', 'a_pagar'
  );
END;
$function$
;
