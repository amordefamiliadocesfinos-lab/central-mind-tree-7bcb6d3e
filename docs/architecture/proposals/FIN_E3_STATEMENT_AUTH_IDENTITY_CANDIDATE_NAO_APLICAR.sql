-- E3 activation preparation: owner-only disposable candidate. No production grants.
-- First proposed recorte: active, unique legacy administrator with real nonanonymous auth.uid().
-- Scoped module visibility alone is not authority to write financial facts.
BEGIN;
CREATE FUNCTION public.fin_e3_statement_admin_candidate()
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $auth$
 SELECT auth.uid() IS NOT NULL
 AND EXISTS(SELECT 1 FROM auth.users u WHERE u.id=auth.uid() AND u.is_anonymous IS FALSE)
 AND (SELECT count(*) FROM public.app_users a WHERE a.auth_user_id=auth.uid() AND a.is_active)=1
 AND EXISTS(SELECT 1 FROM public.app_users a WHERE a.auth_user_id=auth.uid() AND a.is_active AND a.role='Administrador' AND a.access_model='legacy');
$auth$;
REVOKE ALL ON FUNCTION public.fin_e3_statement_admin_candidate() FROM PUBLIC,anon,authenticated,service_role;

-- Reproduce historical browser hash, preserving FITID together with its facts.
-- A mismatch is a rejection, never a new identity or a fallback hash.
CREATE FUNCTION public.fin_e3_statement_hash_candidate(p_account uuid,p_date date,p_value numeric,p_type text,p_description text,p_external text)
RETURNS text LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $hash$
DECLARE label text; key text; normalized text;
BEGIN
 IF p_account IS NULL OR p_date IS NULL OR p_date NOT BETWEEN date '0001-01-01' AND date '9999-12-31'
 OR p_value IS NULL OR p_value::text IN ('NaN','Infinity','-Infinity') OR p_value<=0 OR p_value<>round(p_value,2) OR p_value*100>9007199254740991
 OR p_type IS NULL OR p_type NOT IN ('pagar','receber') OR p_description IS NULL OR btrim(p_description)='' THEN RAISE EXCEPTION 'invalid canonical statement identity'; END IF;
 normalized:=btrim(regexp_replace(regexp_replace(normalize(lower(p_description),NFD),U&'[\0300-\036F]','','g') COLLATE "C",'[^a-z0-9]+',' ','g'));
 label:=CASE WHEN p_type='receber' THEN 'entrada' ELSE 'saida' END;
 key:=p_account::text||'|'||CASE WHEN coalesce(p_external,'')<>'' THEN 'ofx|'||p_external||'|' ELSE '' END||to_char(p_date,'YYYY-MM-DD')||'|'||to_char(p_value,'FM9999999999999990.00')||'|'||label||'|'||normalized;
 RETURN encode(sha256(convert_to(key,'UTF8')),'hex');
END $hash$;
REVOKE ALL ON FUNCTION public.fin_e3_statement_hash_candidate(uuid,date,numeric,text,text,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.fin_e3_statement_authorized_batch_candidate(p_account uuid,p_file_name text,p_file_type text,p_rows jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $batch$
DECLARE r record;
BEGIN
 IF public.fin_e3_statement_admin_candidate() IS DISTINCT FROM true THEN RAISE EXCEPTION 'statement administrator required'; END IF;
 IF p_rows IS NULL OR jsonb_typeof(p_rows)<>'array' THEN RAISE EXCEPTION 'invalid statement batch'; END IF;
 IF jsonb_array_length(p_rows) NOT BETWEEN 1 AND 300 THEN RAISE EXCEPTION 'invalid statement batch size'; END IF;
 FOR r IN SELECT * FROM jsonb_to_recordset(p_rows) x(movement_date date,value numeric,type text,description text,external_id text,hash text) LOOP
  IF r.hash IS DISTINCT FROM public.fin_e3_statement_hash_candidate(p_account,r.movement_date,r.value,r.type,r.description,r.external_id) THEN RAISE EXCEPTION 'statement identity mismatch'; END IF;
 END LOOP;
 -- A bounded, conservative laboratory cut: do not wait behind old writers.
 -- These locks prevent concurrent DML through paths that do not take our hash locks.
 -- They do not prevent a later legacy writer from posting a duplicate after commit.
 LOCK TABLE public.financial_entries,public.financial_movements,public.financial_accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 IF EXISTS(
  SELECT 1 FROM jsonb_array_elements(p_rows) WITH ORDINALITY a(item,n)
  JOIN jsonb_array_elements(p_rows) WITH ORDINALITY b(item,n) ON a.n<b.n
  WHERE (a.item->>'mode' IN ('new','entry') OR b.item->>'mode' IN ('new','entry'))
    AND a.item->>'type'=b.item->>'type' AND (a.item->>'value')::numeric=(b.item->>'value')::numeric
    AND abs((a.item->>'movement_date')::date-(b.item->>'movement_date')::date)<=7
 ) THEN RAISE EXCEPTION 'statement possible repeated batch fact requires review'; END IF;
 -- Recheck the ledger on the server; a different format/description must not
 -- silently create another movement. Same-day equal-value facts may be legitimate,
 -- but require individual review. Never infer a duplicate or auto-link.
 FOR r IN SELECT * FROM jsonb_to_recordset(p_rows) x(mode text,type text,movement_date date,value numeric,hash text,entry_id uuid,movement_id uuid) LOOP
  IF r.mode='new' AND NOT EXISTS(SELECT 1 FROM public.financial_entries e WHERE e.import_hash=r.hash) THEN
   IF EXISTS(SELECT 1 FROM public.financial_entries e WHERE e.lifecycle_status='active' AND e.type=r.type AND (e.account_id=p_account OR e.account_id IS NULL) AND e.due_date BETWEEN r.movement_date-7 AND r.movement_date+7 AND (e.value=r.value OR e.value-e.value_paid=r.value))
   OR EXISTS(SELECT 1 FROM public.financial_movements m JOIN public.financial_entries e ON e.id=m.entry_id WHERE e.type=r.type AND (m.account_id=p_account OR m.account_id IS NULL) AND m.movement_date BETWEEN r.movement_date-7 AND r.movement_date+7 AND m.value=r.value)
   THEN RAISE EXCEPTION 'statement possible existing fact requires review'; END IF;
  ELSIF r.mode='entry' AND NOT EXISTS(SELECT 1 FROM public.financial_movements m WHERE m.import_hash=r.hash) THEN
   IF EXISTS(SELECT 1 FROM public.financial_movements m JOIN public.financial_entries e ON e.id=m.entry_id WHERE e.type=r.type AND (m.account_id=p_account OR m.account_id IS NULL) AND m.movement_date BETWEEN r.movement_date-7 AND r.movement_date+7 AND m.value=r.value)
   THEN RAISE EXCEPTION 'statement possible existing movement requires review'; END IF;
  END IF;
 END LOOP;
 RETURN public.fin_e3_import_statement_batch_v1(p_account,p_file_name,p_file_type,p_rows);
END $batch$;
REVOKE ALL ON FUNCTION public.fin_e3_statement_authorized_batch_candidate(uuid,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
-- The readiness RPC remains false and inaccessible. This wrapper does not grant any
-- capability or validate a genuine bank document. Same facts with edited text or
-- a different file format still need duplicate review and cross-writer protection.
