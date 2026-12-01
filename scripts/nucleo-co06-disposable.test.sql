\set ON_ERROR_STOP on
BEGIN;
INSERT INTO public.nucleo_development_workstreams(id,code,kind,title)
VALUES ('ca666666-6666-4666-8666-111111111111','TSTCOL','modulo','CO06 same module'),('ca666666-6666-4666-8666-222222222222','OTHCOL','modulo','Other module');
INSERT INTO public.nucleo_development_workstreams(id,code,kind,title,parent_id)
VALUES ('ca666666-6666-4666-8666-333333333333','TSTCOL-A','frente','Source','ca666666-6666-4666-8666-111111111111'),('ca666666-6666-4666-8666-444444444444','TSTCOL-B','frente','Target','ca666666-6666-4666-8666-111111111111'),('ca666666-6666-4666-8666-555555555555','OTHCOL-C','frente','Other target','ca666666-6666-4666-8666-222222222222');
CREATE TEMP TABLE co06_before AS SELECT id,to_jsonb(w) AS state FROM public.nucleo_development_workstreams w;
CREATE TEMP TABLE co06_events AS SELECT id,to_jsonb(e) AS state FROM public.nucleo_development_events e;
INSERT INTO public.app_admin_capabilities(auth_user_id,capability) VALUES ('33333333-3333-4333-8333-333333333333','nucleo_manage') ON CONFLICT DO NOTHING;
DO $proposal$
DECLARE a record;b record;req constant uuid:='ca666666-6666-4666-8666-666666666666';src constant uuid:='ca666666-6666-4666-8666-333333333333';dst constant uuid:='ca666666-6666-4666-8666-444444444444';ref constant text:='https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1037#issuecomment-7314925205';
BEGIN
 SELECT * INTO a FROM nucleo_u06f_private.register_co_collaboration(req,src,'TSTCOL-A',dst,'TSTCOL-B','Collaboration fixture','Consult public technical sources only','Expected technical report','normal',ref);
 SELECT * INTO b FROM nucleo_u06f_private.register_co_collaboration(req,src,'TSTCOL-A',dst,'TSTCOL-B','Collaboration fixture','Consult public technical sources only','Expected technical report','normal',ref);
 IF a.confirmation<>'confirmado_por_readback' OR b.confirmation<>'confirmado_existente' OR a.request_id<>b.request_id OR EXISTS(SELECT 1 FROM public.nucleo_coordination_orders WHERE collaboration_id=req) THEN RAISE EXCEPTION 'proposal is not isolated/idempotent'; END IF;
 BEGIN PERFORM * FROM nucleo_u06f_private.register_co_collaboration(req,src,'TSTCOL-A',dst,'TSTCOL-B','Changed fixture','Consult public technical sources only','Expected technical report','normal',ref); RAISE EXCEPTION 'divergent replay'; EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN PERFORM * FROM nucleo_u06f_private.register_co_collaboration(gen_random_uuid(),src,'TSTCOL-A',dst,'TSTCOL-B','Other fixture','Consult public technical sources only','Expected technical report','normal',ref); RAISE EXCEPTION 'duplicate pair'; EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN PERFORM * FROM nucleo_u06f_private.register_co_collaboration(gen_random_uuid(),src,'TSTCOL-A',dst,'OTHCOL-C','Wrong identity','Consult public technical sources only','Expected technical report','normal',ref); RAISE EXCEPTION 'wrong destination accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM * FROM nucleo_u06f_private.register_co_collaboration(gen_random_uuid(),src,'TSTCOL-A',src,'TSTCOL-A','Self fixture','Consult public technical sources only','Expected technical report','normal',ref); RAISE EXCEPTION 'self request accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') AND has_function_privilege(rolname,'nucleo_u06f_private.register_co_collaboration(uuid,uuid,text,uuid,text,text,text,text,text,text)','EXECUTE')) THEN RAISE EXCEPTION 'writer exposed'; END IF;
END $proposal$;
SELECT * FROM nucleo_u06f_private.register_co_collaboration('ca666666-6666-4666-8666-777777777777','ca666666-6666-4666-8666-333333333333','TSTCOL-A','ca666666-6666-4666-8666-555555555555','OTHCOL-C','Reject fixture','Consult public technical sources only','Expected technical report','normal','https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1037#issuecomment-7314925205');
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.nucleo_collaboration_requests) THEN RAISE EXCEPTION 'unauthorized read'; END IF;
 BEGIN INSERT INTO public.nucleo_coordination_orders(id,collaboration_id,module_id,workstream_id,title,instruction,expected_result,priority) VALUES('ca666666-6666-4666-8666-666666666666','ca666666-6666-4666-8666-666666666666','ca666666-6666-4666-8666-111111111111','ca666666-6666-4666-8666-444444444444','Collaboration fixture','Consult public technical sources only','Expected technical report','normal'); RAISE EXCEPTION 'unauthorized approval'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
DO $$ BEGIN
 BEGIN INSERT INTO public.nucleo_coordination_orders(id,collaboration_id,module_id,workstream_id,title,instruction,expected_result,priority) VALUES('ca666666-6666-4666-8666-666666666666','ca666666-6666-4666-8666-666666666666','ca666666-6666-4666-8666-111111111111','ca666666-6666-4666-8666-444444444444','Changed scope','Consult public technical sources only','Expected technical report','normal'); RAISE EXCEPTION 'mutated approval'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
INSERT INTO public.nucleo_coordination_orders(id,collaboration_id,module_id,workstream_id,title,instruction,expected_result,priority) VALUES('ca666666-6666-4666-8666-666666666666','ca666666-6666-4666-8666-666666666666','ca666666-6666-4666-8666-111111111111','ca666666-6666-4666-8666-444444444444','Collaboration fixture','Consult public technical sources only','Expected technical report','normal');
DO $$ BEGIN
 BEGIN UPDATE public.nucleo_collaboration_requests SET rejection_reason='Too late' WHERE id='ca666666-6666-4666-8666-666666666666'; RAISE EXCEPTION 'approved request rejected'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
UPDATE public.nucleo_collaboration_requests SET rejection_reason='Not necessary' WHERE id='ca666666-6666-4666-8666-777777777777';
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.nucleo_collaboration_requests WHERE id='ca666666-6666-4666-8666-777777777777' AND rejected_at IS NOT NULL AND rejected_by=auth.uid()) THEN RAISE EXCEPTION 'rejection provenance'; END IF;
 BEGIN INSERT INTO public.nucleo_coordination_orders(id,collaboration_id,module_id,workstream_id,title,instruction,expected_result,priority) VALUES('ca666666-6666-4666-8666-777777777777','ca666666-6666-4666-8666-777777777777','ca666666-6666-4666-8666-222222222222','ca666666-6666-4666-8666-555555555555','Reject fixture','Consult public technical sources only','Expected technical report','normal'); RAISE EXCEPTION 'rejected request approved'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',false);
DO $ret$
DECLARE a record;b record; req constant uuid:='ca666666-6666-4666-8666-888888888888';oid constant uuid:='ca666666-6666-4666-8666-666666666666';
BEGIN
 BEGIN PERFORM * FROM nucleo_u06f_private.register_co_return(req,oid,'TSTCOL','ca666666-6666-4666-8666-333333333333','entregue','Result','Evidence','Residual'); RAISE EXCEPTION 'wrong front returned'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 SELECT * INTO a FROM nucleo_u06f_private.register_co_return(req,oid,'TSTCOL','ca666666-6666-4666-8666-444444444444','entregue','Result','Evidence','Residual');
 SELECT * INTO b FROM nucleo_u06f_private.register_co_return(req,oid,'TSTCOL','ca666666-6666-4666-8666-444444444444','entregue','Result','Evidence','Residual');
 IF a.confirmation<>'confirmado_por_readback' OR b.confirmation<>'confirmado_existente' OR NOT EXISTS(SELECT 1 FROM public.nucleo_collaboration_requests c JOIN public.nucleo_coordination_orders o ON o.collaboration_id=c.id WHERE c.source_front_id='ca666666-6666-4666-8666-333333333333' AND o.id=oid AND o.status='entregue' AND o.result='Result' AND o.return_request=req AND o.terminal_actor IS NULL) THEN RAISE EXCEPTION 'correlated return failed'; END IF;
 IF EXISTS(SELECT 1 FROM co06_before prior LEFT JOIN public.nucleo_development_workstreams w ON w.id=prior.id WHERE to_jsonb(w) IS DISTINCT FROM prior.state) OR EXISTS(SELECT 1 FROM co06_events prior LEFT JOIN public.nucleo_development_events e ON e.id=prior.id WHERE to_jsonb(e) IS DISTINCT FROM prior.state) THEN RAISE EXCEPTION 'M3 changed'; END IF;
END $ret$;
ROLLBACK;
SELECT 'PASS CO06 request, exact front, manager authorization, rejection, CO05 return, M3 preserved' AS result;
