DO $verify$
DECLARE v_src text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM drizzle.__drizzle_migrations
    WHERE hash='c58b63c628781ba2ce430a97e0b961b01a630d7a03d2d0722d55cf96f63c16ce' AND created_at=1796917500000) THEN
    RAISE EXCEPTION 'verify_0045_ledger_missing';
  END IF;
  IF (SELECT count(*) FROM public.production_salary_contact_links) <> 5
    OR (SELECT count(*) FROM public.production_salary_contact_links l
        JOIN (VALUES
          ('fb3f8814-ded6-4f06-b148-bd825dd8ce2d'::uuid,'95b6893f-def8-4d94-86eb-45492437b09e'::uuid),
          ('3f05f205-004a-4967-bf88-921acdd1b53b'::uuid,'1b2944c2-112e-4b11-badf-3b9a0f53bc26'::uuid),
          ('30453756-ba99-4bfe-b6fa-c2a9fcb7b5dc'::uuid,'280efbab-7789-4b6e-b1fa-4e68ddbf2252'::uuid),
          ('3b2f778d-4f50-4af9-84c5-616c50a5bd8c'::uuid,'befb37fb-3b89-44f5-a802-d4c99f0e5eaa'::uuid),
          ('a24912d3-3ac3-4628-91f2-4bb5a86e43be'::uuid,'a37e6377-1a9f-4201-9902-d4825645d154'::uuid)
        ) p(e,c) ON p.e=l.employee_user_id AND p.c=l.contact_id) <> 5 THEN
    RAISE EXCEPTION 'verify_0045_pairs_mismatch';
  END IF;
  SELECT prosrc INTO v_src FROM pg_proc
  WHERE oid='public.confirm_production_closing(uuid,date)'::regprocedure;
  IF v_src NOT LIKE '%production_salary_contact_links%' OR v_src NOT LIKE '%production_closing_sources%' THEN
    RAISE EXCEPTION 'verify_0045_function_not_updated';
  END IF;
END $verify$;