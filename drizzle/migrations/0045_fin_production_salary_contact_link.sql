-- FIN-OP03-E01.2: connect existing operational identity and financial contact.
-- No new people, salary obligations, payments or retroactive financial changes.
CREATE TABLE public.production_salary_contact_links (
  employee_user_id uuid PRIMARY KEY REFERENCES public.app_users(id) ON DELETE RESTRICT,
  contact_id uuid NOT NULL UNIQUE REFERENCES public.contacts(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.production_salary_contact_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.production_salary_contact_links FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.production_salary_contact_links TO service_role;
--> statement-breakpoint
-- Five explicitly verified identity pairs. Tiago has a contact but no app_user identified.
DO $seed$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('fb3f8814-ded6-4f06-b148-bd825dd8ce2d'::uuid, 'ADÃO BATISTA JACOBUS', '95b6893f-def8-4d94-86eb-45492437b09e'::uuid, 'ADÃO SALARIO'),
    ('3f05f205-004a-4967-bf88-921acdd1b53b'::uuid, 'VIVIANE SILVEIRA DOS REIS', '1b2944c2-112e-4b11-badf-3b9a0f53bc26'::uuid, 'VIVIANE SALARIO PRODUÇÃO'),
    ('30453756-ba99-4bfe-b6fa-c2a9fcb7b5dc'::uuid, 'Priscila Katiussa Jacobus', '280efbab-7789-4b6e-b1fa-4e68ddbf2252'::uuid, 'PRISCILA SALARIO PRODUÇÃO'),
    ('3b2f778d-4f50-4af9-84c5-616c50a5bd8c'::uuid, 'CELIVIO JACOBUS NETO', 'befb37fb-3b89-44f5-a802-d4c99f0e5eaa'::uuid, 'CELIVIO NETO SALARIO'),
    ('a24912d3-3ac3-4628-91f2-4bb5a86e43be'::uuid, 'Deividi Jacobus', 'a37e6377-1a9f-4201-9902-d4825645d154'::uuid, 'DEIVIDI SALARIO ( GESTOR )')
  ) AS pairs(employee_user_id, employee_name, contact_id, contact_name)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM public.app_users u
      WHERE u.id=r.employee_user_id AND u.name=r.employee_name AND u.is_active)
      OR NOT EXISTS (SELECT 1 FROM public.contacts c
      WHERE c.id=r.contact_id AND c.name=r.contact_name AND c.is_active) THEN
      RAISE EXCEPTION 'salary_contact_seed_identity_changed: %', r.employee_name;
    END IF;
    INSERT INTO public.production_salary_contact_links(employee_user_id,contact_id)
    VALUES(r.employee_user_id,r.contact_id);
  END LOOP;
END $seed$;
--> statement-breakpoint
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
  v_contact_id uuid;
  v_unlinked_count integer := 0;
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
    -- Resolve by the canonical source identity, never by name similarity or item MIN(uuid).
    -- Missing, mixed or unresolved identities leave the contact empty without stopping production.
    SELECT l.contact_id INTO v_contact_id
    FROM public.production_salary_contact_links l
    JOIN public.contacts c ON c.id=l.contact_id AND c.is_active
    WHERE l.employee_user_id = (
      SELECT CASE WHEN count(*) = count(s.employee_user_id)
                       AND count(DISTINCT s.employee_user_id)=1
                  THEN min(s.employee_user_id::text)::uuid END
      FROM public.production_closing_sources s
      WHERE s.closing_id=p_closing_id
        AND lower(btrim(s.employee_name))=lower(btrim(r.employee_name))
    );
    IF v_contact_id IS NULL THEN v_unlinked_count := v_unlinked_count + 1; END IF;
    INSERT INTO public.financial_entries(
      type, description, value, value_paid, due_date, category_id, contact_id, notes,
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
      v_contact_id,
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
    'unlinked_salary_contacts', v_unlinked_count,
    'status', 'a_pagar'
  );
END;
$function$
;
