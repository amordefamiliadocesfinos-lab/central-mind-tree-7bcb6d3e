#!/usr/bin/env bash
set -euo pipefail
# Run only against a freshly-created, isolated test PostgreSQL. Never against a shared database.
[[ "${PGDATABASE:-}" == "ope_e067_disposable" ]] || { echo "Disposable database name required"; exit 2; }
case "${PGHOST:-}" in 127.0.0.1|/tmp/*) ;; *) echo "Local disposable DB only"; exit 2;; esac
cd "$(dirname "$0")/../.."
q() { psql -XqAt -v ON_ERROR_STOP=1 "$@"; }
case "$(q -c "select count(*) from information_schema.tables where table_schema='public'")" in
 0) ;; *) echo "Fresh database required"; exit 2;;
esac
q -f tests/operations/orderForecastDisposableFixture.sql
q -f supabase/migrations/20261009001000_economic_prediction_snapshots.sql
q -f docs/architecture/deployment/OPE_CAN01_E06_7_ORDER_FORECAST_CANDIDATE.sql
[[ "$(q -c "SELECT public.ope_order_forecast_pilot_allows('00000000-0000-4000-a000-000000000001')")" == f ]] || { echo "Pilot must be closed by default"; exit 1; }
# Fixture-only override. A deployment may enable a single authorized new order.
q -c "CREATE OR REPLACE FUNCTION public.ope_order_forecast_pilot_allows(p_order_id uuid) RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS 'SELECT p_order_id IN (''00000000-0000-4000-a000-000000000001''::uuid,''00000000-0000-4000-a000-000000000002''::uuid,''00000000-0000-4000-a000-000000000003''::uuid,''00000000-0000-4000-a000-000000000004''::uuid)'";

a=00000000-0000-4000-a000-000000000001
b=00000000-0000-4000-a000-000000000002
c=00000000-0000-4000-a000-000000000003
d=00000000-0000-4000-a000-000000000004
actor="SET ROLE authenticated; SET request.jwt.claim.sub='00000000-0000-4000-f000-000000000001'; SET test.app_role='VENDA';"
legacy="$(q -c "INSERT INTO public.economic_prediction_snapshots (engine_key,engine_version,marketplace,effective_at,confidence,input_snapshot,result_snapshot) VALUES ('shopee-economic-v2','2','shopee','2026-12-21','low','{}','{}') RETURNING id")"
rev() { q -c "$actor SELECT revision FROM public.get_ope_order_forecast_revision('$1');"; }
fixture='{"schemaVersion":"2.3.0","components":[],"blocks":{"B1":{},"B2":{},"B3":{},"B4":{},"B5":{},"B6":{},"B7":{},"B8":{},"B9":{}}}'
if [[ -n "${FORECAST_FIXTURE_JSON:-}" ]]; then
  fixture="$(cat "$FORECAST_FIXTURE_JSON")"
  [[ "$fixture" != *"'"* ]] || { echo "Unexpected test fixture format"; exit 2; }
fi
call() { printf "SELECT public.freeze_ope_order_forecast('%s','%s','%s','%s','[]');" "$1" "$2" "$fixture" "$3"; }
same() { [[ "$1" == "$2" ]] || { echo "FAIL: $3 ($1 != $2)"; exit 1; }; }
different() { [[ "$1" != "$2" ]] || { echo "FAIL: $3"; exit 1; }; }
denied() {
 local out
 if out="$(q -c "$1" 2>&1)"; then echo "FAIL: expected $2"; exit 1; fi
 [[ "$out" == *"$2"* ]] || { echo "$out"; exit 1; }
}
r="$(rev "$a")"; [[ "$r" =~ ^[a-f0-9]{64}$ ]]
same "$(q -c "$actor SELECT jsonb_array_length(order_basis->'lines') FROM public.get_ope_order_forecast_revision('$a')")" 2 "kit has two physical lines"
q -c "UPDATE public.orders SET total_value=108.000 WHERE id='$a';" >/dev/null
same "$(rev "$a")" "$r" "numeric formatting must not create revision"
sql="$(call "$a" "$r" '{"q":8}')"

# Hold the first insert open while a second connection attempts the same key.
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
PGAPPNAME=ope_forecast_session_a q -c "BEGIN; $actor $sql SELECT pg_sleep(3); COMMIT;" >"$tmp/a" & p1=$!
for _ in {1..45}; do
  if [[ "$(q -c "select count(*) from pg_stat_activity where application_name='ope_forecast_session_a' and wait_event='PgSleep'")" == 1 ]]; then break; fi
  sleep .05
done
same "$(q -c "select count(*) from pg_stat_activity where application_name='ope_forecast_session_a' and wait_event='PgSleep'")" 1 "first insert still uncommitted"
PGAPPNAME=ope_forecast_session_b q -c "$actor $sql" >"$tmp/b" & p2=$!
overlapped=0
for _ in {1..45}; do
  if [[ "$(q -c "select count(*) from pg_stat_activity where application_name='ope_forecast_session_b' and wait_event_type='Lock'")" == 1 ]]; then overlapped=1; break; fi
  sleep .05
done
wait "$p1"; wait "$p2"
same "$overlapped" 1 "second transaction waited on unique key"
first="$(grep -E '^[[:xdigit:]-]{36}$' "$tmp/a")"
same "$(cat "$tmp/b")" "$first" "two transactions return same record"
same "$(q -c "$actor $sql")" "$first" "serial retry stable"
same "$(q -c "SELECT count(*) FROM public.economic_prediction_snapshots WHERE engine_key='ope-order-forecast'")" 1 "one row only"
denied "$actor $(call "$a" "$r" '{"q":99}')" OPE_FORECAST_REVISION_ALREADY_FROZEN
same "$(q -c "SELECT evidence_snapshot->>'q' FROM public.economic_prediction_snapshots WHERE id='$first'")" 8 "conflict did not overwrite"
denied "UPDATE public.economic_prediction_snapshots SET confidence='high' WHERE id='$first'" 'snapshots are immutable'
denied "DELETE FROM public.economic_prediction_snapshots WHERE id='$first'" 'snapshots are immutable'
denied "SET ROLE anon; $sql" 'permission denied'
denied "SET ROLE authenticated; $sql" OPE_FORECAST_AUTH_REQUIRED
denied "$actor SET test.app_role='OPERARIO'; $sql" OPE_FORECAST_ORDER_UNAVAILABLE
same "$(q -c "$actor SET test.app_role='OPERARIO'; SELECT count(*) FROM public.economic_prediction_snapshots WHERE id='$first'")" 0 "order-bound snapshot requires source-order read access"
same "$(q -c "$actor SET test.app_role='OPERARIO'; SELECT count(*) FROM public.economic_prediction_snapshots WHERE id='$legacy'")" 1 "legacy snapshot visibility unchanged"
for cancelled in "$c" "$d"; do
  same "$(rev "$cancelled")" "" "cancelled order has no eligible revision"
  denied "$actor $(call "$cancelled" "$r" '{"q":8}')" OPE_FORECAST_ORDER_UNAVAILABLE
done

q -c "UPDATE public.order_items SET quantity=81,commercial_quantity=9 WHERE order_id='$a'" >/dev/null
r2="$(rev "$a")"; different "$r" "$r2" "edited physical and commercial data create revision"
denied "$actor $sql" OPE_FORECAST_STALE_REVISION
second="$(q -c "$actor $(call "$a" "$r2" '{"q":9}')")"
different "$second" "$first" "new revision produces new record"
other="$(q -c "$actor $(call "$b" "$(rev "$b")" '{"q":8}')")"
different "$other" "$first" "similar order cannot reuse forecast"
same "$(q -c "SELECT count(*) FROM public.economic_prediction_snapshots WHERE engine_key='ope-order-forecast'")" 3 "original, revision and other order"
same "$(q -c "SELECT evidence_snapshot->>'q' FROM public.economic_prediction_snapshots WHERE id='$first'")" 8 "old revision retained"
same "$(q -c "SELECT input_snapshot::text FROM public.economic_prediction_snapshots WHERE id='$legacy'")" '{}' "legacy untouched"
echo 'E06.7 PostgreSQL: concurrency, retries, immutable history, order ownership scope and cancellation checks passed.'
