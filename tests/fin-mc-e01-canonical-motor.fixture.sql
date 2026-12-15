-- Exact Core function definitions recovered 14/12/2026, synthetic fixture only.
CREATE SCHEMA fin_e3_card_private;
CREATE OR REPLACE FUNCTION fin_e3_card_private.statement_hash(p_account uuid, p_date date, p_value numeric, p_type text, p_description text, p_external text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE label text; key text; normalized text;
BEGIN
 IF p_account IS NULL OR p_date IS NULL OR p_date NOT BETWEEN date '0001-01-01' AND date '9999-12-31'
 OR p_value IS NULL OR p_value::text IN ('NaN','Infinity','-Infinity') OR p_value<=0 OR p_value<>round(p_value,2) OR p_value*100>9007199254740991
 OR p_type IS NULL OR p_type NOT IN ('pagar','receber') OR p_description IS NULL OR btrim(p_description)='' THEN RAISE EXCEPTION 'invalid canonical statement identity'; END IF;
 normalized:=btrim(regexp_replace(regexp_replace(normalize(lower(p_description),NFD),U&'[\0300-\036F]','','g') COLLATE "C",'[^a-z0-9]+',' ','g'));
 label:=CASE WHEN p_type='receber' THEN 'entrada' ELSE 'saida' END;
 key:=p_account::text||'|'||CASE WHEN coalesce(p_external,'')<>'' THEN 'ofx|'||p_external||'|' ELSE '' END||to_char(p_date,'YYYY-MM-DD')||'|'||to_char(p_value,'FM9999999999999990.00')||'|'||label||'|'||normalized;
 RETURN encode(sha256(convert_to(key,'UTF8')),'hex');
END $function$;

CREATE OR REPLACE FUNCTION public.update_account_balance()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.financial_accounts
    SET current_balance = current_balance + (
      CASE WHEN (SELECT type FROM public.financial_entries WHERE id=NEW.entry_id)='receber'
           THEN NEW.value ELSE -NEW.value END
    ), updated_at=now()
    WHERE id=NEW.account_id AND
      (balance_opening_date IS NULL OR NEW.movement_date IS NULL OR NEW.movement_date >= balance_opening_date);
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE public.financial_accounts
    SET current_balance = current_balance - (
      CASE WHEN (SELECT type FROM public.financial_entries WHERE id=OLD.entry_id)='receber'
           THEN OLD.value ELSE -OLD.value END
    ), updated_at=now()
    WHERE id=OLD.account_id AND
      (balance_opening_date IS NULL OR OLD.movement_date IS NULL OR OLD.movement_date >= balance_opening_date);
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_entry_value_paid()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' OR TG_OP = 'UPDATE' THEN
    UPDATE public.financial_entries 
    SET value_paid = COALESCE((
      SELECT SUM(value) FROM public.financial_movements WHERE entry_id = NEW.entry_id
    ), 0),
    updated_at = now()
    WHERE id = NEW.entry_id;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE public.financial_entries 
    SET value_paid = COALESCE((
      SELECT SUM(value) FROM public.financial_movements WHERE entry_id = OLD.entry_id
    ), 0),
    updated_at = now()
    WHERE id = OLD.entry_id;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER update_balance_on_movement AFTER INSERT OR DELETE ON public.financial_movements FOR EACH ROW EXECUTE FUNCTION public.update_account_balance();
CREATE TRIGGER update_value_paid_on_movement AFTER INSERT OR UPDATE OR DELETE ON public.financial_movements FOR EACH ROW EXECUTE FUNCTION public.update_entry_value_paid();
