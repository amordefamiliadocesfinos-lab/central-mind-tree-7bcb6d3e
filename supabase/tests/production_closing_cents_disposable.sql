-- PostgreSQL disposable regression of the production closing cent allocation.
-- No business tables or data are modified.
DO $test$
DECLARE
 c record;
 values_json jsonb;
 actual_total numeric;
 actual_count integer;
BEGIN
 FOR c IN
  SELECT * FROM (VALUES
   ('real_two_half_cents', '[["ADAO",454.975],["VIVIANE",804.275]]'::jsonb,
    '[{"name":"ADAO","value":454.98},{"name":"VIVIANE","value":804.27}]'::jsonb, 1259.25::numeric),
   ('simple_exact', '[["A",10.00],["B",20.00]]'::jsonb,
    '[{"name":"A","value":10.00},{"name":"B","value":20.00}]'::jsonb, 30.00::numeric),
   ('three_fractional', '[["A",0.005],["B",0.005],["C",0.005]]'::jsonb,
    '[{"name":"A","value":0.01},{"name":"B","value":0.01},{"name":"C","value":0.00}]'::jsonb, 0.02::numeric),
   ('fraction_priority', '[["A",1.004],["B",2.006]]'::jsonb,
    '[{"name":"A","value":1.00},{"name":"B","value":2.01}]'::jsonb, 3.01::numeric),
   ('one_operator', '[["A",0.005]]'::jsonb,
    '[{"name":"A","value":0.01}]'::jsonb, 0.01::numeric)
  ) cases(name, input, expected, target)
 LOOP
  WITH raw AS (
    SELECT e->>0 AS name,(e->>1)::numeric AS amount
    FROM jsonb_array_elements(c.input) e
  ), floors AS (
    SELECT name,amount,floor(amount*100) base_cents,
           (amount*100-floor(amount*100)) fractional_cent FROM raw
  ), budget AS (
    SELECT round(sum(amount)*100,0)-sum(base_cents) missing_cents FROM floors
  ), allocated AS (
    SELECT name,(base_cents + CASE WHEN
      row_number() OVER (ORDER BY fractional_cent DESC, name ASC) <= (SELECT missing_cents FROM budget)
      THEN 1 ELSE 0 END)/100 AS value FROM floors
  )
  SELECT jsonb_agg(jsonb_build_object('name',name,'value',value) ORDER BY name),
         sum(value),count(*)
  INTO values_json,actual_total,actual_count
  FROM allocated;
  IF values_json IS DISTINCT FROM c.expected OR actual_total<>c.target THEN
    RAISE EXCEPTION 'cent allocation failed for %: actual %, sum % expected %, sum %',
      c.name, values_json,actual_total,c.expected,c.target;
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(values_json) x
     WHERE (x->>'value')::numeric <> round((x->>'value')::numeric,2)) THEN
    RAISE EXCEPTION 'non-cent value recorded in %',c.name;
  END IF;
  RAISE NOTICE 'OK %: % obligations totaling %',c.name,actual_count,actual_total;
 END LOOP;
END $test$;
