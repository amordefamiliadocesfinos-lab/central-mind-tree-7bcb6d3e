#!/usr/bin/env bash
# Disposable only. Two independent authenticated sessions contend for one claim.
set -euo pipefail
[[ "${PGDATABASE:-}" == fin_e3_disposable ]] || exit 1
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
psqlx(){ psql -X -v ON_ERROR_STOP=1 "$@"; }
actor=$(psqlx -Atc "SELECT auth_user_id FROM public.app_users WHERE role='Administrador' AND access_model='legacy' AND is_active AND auth_user_id IN(SELECT id FROM auth.users WHERE NOT is_anonymous)")
[[ "$actor" =~ ^[0-9a-f-]{36}$ ]]
s1=$(psqlx -Atc "SELECT gen_random_uuid()")
s2=$(psqlx -Atc "SELECT gen_random_uuid()")
q1=$(psqlx -Atc "SELECT gen_random_uuid()")
q2=$(psqlx -Atc "SELECT gen_random_uuid()")
psqlx -q -c "INSERT INTO auth.sessions VALUES('$s1','$actor',now()+interval '2 hours'),('$s2','$actor',now()+interval '2 hours')"
payload="jsonb_build_object('source_id','00000000-0000-0000-0000-000000000011','target_id','00000000-0000-0000-0000-000000000012','movement_date','2027-12-09','value','18.21','note','concurrent fixture')"
before=$(psqlx -Atc "SELECT count(*) FROM public.financial_movements")
authsql(){ printf "SELECT set_config('fin_fixture.jwt_role','authenticated',true); SELECT set_config('fin_fixture.actor','%s',true); SELECT set_config('fin_fixture.session','%s',true); SET LOCAL ROLE authenticated;\n" "$actor" "$1"; }
mkfifo "$tmp/gate"
(
 { printf 'BEGIN;\n'; authsql "$s1"; printf "SELECT public.fin_e3_request_operation_v1('%s','transfer',%s);\n" "$q1" "$payload"; printf '\\! touch %s\n' "$tmp/ready"; cat "$tmp/gate"; } | psqlx -q
) >"$tmp/first.log" 2>&1 &
pid=$!
exec 9>"$tmp/gate"
for i in {1..100}; do [[ -f "$tmp/ready" ]] && break; sleep .1; done
[[ -f "$tmp/ready" ]] || { printf 'ROLLBACK;\n' >&9; exec 9>&-; wait "$pid" || true; cat "$tmp/first.log"; exit 1; }
# The second transaction waits on the durable unique claim, not on a local UI lock.
(
 { printf "BEGIN; SET LOCAL lock_timeout='10s';\n"; authsql "$s2"; printf "SELECT public.fin_e3_request_operation_v1('%s','transfer',%s); COMMIT;\n" "$q2" "$payload"; } | psqlx -q
) >"$tmp/second.log" 2>&1 &
pid2=$!
sleep .3
printf 'COMMIT;\n' >&9
exec 9>&-
wait "$pid"
rc=0
wait "$pid2" || rc=$?
cat "$tmp/second.log"
[[ $rc != 0 ]] && grep -Fq 'operation scope already claimed; review required' "$tmp/second.log"
[[ $(psqlx -Atc "SELECT count(*) FROM fin_e3_operations_private.requests WHERE id IN('$q1','$q2')") == 1 ]]
[[ $(psqlx -Atc "SELECT count(*) FROM fin_e3_operations_private.operation_claims WHERE request_id IN('$q1','$q2')") == 1 ]]
[[ $(psqlx -Atc "SELECT count(*) FROM public.financial_movements") == "$before" ]]
echo 'PASS competing sessions: exactly one request and claim, no financial movement'
