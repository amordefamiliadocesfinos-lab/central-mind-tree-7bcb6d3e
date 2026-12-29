-- Disposable database, independent from the B4 platform fixture.
CREATE DATABASE ope_r7_fixture;
\connect ope_r7_fixture
CREATE TABLE public.economic_rule_versions(id uuid PRIMARY KEY,engine_key text,engine_version text,rule_key text,rule_version text,marketplace text,effective_from date,status text,parameters jsonb,source_summary text);
CREATE TABLE public.orders(id uuid PRIMARY KEY,internal_order_number text,channel text,operational_status text,status text,operational_destination text,operational_destination_details jsonb,total numeric);
CREATE TABLE public.order_separation(id uuid PRIMARY KEY,order_id uuid REFERENCES public.orders(id),separation_status text,operational_destination text);
INSERT INTO public.orders VALUES
 ('b528236e-849b-4433-9bde-49abdecd6ac0','PED-00526','whatsapp','finalized','pendente',NULL,'{}',115),
 ('00000000-0000-4000-8000-000000000001','PED-other','whatsapp','finalized','pago',NULL,'{}',50);
INSERT INTO public.order_separation VALUES
 ('4896576a-3b99-406d-9940-cdc93e253e65','b528236e-849b-4433-9bde-49abdecd6ac0','finalized',NULL);
\ir ../../drizzle/migrations/0134_ope_dispatch_physical_patterns.sql
\ir ../../drizzle/migrations/0134_ope_dispatch_physical_patterns.sql
DO $$
BEGIN
 IF (SELECT count(*) FROM public.economic_rule_versions)<>1 OR (SELECT jsonb_array_length(parameters->'rules') FROM public.economic_rule_versions)<>8 THEN RAISE EXCEPTION 'invalid rule or duplicate'; END IF;
 IF (SELECT count(*) FROM public.economic_rule_versions r CROSS JOIN LATERAL jsonb_array_elements(r.parameters->'rules') x WHERE x ? 'estimatedDimensions')<>2 THEN RAISE EXCEPTION 'missing analogue evidence'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.orders WHERE internal_order_number='PED-00526' AND operational_destination='transportadora' AND operational_destination_details->>'dispatch_mode'='company_dropoff' AND operational_status='finalized' AND status='pendente' AND total=115) THEN RAISE EXCEPTION 'order status/payment altered'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.order_separation WHERE id='4896576a-3b99-406d-9940-cdc93e253e65' AND operational_destination='academia_ponto_logistico' AND separation_status='finalized') THEN RAISE EXCEPTION 'separation not preserved'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.orders WHERE internal_order_number='PED-other' AND operational_destination IS NULL AND status='pago' AND total=50) THEN RAISE EXCEPTION 'unrelated order altered'; END IF;
END $$;
