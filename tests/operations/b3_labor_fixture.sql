-- Supplements existing disposable B8 fixture. No production data.
ALTER TABLE public.orders ADD COLUMN internal_order_number text;
CREATE TABLE public.contacts(id uuid PRIMARY KEY,is_active boolean);
CREATE TABLE public.financial_salary_terms(contact_id uuid,revision integer,mode text,monthly_amount numeric,effective_from date);
CREATE TABLE public.order_preparation_observations(id uuid PRIMARY KEY,order_id uuid,revision integer,observed_at timestamptz,preparation_seconds integer);
INSERT INTO public.contacts VALUES('cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
INSERT INTO public.financial_salary_terms VALUES('cccccccc-cccc-4ccc-8ccc-cccccccccccc',1,'fixed',3000,date_trunc('month',now() AT TIME ZONE 'America/Sao_Paulo')::date);
UPDATE public.orders SET internal_order_number='PED-FIXTURE' WHERE id='33333333-3333-4333-8333-333333333333';
INSERT INTO public.orders(id,channel,order_number,status,operational_status) VALUES
 ('88888888-8888-4888-8888-888888888888','direto','CANCEL','cancelado','cancelled'),
 ('99999999-9999-4999-8999-999999999999','direto','OTHER','pendente','finalized');
INSERT INTO public.order_preparation_observations VALUES
 ('11111111-aaaa-4111-8111-111111111111','33333333-3333-4333-8333-333333333333',1,now(),120),
 ('22222222-aaaa-4222-8222-222222222222','33333333-3333-4333-8333-333333333333',2,now(),300),
 ('33333333-aaaa-4333-8333-333333333333','55555555-5555-4555-8555-555555555555',1,now(),NULL),
 ('44444444-aaaa-4444-8444-444444444444','88888888-8888-4888-8888-888888888888',1,now(),600),
 ('55555555-aaaa-4555-8555-555555555555','99999999-9999-4999-8999-999999999999',1,now(),600),
 ('66666666-aaaa-4666-8666-666666666666','99999999-9999-4999-8999-999999999999',2,now()+interval '1 month',600);
