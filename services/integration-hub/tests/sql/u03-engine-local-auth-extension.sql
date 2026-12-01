-- Only the existing isolated GoTrue workflow after D11 verification.
DO $$ BEGIN
 IF current_setting('d11.fixture_local',true) IS DISTINCT FROM 'on' OR current_database()<>'postgres'
 THEN RAISE EXCEPTION 'local fixture required'; END IF;
END $$;
ALTER TABLE public.shopee_oauth_connections ADD COLUMN id uuid DEFAULT gen_random_uuid() NOT NULL,
 ADD COLUMN access_token_ciphertext text, ADD COLUMN refresh_token_ciphertext text,
 ADD COLUMN access_token_expires_at timestamptz, ADD COLUMN refresh_token_expires_at timestamptz,
 ADD COLUMN last_refreshed_at timestamptz, ADD COLUMN updated_at timestamptz,
 ADD COLUMN last_authenticated_at timestamptz, ADD COLUMN shop_name text, ADD COLUMN region text,
 ADD COLUMN main_account_id bigint, ADD COLUMN merchant_id bigint;
CREATE TABLE public.shopee_oauth_states(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),state_hash text UNIQUE NOT NULL,
 channel_account_id uuid NOT NULL REFERENCES public.channel_accounts(id),environment text NOT NULL,
 expires_at timestamptz NOT NULL,used_at timestamptz);
ALTER TABLE public.shopee_oauth_states ENABLE ROW LEVEL SECURITY;
\ir ../../../../supabase/migrations/20261112180000_shopee_adao_f12_resumable_checkpoint.sql
\ir ../../../../supabase/migrations/20261112220000_shopee_adao_f12_ack_core_reconciliation.sql
\ir ../../../../supabase/migrations/20261112233000_shopee_adao_f12_staged_lease_recovery.sql
INSERT INTO public.channel_accounts(id,name,is_active,platform_id) VALUES
 ('b4027369-5abf-4ac1-ab24-862334fae892','SHOPEE ADÃO',true,'11111111-1111-4111-8111-111111111111'),
 ('d26c7a30-aa4a-4441-8012-600d70453689','SHOPEE CELIVIO',true,'11111111-1111-4111-8111-111111111111'),
 ('f81cb160-badf-4382-863e-b8fd78bdfe7a','SHOPEE PRISCILA',true,'11111111-1111-4111-8111-111111111111');
INSERT INTO public.shopee_oauth_connections(channel_account_id,shop_id,partner_id,environment,shop_status,authorization_expires_at,access_token_expires_at,refresh_token_expires_at,last_authenticated_at,last_refreshed_at,updated_at)
 SELECT id,shop,2047685,'live','NORMAL',clock_timestamp()+interval '1 day',clock_timestamp()+interval '3 hours',
 clock_timestamp()+interval '20 days',clock_timestamp()-interval '2 hours',clock_timestamp()-interval '1 hour',clock_timestamp()-interval '1 hour'
 FROM (VALUES ('b4027369-5abf-4ac1-ab24-862334fae892'::uuid,1156446003),('d26c7a30-aa4a-4441-8012-600d70453689'::uuid,1357031949),('f81cb160-badf-4382-863e-b8fd78bdfe7a'::uuid,255964662))v(id,shop);
UPDATE public.shopee_oauth_connections SET shop_status='NORMAL',authorization_expires_at=clock_timestamp()+interval '1 day' WHERE channel_account_id='8a8ad166-0317-4597-8be6-e43fb46b4d1b';
-- Mirror the production RLS boundary, not the permissive P4 fixture.
ALTER TABLE public.marketplace_raw_snapshots ENABLE ROW LEVEL SECURITY;
