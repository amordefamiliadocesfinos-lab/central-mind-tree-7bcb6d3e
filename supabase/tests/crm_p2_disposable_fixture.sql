-- Minimal synthetic shape; not a reconstruction of production.
CREATE TABLE public.crm_p2_disposable_marker(marker text PRIMARY KEY);
INSERT INTO public.crm_p2_disposable_marker VALUES ('CRM-P2-SYNTHETIC-ONLY');
REVOKE ALL ON public.crm_p2_disposable_marker FROM PUBLIC,anon,authenticated;
CREATE TABLE public.contacts(id uuid PRIMARY KEY);
CREATE TABLE public.app_users(id uuid PRIMARY KEY,auth_user_id uuid REFERENCES auth.users(id),is_active boolean NOT NULL,role text NOT NULL);
CREATE TABLE public.app_user_module_grants(auth_user_id uuid REFERENCES auth.users(id),module_key text,PRIMARY KEY(auth_user_id,module_key));
CREATE TABLE public.service_conversations(id uuid PRIMARY KEY,contact_id uuid NOT NULL REFERENCES public.contacts(id));
CREATE TABLE public.service_messages(id uuid PRIMARY KEY,conversation_id uuid NOT NULL REFERENCES public.service_conversations(id),sender text NOT NULL);
ALTER TABLE public.contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_user_module_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.contacts,public.app_users,public.app_user_module_grants,public.service_conversations,public.service_messages FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.contacts,public.app_users,public.app_user_module_grants,public.service_conversations,public.service_messages TO service_role;
GRANT USAGE ON SCHEMA auth TO service_role;
GRANT SELECT ON auth.sessions TO service_role;
-- Reproduce the media policy shape observed in Core, only in this fixture.
CREATE POLICY crm_p2_fixture_media_read ON storage.objects FOR SELECT TO public USING(bucket_id='media');
CREATE POLICY crm_p2_fixture_media_insert ON storage.objects FOR INSERT TO public WITH CHECK(bucket_id='media');
CREATE POLICY crm_p2_fixture_media_update ON storage.objects FOR UPDATE TO public USING(bucket_id='media') WITH CHECK(bucket_id='media');
CREATE POLICY crm_p2_fixture_media_delete ON storage.objects FOR DELETE TO public USING(bucket_id='media');
