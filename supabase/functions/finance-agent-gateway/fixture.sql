-- Synthetic schema matching the fields used by native G3 migrations; never production data.
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
CREATE TABLE auth.users(id uuid PRIMARY KEY,is_anonymous boolean);
CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid,not_after timestamptz);
CREATE TABLE public.app_users(auth_user_id uuid,role text,access_model text,is_active boolean);
CREATE TABLE public.app_admin_capabilities(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),auth_user_id uuid,capability text,active boolean DEFAULT true,revoked_at timestamptz,granted_by_auth_user_id uuid,
 CONSTRAINT app_admin_capabilities_capability_check CHECK(capability IN('nucleo_manage','provision_users')));
CREATE TABLE public.financial_accounts(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name text,type text,is_active boolean DEFAULT true,current_balance numeric DEFAULT 1000);
CREATE TABLE public.financial_categories(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name text,type text,is_active boolean DEFAULT true);
CREATE TABLE public.purchase_orders(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),internal_purchase_number text);
CREATE TABLE public.financial_entries(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),type text NOT NULL,description text NOT NULL,value numeric NOT NULL,value_paid numeric NOT NULL DEFAULT 0,
 due_date date NOT NULL,original_due_date date,payment_date date,account_id uuid REFERENCES public.financial_accounts,category_id uuid REFERENCES public.financial_categories,
 lifecycle_status text DEFAULT 'active',is_conciliated boolean DEFAULT false,updated_at timestamptz DEFAULT now(),
 purchase_order_id uuid REFERENCES public.purchase_orders,purchase_installment_number int,order_id uuid,
 notes text,import_source text,import_file_name text,import_file_type text,imported_at timestamptz,imported_by text,
 import_hash text UNIQUE,import_external_id text,import_transaction_date date,competence_date date
);
CREATE TABLE public.financial_movements(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),entry_id uuid REFERENCES public.financial_entries);
INSERT INTO auth.users VALUES('701c0612-a2da-4a8e-b9f1-4322d801ca8c',false);
INSERT INTO public.app_users VALUES('701c0612-a2da-4a8e-b9f1-4322d801ca8c','Administrador','legacy',true);
INSERT INTO public.app_admin_capabilities(auth_user_id,capability) VALUES('701c0612-a2da-4a8e-b9f1-4322d801ca8c','nucleo_manage'),('701c0612-a2da-4a8e-b9f1-4322d801ca8c','provision_users');
