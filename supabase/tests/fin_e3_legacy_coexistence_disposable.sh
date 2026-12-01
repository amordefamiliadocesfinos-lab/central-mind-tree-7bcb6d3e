#!/usr/bin/env bash
# Two real database connections in the disposable E3 fixture only.
set -euo pipefail
[[ "${PGDATABASE:-}" == fin_e3_disposable ]] || exit 1
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
psqlx(){ psql -X -v ON_ERROR_STOP=1 "$@"; }
aid=00000000-0000-0000-0000-000000000012
actor=$(psqlx -Atc "SELECT auth_user_id FROM public.app_users WHERE role='Administrador' AND access_model='legacy' AND is_active AND auth_user_id IN (SELECT id FROM auth.users WHERE NOT is_anonymous)")
[[ "$actor" =~ ^[0-9a-f-]{36}$ ]]
# Hold an actual legacy INSERT open until the second session finishes.
mkfifo "$tmp/gate"
(
 { printf "BEGIN; INSERT INTO public.financial_entries(type,description,value,due_date,account_id) VALUES('receber','Legacy pending',87.23,'2027-03-01','%s');\n" "$aid"; printf '\\! touch %s\n' "$tmp/ready"; cat "$tmp/gate"; } | psqlx -q
) >"$tmp/legacy.log" 2>&1 &
pid=$!
exec 9>"$tmp/gate"
for i in {1..100}; do [[ -f "$tmp/ready" ]] && break; sleep .1; done
[[ -f "$tmp/ready" ]] || { printf 'ROLLBACK;\n' >&9; exec 9>&-; wait "$pid" || true; exit 1; }
run_import(){
 psqlx -q -c "BEGIN; SELECT set_config('fin_fixture.actor','$actor',true); SELECT public.fin_e3_statement_authorized_batch_candidate('$aid','fixture.csv','csv',jsonb_build_array(jsonb_build_object('mode','new','type','receber','value',87.23,'movement_date','2027-03-01','description','Different text','hash',public.fin_e3_statement_hash_candidate('$aid','2027-03-01',87.23,'receber','Different text',NULL)))); COMMIT;"
}
rc=0
run_import >"$tmp/import.log" 2>&1 || rc=$?
printf 'COMMIT;\n' >&9
exec 9>&-
wait "$pid"
cat "$tmp/import.log"
[[ $rc != 0 ]] && grep -Fq 'could not obtain lock on relation' "$tmp/import.log"
rc=0
run_import >"$tmp/retry.log" 2>&1 || rc=$?
cat "$tmp/retry.log"
[[ $rc != 0 ]] && grep -Fq 'statement possible existing fact requires review' "$tmp/retry.log"
[[ $(psqlx -Atc "SELECT count(*) FROM public.financial_entries WHERE account_id='$aid' AND due_date='2027-03-01' AND value=87.23") == 1 ]]
echo 'PASS legacy transaction conflict and committed fact review; later legacy writes remain outside this protection'
