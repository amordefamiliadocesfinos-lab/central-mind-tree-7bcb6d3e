-- FM-10 | CRM17 S4.3 | 0050 | SQL Editor do backend oficial xkskyutmtlhivvpfxkjg
-- PR #1605; main a1cebd631dbee6a1b01e484c84ec2ab7021b2d3c; manter automacao desativada.
DO $admin0050$
DECLARE
 payload constant text := $payload0050$-- S4.3: atomic, message-scoped acknowledgement, no trigger or scheduler.
CREATE OR REPLACE FUNCTION public.crm_acknowledge_simple_confirmation(p_conversation uuid,p_message uuid)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $crm$
DECLARE
  c public.service_conversations%ROWTYPE;
  k public.contacts%ROWTYPE;
  m public.service_messages%ROWTYPE;
  o public.service_messages%ROWTYPE;
  actor uuid := auth.uid();
  closure text;
BEGIN
  IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.app_users WHERE auth_user_id=actor AND is_active AND access_model='legacy' AND upper(btrim(role))='ADMINISTRADOR')
  THEN RAISE EXCEPTION 'CRM: administrador autenticado requerido' USING ERRCODE='42501'; END IF;
  SELECT * INTO c FROM public.service_conversations WHERE id=p_conversation;
  IF NOT FOUND OR c.contact_id IS NULL THEN RETURN 'not_eligible'; END IF;
  SELECT * INTO k FROM public.contacts WHERE id=c.contact_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_eligible'; END IF;
  SELECT * INTO c FROM public.service_conversations WHERE id=p_conversation AND contact_id=k.id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_eligible'; END IF;
  IF EXISTS(SELECT 1 FROM public.contact_history h WHERE h.contact_id=k.id AND h.event_code='crm_simple_confirmation_triage' AND h.event_metadata->>'conversation_id'=p_conversation::text AND h.event_metadata->>'message_id'=p_message::text)
  THEN RETURN 'already_recorded'; END IF;
  IF c.status IS DISTINCT FROM 'open' OR c.needs_reply IS DISTINCT FROM true OR c.attendance_state IS NULL OR c.attendance_state NOT IN ('responder','em_atendimento')
    OR c.return_at IS NOT NULL OR k.is_active IS DISTINCT FROM true OR k.commercial_opt_out IS DISTINCT FROM false
    OR k.type IS NULL OR k.type='fornecedor' OR k.next_action_text IS NOT NULL OR k.next_action_date IS NOT NULL OR k.next_contact_date IS NOT NULL
    OR EXISTS(SELECT 1 FROM public.tasks t WHERE t.contact_id=k.id AND t.deleted_at IS NULL AND t.status IS DISTINCT FROM 'concluído')
    OR EXISTS(SELECT 1 FROM public.service_conversations s WHERE s.contact_id=k.id AND s.id<>c.id AND (s.needs_reply OR s.return_at IS NOT NULL))
  THEN RETURN 'not_eligible'; END IF;
  SELECT * INTO m FROM public.service_messages WHERE conversation_id=c.id ORDER BY created_at DESC,id DESC LIMIT 1;
  IF NOT FOUND OR m.id IS DISTINCT FROM p_message OR m.direction IS DISTINCT FROM 'inbound' OR m.sender IS DISTINCT FROM 'customer'
    OR m.is_ai_suggested IS DISTINCT FROM false OR m.message_type IS DISTINCT FROM 'text'
    OR m.created_at IS NULL OR m.created_at IS DISTINCT FROM c.last_inbound_at OR m.created_at IS DISTINCT FROM c.last_message_at
    OR m.content IS NULL OR btrim(m.content) NOT IN ('👍','👌','✅','🙏')
    OR (SELECT count(*) FROM public.service_messages WHERE conversation_id=c.id AND created_at=m.created_at)<>1
  THEN RETURN 'not_eligible'; END IF;
  SELECT * INTO o FROM public.service_messages WHERE conversation_id=c.id ORDER BY created_at DESC,id DESC OFFSET 1 LIMIT 1;
  IF NOT FOUND OR o.direction IS DISTINCT FROM 'outbound' OR o.sender IS DISTINCT FROM 'agent' OR o.is_ai_suggested IS DISTINCT FROM false
    OR o.message_type IS DISTINCT FROM 'text' OR o.created_at IS NULL OR o.created_at IS DISTINCT FROM c.last_outbound_at OR o.created_at>=m.created_at
    OR o.content IS NULL OR (SELECT count(*) FROM public.service_messages WHERE conversation_id=c.id AND created_at=o.created_at)<>1
  THEN RETURN 'not_eligible'; END IF;
  closure:=translate(lower(btrim(o.content)),'áàâãéêíóôõúç','aaaaeeiooouc');
  IF closure !~ '^(obrigad[oa]|muito obrigad[oa]|valeu|ate logo|ate mais|tchau)([.! ,]+(obrigad[oa]|ate logo|ate mais|tchau))?[.! ]*$'
  THEN RETURN 'not_eligible'; END IF;
  -- Prefer explicit conversation identity. Historical canonical Inbox results
  -- without that field may be reused only for a contact with one conversation,
  -- within the same message interval, and after that conversation was created.
  IF NOT EXISTS(SELECT 1 FROM public.contact_history h
    WHERE h.contact_id=k.id AND (
      h.event_metadata->>'conversation_id'=c.id::text OR (
        h.event_metadata->>'conversation_id' IS NULL
        AND h.event_metadata->>'source'='inbox_canonical_result'
        AND (SELECT count(*) FROM public.service_conversations s WHERE s.contact_id=k.id)=1
        AND h.interaction_date>=c.created_at
      ))
      AND h.event_metadata->>'result_code' IS NOT NULL AND h.event_code IS DISTINCT FROM 'stage_changed'
      AND h.interaction_date BETWEEN coalesce((SELECT max(s.created_at) FROM public.service_messages s WHERE s.conversation_id=c.id AND s.direction='inbound' AND s.created_at<o.created_at),o.created_at) AND m.created_at
      AND h.event_metadata->>'handoff_required'='false')
    OR coalesce((SELECT h.event_metadata->>'handoff_required' FROM public.contact_history h WHERE h.contact_id=k.id AND h.event_metadata->>'result_code' IS NOT NULL AND h.event_code IS DISTINCT FROM 'stage_changed' ORDER BY h.interaction_date DESC NULLS LAST,h.id DESC LIMIT 1),'false')<>'false'
  THEN RETURN 'not_eligible'; END IF;
  UPDATE public.service_conversations SET needs_reply=false,attendance_state='aguardando_cliente'
    WHERE id=c.id AND contact_id=k.id AND needs_reply=true AND last_inbound_at=m.created_at AND last_outbound_at=o.created_at AND last_message_at=m.created_at;
  IF NOT FOUND THEN RETURN 'not_eligible'; END IF;
  INSERT INTO public.contact_history(contact_id,event_type,interaction_type,event_code,description,interaction_date,event_metadata)
    VALUES(k.id,'contact','sistema','crm_simple_confirmation_triage','Triagem automática: confirmação simples sem resposta necessária.',now(),
      jsonb_build_object('source','crm_s43','conversation_id',c.id,'message_id',m.id,'inbound_at',m.created_at,'actor_auth_uid',actor));
  RETURN 'recorded';
END;
$crm$;
--> statement-breakpoint
-- Hard off until explicit activation: no new executable permission.
REVOKE ALL ON FUNCTION public.crm_acknowledge_simple_confirmation(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
$payload0050$;
 expected_hash constant text := 'd1891a40fb71ebc418ed669ffb976441a57155d760aa8700e8970252a66e8f48';
 predecessor_hash constant text := '17381da5022daf978a7dc78dcc253fedd1fa016893bc9b4721b667b2e51390b9';
 target_when constant bigint := 1796918400003;
 previous_when constant bigint := 1796918400002;
 statement_sql text;
BEGIN
 IF current_database()<>'postgres' OR current_user<>'postgres' THEN RAISE EXCEPTION 'CRM0050: ambiente administrativo inesperado'; END IF;
 IF encode(sha256(convert_to(payload,'UTF8')),'hex') IS DISTINCT FROM expected_hash THEN RAISE EXCEPTION 'CRM0050: hash divergente'; END IF;
 LOCK TABLE drizzle.__drizzle_migrations IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 IF NOT EXISTS(SELECT 1 FROM drizzle.__drizzle_migrations WHERE id=52 AND hash=predecessor_hash AND created_at=previous_when) OR (SELECT count(*) FROM drizzle.__drizzle_migrations WHERE created_at=previous_when)<>1 THEN RAISE EXCEPTION 'CRM0050: predecessor divergente'; END IF;
 IF EXISTS(SELECT 1 FROM drizzle.__drizzle_migrations WHERE hash=expected_hash OR created_at=target_when) THEN
  IF (SELECT count(*) FROM drizzle.__drizzle_migrations WHERE hash=expected_hash OR created_at=target_when)=1 AND EXISTS(SELECT 1 FROM drizzle.__drizzle_migrations WHERE hash=expected_hash AND created_at=target_when) THEN
   IF NOT (EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('public.crm_acknowledge_simple_confirmation(uuid,uuid)') AND md5(p.prosrc)='1e8b7985f14a9d90374f62d4168ed16b' AND NOT p.prosecdef AND p.prorettype='text'::regtype AND p.proconfig @> ARRAY['search_path=public, pg_temp']) AND NOT has_function_privilege('anon','public.crm_acknowledge_simple_confirmation(uuid,uuid)','EXECUTE') AND NOT has_function_privilege('authenticated','public.crm_acknowledge_simple_confirmation(uuid,uuid)','EXECUTE') AND NOT has_function_privilege('service_role','public.crm_acknowledge_simple_confirmation(uuid,uuid)','EXECUTE')) THEN RAISE EXCEPTION 'CRM0050: contrato instalado divergente'; END IF;
   RAISE NOTICE 'CRM0050: ja instalada e registrada'; RETURN;
  END IF;
  RAISE EXCEPTION 'CRM0050: conflito no ledger';
 END IF;
 IF (SELECT count(*) FROM drizzle.__drizzle_migrations)<>52 OR (SELECT max(created_at) FROM drizzle.__drizzle_migrations) IS DISTINCT FROM previous_when THEN RAISE EXCEPTION 'CRM0050: ordem do ledger mudou'; END IF;
 IF NOT (EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('public.crm_acknowledge_simple_confirmation(uuid,uuid)') AND md5(p.prosrc)='fa305c13324c4ad1a6ce34f0a9afda52' AND NOT p.prosecdef AND p.prorettype='text'::regtype AND p.proconfig @> ARRAY['search_path=public, pg_temp']) AND NOT has_function_privilege('anon','public.crm_acknowledge_simple_confirmation(uuid,uuid)','EXECUTE') AND NOT has_function_privilege('authenticated','public.crm_acknowledge_simple_confirmation(uuid,uuid)','EXECUTE') AND NOT has_function_privilege('service_role','public.crm_acknowledge_simple_confirmation(uuid,uuid)','EXECUTE')) THEN RAISE EXCEPTION 'CRM0050: contrato anterior divergente'; END IF;
 FOREACH statement_sql IN ARRAY string_to_array(payload,'--> statement-breakpoint') LOOP EXECUTE statement_sql; END LOOP;
 IF NOT (EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('public.crm_acknowledge_simple_confirmation(uuid,uuid)') AND md5(p.prosrc)='1e8b7985f14a9d90374f62d4168ed16b' AND NOT p.prosecdef AND p.prorettype='text'::regtype AND p.proconfig @> ARRAY['search_path=public, pg_temp']) AND NOT has_function_privilege('anon','public.crm_acknowledge_simple_confirmation(uuid,uuid)','EXECUTE') AND NOT has_function_privilege('authenticated','public.crm_acknowledge_simple_confirmation(uuid,uuid)','EXECUTE') AND NOT has_function_privilege('service_role','public.crm_acknowledge_simple_confirmation(uuid,uuid)','EXECUTE')) THEN RAISE EXCEPTION 'CRM0050: contrato posterior divergente'; END IF;
 INSERT INTO drizzle.__drizzle_migrations(hash,created_at) VALUES(expected_hash,target_when);
 IF (SELECT count(*) FROM drizzle.__drizzle_migrations)<>53 OR (SELECT count(*) FROM drizzle.__drizzle_migrations WHERE hash=expected_hash AND created_at=target_when)<>1 THEN RAISE EXCEPTION 'CRM0050: registro divergente; rollback'; END IF;
 RAISE NOTICE 'CRM0050: instalada e registrada; execucao desativada';
END
$admin0050$;
