-- F06.2: preserve explicit fiscal rejection without granting retry authority.
ALTER TABLE public.shopee_shipping_arrangement_attempts ADD COLUMN d11_shopee_error_code text,
 ADD CONSTRAINT d11_ship_fiscal_error_check CHECK (d11_shopee_error_code IS NULL OR
 (d11_shopee_error_code='logistics.lack_of_invoice_data' AND state='uncertain' AND d11_evidence IS NOT DISTINCT FROM 'negative_response' AND d11_observation_id IS NOT NULL));
--> statement-breakpoint
CREATE FUNCTION public.resolve_shopee_d11_fiscal_rejection(p_account uuid,p_lease uuid,p_revision integer,p_observation uuid,p_effect text,p_attempt uuid,p_hash text,p_outcome text,p_evidence text,p_error_code text)
RETURNS jsonb LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE r jsonb; prior text;
BEGIN
 IF p_effect IS DISTINCT FROM 'ship' OR p_outcome IS DISTINCT FROM 'uncertain' OR p_evidence IS DISTINCT FROM 'negative_response' OR p_error_code IS DISTINCT FROM 'logistics.lack_of_invoice_data'
 THEN RETURN jsonb_build_object('status','invalid_request'); END IF;
 r:=public.resolve_shopee_d11_evidenced(p_account,p_lease,p_revision,p_observation,p_effect,p_attempt,p_hash,p_outcome,p_evidence);
 IF r->>'state' IS DISTINCT FROM 'uncertain' OR coalesce(r->>'status','') NOT IN ('resolved','already_resolved') THEN RETURN r; END IF;
 IF r->>'status'='resolved' THEN
  UPDATE public.shopee_shipping_arrangement_attempts SET d11_shopee_error_code=p_error_code WHERE id=p_attempt;
 ELSE
  SELECT d11_shopee_error_code INTO prior FROM public.shopee_shipping_arrangement_attempts WHERE id=p_attempt;
  IF prior IS DISTINCT FROM p_error_code THEN RETURN jsonb_build_object('status','evidence_conflict'); END IF;
 END IF;
 RETURN r;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.resolve_shopee_d11_fiscal_rejection(uuid,uuid,integer,uuid,text,uuid,text,text,text,text) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.resolve_shopee_d11_fiscal_rejection(uuid,uuid,integer,uuid,text,uuid,text,text,text,text) TO service_role;
