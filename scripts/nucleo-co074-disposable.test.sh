#!/usr/bin/env bash
set -euo pipefail
# Disposable PostgreSQL ONLY. This deliberately exercises two concurrent sessions.
p=(psql -X -v ON_ERROR_STOP=1)
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
oid=ca777777-7777-4777-8777-111111111111
oid2=ca777777-7777-4777-8777-222222222222
oid3=ca777777-7777-4777-8777-333333333333
root=636768e6-e782-4c7d-8132-e7381621be12
front=703b54e4-89ea-473c-b9c8-51606b0c503a
issuer=33333333-3333-4333-8333-333333333333
"${p[@]}" <<'SQL'
INSERT INTO public.nucleo_development_workstreams(id,code,kind,title)
VALUES('636768e6-e782-4c7d-8132-e7381621be12','NUC','modulo','Synthetic root');
INSERT INTO public.nucleo_development_workstreams(id,code,kind,title,parent_id,status)
VALUES('703b54e4-89ea-473c-b9c8-51606b0c503a','NUC-M5','frente','Synthetic front','636768e6-e782-4c7d-8132-e7381621be12','em_validacao');
INSERT INTO public.app_admin_capabilities(auth_user_id,capability) VALUES('33333333-3333-4333-8333-333333333333','nucleo_manage') ON CONFLICT DO NOTHING;
CREATE TABLE public.co074_fixture_m3 AS SELECT id,to_jsonb(w) AS state FROM public.nucleo_development_workstreams w;
CREATE TABLE public.co074_fixture_events AS SELECT id,to_jsonb(e) AS state FROM public.nucleo_development_events e;
SQL
issue(){
 "${p[@]}" <<SQL
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','$issuer',false);
INSERT INTO public.nucleo_coordination_orders(id,module_id,workstream_id,title,instruction,expected_result,priority)
VALUES('$1','$root','$front','$2','Consultar exclusivamente os metadados da Coordenação do Núcleo: contagens por estado, vínculos das colaborações e unicidade dos retornos. Executar uma única vez por tarefa agendada, sob bloqueio transacional da própria ordem, e registrar o parecer pelo escritor oficial CO05. Não consultar dados pessoais ou de domínio, nem alterar código, permissões, M3 ou outras ordens.','Parecer verificável com contagens, inconsistências de vínculo ou duplicidade, evidência da consulta e limitações, persistido uma única vez na ordem autorizada.','normal');
SQL
}
render(){
 sed -e "s/__ORDER_UUID__/$1/g" -e "s/__WINDOW_START_UTC__/$2/g" -e "s/__WINDOW_END_UTC__/$3/g" scripts/nucleo-co074-single-order-pilot.sql > "$dir/pilot.sql"
}
deny(){
 if "${p[@]}" -f "$dir/pilot.sql" >"$dir/deny.log" 2>&1; then
   echo "Unexpectedly accepted: $1"; exit 1
 fi
 grep -F "$1" "$dir/deny.log"
}
start=$(date -u -d '1 minute ago' +%Y-%m-%dT%H:%M:%SZ)
end=$(date -u -d '15 minutes' +%Y-%m-%dT%H:%M:%SZ)
issue "$oid" 'CO07.4 — Auditoria de integridade da Coordenação'
render "$oid" "$start" "$end"
# Hold the order lock in an independent session; wait until the holder is actually sleeping.
PGAPPNAME=co074-lock-holder "${p[@]}" -c "BEGIN; SELECT id FROM public.nucleo_coordination_orders WHERE id='$oid' FOR UPDATE; SELECT pg_sleep(8); COMMIT;" >"$dir/holder.log" 2>&1 &
holder=$!
ready=0
for i in $(seq 1 30); do
 if [[ "$("${p[@]}" -Atc "SELECT count(*) FROM pg_stat_activity WHERE application_name='co074-lock-holder' AND wait_event='PgSleep'")" == 1 ]]; then ready=1; break; fi
 sleep 0.1
done
[[ "$ready" == 1 ]]
deny 'could not obtain lock on row'
[[ "$("${p[@]}" -Atc "SELECT status FROM public.nucleo_coordination_orders WHERE id='$oid'")" == disponibilizada ]]
wait "$holder"
# Expired window, before successful execution.
render "$oid" "$(date -u -d '20 minutes ago' +%Y-%m-%dT%H:%M:%SZ)" "$(date -u -d '10 minutes ago' +%Y-%m-%dT%H:%M:%SZ)"
deny 'channel or window invalid'
# Revoke the issuer; nothing should be written.
"${p[@]}" -c "UPDATE public.app_admin_capabilities SET active=false,revoked_at=now() WHERE auth_user_id='$issuer' AND capability='nucleo_manage';"
render "$oid" "$start" "$end"
deny 'issuer authority invalid'
"${p[@]}" -c "UPDATE public.app_admin_capabilities SET active=true,revoked_at=NULL WHERE auth_user_id='$issuer' AND capability='nucleo_manage';"
# Wrong title and cancelled order are tested before the return request is used.
# Cancel the first valid order; use a fresh valid order for success.
"${p[@]}" <<SQL
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','$issuer',false);
UPDATE public.nucleo_coordination_orders SET status='cancelada',cancel_reason='Fixture' WHERE id='$oid';
SQL
deny 'order identity, scope, freshness or terminal state invalid'
issue "$oid2" 'Divergent fixture title'
render "$oid2" "$start" "$end"
deny 'order identity, scope, freshness or terminal state invalid'
"${p[@]}" <<SQL
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','$issuer',false);
UPDATE public.nucleo_coordination_orders SET status='cancelada',cancel_reason='Fixture' WHERE id='$oid2';
SQL
issue "$oid3" 'CO07.4 — Auditoria de integridade da Coordenação'
render "$oid3" "$start" "$end"
# The successful transaction returns exactly once.
"${p[@]}" -f "$dir/pilot.sql"
deny 'order identity, scope, freshness or terminal state invalid'
"${p[@]}" <<'SQL'
DO $$ BEGIN
 IF (SELECT count(*) FROM public.nucleo_coordination_orders WHERE return_request='c0070400-89d4-4b0f-91b4-2c5fe9747d06' AND status='entregue' AND terminal_origin='administrativo_lovable' AND terminal_actor IS NULL)<>1
 OR (SELECT count(*) FROM public.nucleo_coordination_orders WHERE status='cancelada' AND return_request IS NULL)<>2
 OR EXISTS(SELECT 1 FROM public.co074_fixture_m3 p FULL JOIN public.nucleo_development_workstreams w ON w.id=p.id WHERE p.state IS DISTINCT FROM to_jsonb(w))
 OR EXISTS(SELECT 1 FROM public.co074_fixture_events p FULL JOIN public.nucleo_development_events e ON e.id=p.id WHERE p.state IS DISTINCT FROM to_jsonb(e))
 THEN RAISE EXCEPTION 'CO07.4 fixture preservation failed'; END IF;
END $$;
SQL
echo 'PASS CO07.4: concurrent lock, expired window, revoked authority, terminal replay denial, divergent and cancelled order, unique return, M3 preservation.'
