\set ON_ERROR_STOP on
BEGIN;
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.app_users(auth_user_id uuid,is_active boolean,access_model text,role text);
CREATE TABLE public.contacts(id uuid PRIMARY KEY,is_active boolean,commercial_opt_out boolean,type text,next_action_text text,next_action_date timestamptz,next_contact_date timestamptz);
CREATE TABLE public.service_conversations(id uuid PRIMARY KEY,contact_id uuid REFERENCES contacts(id),status text,needs_reply boolean,attendance_state text,return_at timestamptz,last_inbound_at timestamptz,last_outbound_at timestamptz,last_message_at timestamptz,created_at timestamptz DEFAULT '2026-12-01 00:00Z');
CREATE TABLE public.service_messages(id uuid PRIMARY KEY,conversation_id uuid REFERENCES service_conversations(id),direction text,sender text,is_ai_suggested boolean,message_type text,created_at timestamptz,content text);
CREATE TABLE public.tasks(contact_id uuid,deleted_at timestamptz,status text);
CREATE TABLE public.contact_history(id uuid DEFAULT gen_random_uuid() PRIMARY KEY,contact_id uuid,event_type text,interaction_type text,event_code text,description text,interaction_date timestamptz,event_metadata jsonb);
\ir ../../drizzle/migrations/0048_crm_simple_confirmation_triage.sql
\ir ../../drizzle/migrations/0050_crm_confirmation_legacy_eligibility.sql
DO $$ BEGIN
 IF has_function_privilege('authenticated','public.crm_acknowledge_simple_confirmation(uuid,uuid)','EXECUTE') OR has_function_privilege('anon','public.crm_acknowledge_simple_confirmation(uuid,uuid)','EXECUTE') OR has_function_privilege('service_role','public.crm_acknowledge_simple_confirmation(uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'hard off failed'; END IF;
END $$;
INSERT INTO app_users VALUES('10000000-0000-0000-0000-000000000001',true,'legacy','ADMINISTRADOR');
INSERT INTO contacts VALUES('20000000-0000-0000-0000-000000000001',true,false,'cliente',null,null,null);
INSERT INTO service_conversations(id,contact_id,status,needs_reply,attendance_state,return_at,last_inbound_at,last_outbound_at,last_message_at) VALUES('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','open',true,'responder',null,'2026-12-02 19:00Z','2026-12-02 18:00Z','2026-12-02 19:00Z');
INSERT INTO service_messages VALUES
('40000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','inbound','customer',false,'text','2026-12-02 17:00Z','Qual o valor?'),
('40000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000001','outbound','agent',false,'text','2026-12-02 18:00Z','Obrigado, até logo!'),
('40000000-0000-0000-0000-000000000003','30000000-0000-0000-0000-000000000001','inbound','customer',false,'text','2026-12-02 19:00Z','👍');

-- Compare permissions after the exact release migration, using real SQL roles in isolation.
\ir ../../drizzle/migrations/0052_crm_confirmation_controlled_release.sql
GRANT USAGE ON SCHEMA auth TO authenticated;
GRANT SELECT ON app_users,contacts,service_conversations,service_messages,tasks,contact_history TO authenticated;
GRANT UPDATE ON contacts,service_conversations TO authenticated;
GRANT INSERT ON contact_history TO authenticated;
INSERT INTO app_users VALUES('10000000-0000-0000-0000-000000000002',true,'legacy','PRODUÇÃO');
INSERT INTO contact_history(contact_id,event_code,interaction_date,event_metadata) VALUES('20000000-0000-0000-0000-000000000001','contact_attempted','2026-12-02 18:30Z',jsonb_build_object('source','inbox_canonical_result','result_code','CRM-RES-016','handoff_required',false));
DO $$ BEGIN
 IF NOT has_function_privilege('authenticated','public.crm_acknowledge_simple_confirmation(uuid,uuid)','EXECUTE') OR has_function_privilege('anon','public.crm_acknowledge_simple_confirmation(uuid,uuid)','EXECUTE') OR has_function_privilege('service_role','public.crm_acknowledge_simple_confirmation(uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'release ACL mismatch'; END IF;
END $$;
SET LOCAL ROLE authenticated;
DO $$
DECLARE c uuid:='30000000-0000-0000-0000-000000000001'; m uuid:='40000000-0000-0000-0000-000000000003';
BEGIN
 PERFORM set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
 BEGIN
  PERFORM public.crm_acknowledge_simple_confirmation(c,m);
  RAISE EXCEPTION 'nonadmin accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
 IF public.crm_acknowledge_simple_confirmation(c,m)<>'recorded' THEN RAISE EXCEPTION 'admin failed'; END IF;
 IF public.crm_acknowledge_simple_confirmation(c,m)<>'already_recorded' THEN RAISE EXCEPTION 'idempotence failed'; END IF;
 IF (SELECT count(*) FROM contact_history WHERE event_code='crm_simple_confirmation_triage')<>1 THEN RAISE EXCEPTION 'duplicate event'; END IF;
END $$;
RESET ROLE;
REVOKE EXECUTE ON FUNCTION public.crm_acknowledge_simple_confirmation(uuid,uuid) FROM authenticated;
DO $$ BEGIN
 IF has_function_privilege('authenticated','public.crm_acknowledge_simple_confirmation(uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'rollback ACL failed'; END IF;
END $$;
ROLLBACK;
