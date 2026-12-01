\set ON_ERROR_STOP on
BEGIN;
INSERT INTO public.nucleo_development_workstreams(id,code,kind,title)
VALUES ('ca222222-2222-4222-8222-111111111111','TSTCO','modulo','CO module'),('ca222222-2222-4222-8222-222222222222','OTHERCO','modulo','Other module');
INSERT INTO public.nucleo_development_workstreams(id,code,kind,title,parent_id,status)
VALUES ('ca222222-2222-4222-8222-333333333333','TSTCO-1','frente','CO front','ca222222-2222-4222-8222-111111111111','em_validacao');
INSERT INTO public.app_admin_capabilities(auth_user_id,capability) VALUES ('33333333-3333-4333-8333-333333333333','nucleo_manage') ON CONFLICT DO NOTHING;
CREATE TEMP TABLE before_co AS SELECT to_jsonb(w) AS w FROM public.nucleo_development_workstreams w WHERE code='TSTCO-1';
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
DO $$ BEGIN
 BEGIN
 INSERT INTO public.nucleo_coordination_orders(module_id,workstream_id,title,instruction,expected_result) VALUES('ca222222-2222-4222-8222-111111111111','ca222222-2222-4222-8222-333333333333','Denied','Consult only fixture','Expected report fixture');
 RAISE EXCEPTION 'unauthorized issuance accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
INSERT INTO public.nucleo_coordination_orders(id,module_id,workstream_id,title,instruction,expected_result)
VALUES('ca222222-2222-4222-8222-444444444444','ca222222-2222-4222-8222-111111111111','ca222222-2222-4222-8222-333333333333','Test order','Consult only fixture','Expected report fixture');
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.nucleo_coordination_orders WHERE id='ca222222-2222-4222-8222-444444444444' AND issued_by=auth.uid() AND status='disponibilizada') THEN RAISE EXCEPTION 'issuer missing'; END IF;
 BEGIN
 INSERT INTO public.nucleo_coordination_orders(module_id,workstream_id,title,instruction,expected_result) VALUES('ca222222-2222-4222-8222-222222222222','ca222222-2222-4222-8222-333333333333','Wrong target','Consult only fixture','Expected report fixture');
 RAISE EXCEPTION 'wrong target accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
 INSERT INTO public.nucleo_coordination_orders(module_id,workstream_id,title,instruction,expected_result) VALUES('ca222222-2222-4222-8222-111111111111','ca222222-2222-4222-8222-333333333333','Duplicate','Consult only fixture','Expected report fixture');
 RAISE EXCEPTION 'duplicate open accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
 UPDATE public.nucleo_coordination_orders SET instruction='Forbidden edit' WHERE id='ca222222-2222-4222-8222-444444444444';
 RAISE EXCEPTION 'editable instruction'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
 UPDATE public.nucleo_coordination_orders SET status='entregue' WHERE id='ca222222-2222-4222-8222-444444444444';
 RAISE EXCEPTION 'forged return'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
DO $$ BEGIN IF EXISTS(SELECT 1 FROM public.nucleo_coordination_orders) THEN RAISE EXCEPTION 'RLS read leaked'; END IF; END $$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',false);
DO $return$
DECLARE a record;b record; oid constant uuid:='ca222222-2222-4222-8222-444444444444'; fid constant uuid:='ca222222-2222-4222-8222-333333333333'; req constant uuid:='ca222222-2222-4222-8222-555555555555';
BEGIN
 BEGIN
 PERFORM * FROM nucleo_u06f_private.register_co_return(req,oid,'OTHERCO',fid,'entregue','result','evidence','residual');
 RAISE EXCEPTION 'wrong module'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
 UPDATE public.nucleo_coordination_orders SET status='entregue',result='direct' WHERE id=oid;
 RAISE EXCEPTION 'direct return accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 SELECT * INTO a FROM nucleo_u06f_private.register_co_return(req,oid,'TSTCO',fid,'entregue','result','evidence','residual');
 SELECT * INTO b FROM nucleo_u06f_private.register_co_return(req,oid,'TSTCO',fid,'entregue','result','evidence','residual');
 IF a.confirmation<>'confirmado_por_readback' OR b.confirmation<>'confirmado_existente' OR NOT EXISTS(SELECT 1 FROM public.nucleo_coordination_orders WHERE id=oid AND status='entregue' AND terminal_origin='administrativo_lovable' AND terminal_actor IS NULL AND return_request=req) THEN RAISE EXCEPTION 'readback/replay failed'; END IF;
 BEGIN
 PERFORM * FROM nucleo_u06f_private.register_co_return(req,oid,'TSTCO',fid,'entregue','different','evidence','residual');
 RAISE EXCEPTION 'divergent replay'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') AND has_function_privilege(rolname,'nucleo_u06f_private.register_co_return(uuid,uuid,text,uuid,text,text,text,text)','EXECUTE')) THEN RAISE EXCEPTION 'return function exposed'; END IF;
 IF (SELECT w FROM before_co) IS DISTINCT FROM (SELECT to_jsonb(w) FROM public.nucleo_development_workstreams w WHERE id=fid) THEN RAISE EXCEPTION 'M3 mutated'; END IF;
END $return$;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
INSERT INTO public.nucleo_coordination_orders(id,module_id,workstream_id,title,instruction,expected_result)
VALUES('ca222222-2222-4222-8222-666666666666','ca222222-2222-4222-8222-111111111111','ca222222-2222-4222-8222-333333333333','Cancel fixture','Consult only fixture','Expected report fixture');
UPDATE public.nucleo_coordination_orders SET status='cancelada',cancel_reason='No longer needed' WHERE id='ca222222-2222-4222-8222-666666666666';
DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM public.nucleo_coordination_orders WHERE id='ca222222-2222-4222-8222-666666666666' AND status='cancelada' AND terminal_actor=auth.uid() AND terminal_origin='auth_app') THEN RAISE EXCEPTION 'cancel readback failed'; END IF; END $$;
INSERT INTO public.nucleo_coordination_orders(id,module_id,workstream_id,title,instruction,expected_result)
VALUES('ca222222-2222-4222-8222-777777777777','ca222222-2222-4222-8222-111111111111','ca222222-2222-4222-8222-333333333333','Revocation fixture','Consult only fixture','Expected report fixture');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub','',false);
UPDATE public.app_admin_capabilities SET active=false,revoked_at=now() WHERE auth_user_id='33333333-3333-4333-8333-333333333333' AND capability='nucleo_manage';
DO $$ BEGIN
 BEGIN
 PERFORM * FROM nucleo_u06f_private.register_co_return(gen_random_uuid(),'ca222222-2222-4222-8222-666666666666','TSTCO','ca222222-2222-4222-8222-333333333333','entregue','result','evidence','residual');
 RAISE EXCEPTION 'cancelled return accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
 PERFORM * FROM nucleo_u06f_private.register_co_return(gen_random_uuid(),'ca222222-2222-4222-8222-777777777777','TSTCO','ca222222-2222-4222-8222-333333333333','entregue','result','evidence','residual');
 RAISE EXCEPTION 'revoked issuer accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
ROLLBACK;
SELECT 'PASS CO issuance, RLS, target, terminal states, replay, revocation, M3 unchanged' AS result;
