-- CO07.4 single-order pilot. No persistent schema changes. Only three placeholders are replaced after authenticated issuance.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='15s';
DO $pilot$
DECLARE
 oid constant uuid:='__ORDER_UUID__';
 rid constant uuid:='c0070400-89d4-4b0f-91b4-2c5fe9747d06';
 root_id constant uuid:='636768e6-e782-4c7d-8132-e7381621be12';
 front_id constant uuid:='703b54e4-89ea-473c-b9c8-51606b0c503a';
 window_start constant timestamptz:='__WINDOW_START_UTC__';
 window_end constant timestamptz:='__WINDOW_END_UTC__';
 w public.nucleo_coordination_orders%ROWTYPE;
 stats jsonb; ret record; snapshot_time timestamptz; out_text text; ev_text text;
BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' OR auth.uid() IS NOT NULL
 OR window_end<=window_start OR window_end-window_start>interval '30 minutes'
 OR clock_timestamp()<window_start OR clock_timestamp()>=window_end THEN
  RAISE EXCEPTION 'CO07.4 channel or window invalid' USING ERRCODE='42501'; END IF;
 -- A competing writer or execution fails before the actual investigation.
 SELECT * INTO w FROM public.nucleo_coordination_orders WHERE id=oid FOR UPDATE NOWAIT;
 IF NOT FOUND OR w.module_id IS DISTINCT FROM root_id OR w.workstream_id IS DISTINCT FROM front_id OR w.collaboration_id IS NOT NULL
 OR w.title IS DISTINCT FROM 'CO07.4 — Auditoria de integridade da Coordenação'
 OR w.instruction IS DISTINCT FROM 'Consultar exclusivamente os metadados da Coordenação do Núcleo: contagens por estado, vínculos das colaborações e unicidade dos retornos. Executar uma única vez por tarefa agendada, sob bloqueio transacional da própria ordem, e registrar o parecer pelo escritor oficial CO05. Não consultar dados pessoais ou de domínio, nem alterar código, permissões, M3 ou outras ordens.'
 OR w.expected_result IS DISTINCT FROM 'Parecer verificável com contagens, inconsistências de vínculo ou duplicidade, evidência da consulta e limitações, persistido uma única vez na ordem autorizada.'
 OR w.priority<>'normal' OR w.issued_at<window_start-interval '2 hours' OR w.issued_at>window_end
 OR w.status<>'disponibilizada' OR w.return_request IS NOT NULL
 OR EXISTS(SELECT 1 FROM public.nucleo_coordination_orders WHERE return_request=rid) THEN
  RAISE EXCEPTION 'CO07.4 order identity, scope, freshness or terminal state invalid' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.nucleo_development_workstreams WHERE id=root_id AND code='NUC' AND kind='modulo' AND parent_id IS NULL FOR SHARE NOWAIT;
 IF NOT FOUND THEN RAISE EXCEPTION 'CO07.4 root invalid' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.nucleo_development_workstreams WHERE id=front_id AND code='NUC-M5' AND kind='frente' AND parent_id=root_id AND status<>'concluido' FOR SHARE NOWAIT;
 IF NOT FOUND THEN RAISE EXCEPTION 'CO07.4 front invalid' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.app_admin_capabilities WHERE auth_user_id=w.issued_by AND capability='nucleo_manage' AND active AND revoked_at IS NULL FOR SHARE NOWAIT;
 IF NOT FOUND THEN RAISE EXCEPTION 'CO07.4 issuer authority invalid' USING ERRCODE='42501'; END IF;
 -- One statement, one snapshot. No order bodies or domain data beyond the pilot itself.
 SELECT jsonb_build_object(
  'outras_ordens_abertas',(SELECT count(*) FROM public.nucleo_coordination_orders WHERE id<>oid AND status='disponibilizada'),
  'outras_ordens_entregues',(SELECT count(*) FROM public.nucleo_coordination_orders WHERE id<>oid AND status='entregue'),
  'outras_ordens_bloqueadas',(SELECT count(*) FROM public.nucleo_coordination_orders WHERE id<>oid AND status='bloqueada'),
  'outras_ordens_canceladas',(SELECT count(*) FROM public.nucleo_coordination_orders WHERE id<>oid AND status='cancelada'),
  'colaboracoes',(SELECT count(*) FROM public.nucleo_collaboration_requests),
  'colaboracoes_com_ordem',(SELECT count(*) FROM public.nucleo_coordination_orders WHERE collaboration_id IS NOT NULL),
  'vinculos_divergentes',(SELECT count(*) FROM public.nucleo_coordination_orders o LEFT JOIN public.nucleo_collaboration_requests c ON c.id=o.collaboration_id WHERE o.collaboration_id IS NOT NULL AND (c.id IS NULL OR o.id<>c.id OR o.workstream_id<>c.target_front_id OR c.rejected_at IS NOT NULL)),
  'requests_duplicados',(SELECT count(*) FROM (SELECT return_request FROM public.nucleo_coordination_orders WHERE return_request IS NOT NULL GROUP BY return_request HAVING count(*)>1) d),
  'co05_preservada',(SELECT count(*)=1 FROM public.nucleo_coordination_orders WHERE id='f2fdd536-fb8c-4a76-bc40-43a562b4470e' AND status='entregue' AND collaboration_id IS NULL),
  'co06_preservada',(SELECT count(*)=1 FROM public.nucleo_coordination_orders WHERE id='d010c006-1201-4e51-8a64-0f2400000001' AND status='entregue' AND collaboration_id=id AND return_request='a010f024-1201-4e51-8a64-0f2400000002')
 ),clock_timestamp() INTO stats,snapshot_time;
 out_text:='CO07.4 — Auditoria consultiva da Coordenação, excluindo a própria ordem piloto das contagens de ordens: '||stats::text||'. Resultado restrito ao instante da consulta; nenhuma homologação automática.';
 ev_text:='Consulta transacional ao Core, instante UTC '||snapshot_time::text||'; ordem '||oid::text||'; request fixo '||rid::text||'; bloqueio NOWAIT da ordem e SHARE da raiz/frente/capacidade antes da consulta; fonte de autoridade https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1037#issuecomment-7319084164 ; origem administrativa Lovable. O acionamento agendado deve ser comprovado pelo relatório externo da tarefa, não inferido do registro SQL.';
 IF clock_timestamp()>=window_end THEN RAISE EXCEPTION 'CO07.4 window expired' USING ERRCODE='42501'; END IF;
 SELECT * INTO ret FROM nucleo_u06f_private.register_co_return(rid,oid,'NUC',front_id,'entregue',out_text,ev_text,'Diagnóstico pontual de metadados; não certifica a integridade global, identidade individual, disparo de chats, automação recorrente ou eficácia das frentes. Se houver divergências nos indicadores, gestor deve reconciliar antes de qualquer correção.');
 IF ret.confirmation IS DISTINCT FROM 'confirmado_por_readback' OR ret.order_id IS DISTINCT FROM oid OR ret.return_status IS DISTINCT FROM 'entregue' THEN RAISE EXCEPTION 'CO07.4 return not confirmed'; END IF;
END $pilot$;
COMMIT;
SELECT id,status,return_request,terminal_at,terminal_origin,terminal_actor IS NULL AS no_human_uid,result,evidence,residual
FROM public.nucleo_coordination_orders WHERE id='__ORDER_UUID__'::uuid AND return_request='c0070400-89d4-4b0f-91b4-2c5fe9747d06'::uuid;
