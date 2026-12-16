#!/usr/bin/env bash
set -euo pipefail
db=(psql -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -U postgres -d fin_mc_representative)
[[ "$("${db[@]}" -Atc 'select current_database()')" == fin_mc_representative ]] || exit 1
work=$(mktemp -d)
holder=''
trap 'if [[ -n "$holder" ]]; then kill "$holder" 2>/dev/null || true; fi; rm -rf "$work"' EXIT
# Use only committed synthetic fixtures in this disposable database.
setup=$(cat <<'SQL'
SELECT set_config('fixture.concurrent_dest',(SELECT to_id::text FROM fin_mc_private.own_transfer_groups WHERE debit_external='transfer-out'),true);
SELECT set_config('fixture.concurrent_card',(SELECT card_id::text FROM fin_mc_private.card_payment_groups WHERE external_id='pay-1'),true);
SELECT set_config('fixture.concurrent_alloc',(SELECT allocation::text FROM fin_mc_private.card_payment_groups WHERE external_id='pay-1'),true);
SELECT set_config('fixture.concurrent_group',(SELECT id::text FROM fin_mc_private.own_transfer_groups WHERE debit_external='transfer-out'),true);
SET LOCAL ROLE authenticated;
SELECT set_config('fixture.uid','20000000-0000-4000-8000-000000000003',true);
SELECT set_config('fixture.jwt','{"role":"authenticated"}',true);
SQL
)
call=$(cat <<'SQL'
public.fin_mc_own_transfer_v1('10000000-0000-4000-8000-000000000005','30000000-0000-4000-8000-000000000006',current_setting('fixture.concurrent_dest')::uuid,'concurrency-out.csv','csv',repeat('e',64),'concurrency-in.csv','csv',repeat('f',64),jsonb_build_object('external_id','concurrency-out-v1','type','pagar','description','PIX enviado concorrencia','value','1.37','movement_date',current_date-1,'due_date',current_date-1),jsonb_build_object('external_id','concurrency-in-v1','type','receber','description','PIX recebido concorrencia','value','1.37','movement_date',current_date-1,'due_date',current_date-1))
SQL
)
before=$("${db[@]}" -Atc "SELECT current_balance FROM public.financial_accounts WHERE id='30000000-0000-4000-8000-000000000006'")
dest_before=$("${db[@]}" -Atc "SELECT a.current_balance FROM public.financial_accounts a JOIN fin_mc_private.own_transfer_groups g ON g.to_id=a.id WHERE g.debit_external='transfer-out'")
{
 printf '%s\n' 'BEGIN;' "$setup"
 cat <<SQL
DO \$\$
DECLARE r jsonb;
BEGIN
 r:=$call;
 IF r->>'replayed' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'holder failed'; END IF;
END \$\$;
SQL
 printf '%s\n' 'SELECT pg_sleep(12);' 'COMMIT;'
} > "$work/holder.sql"
PGAPPNAME=fin_mc_concurrency_holder "${db[@]}" -f "$work/holder.sql" > "$work/holder.log" 2>&1 &
holder=$!
ready=0
for i in $(seq 1 100); do
 if [[ "$("${db[@]}" -Atc "SELECT count(*) FROM pg_stat_activity WHERE application_name='fin_mc_concurrency_holder' AND wait_event='PgSleep'")" == 1 ]]; then ready=1; break; fi
 if ! kill -0 "$holder" 2>/dev/null; then cat "$work/holder.log"; exit 1; fi
 sleep 0.1
done
if [[ "$ready" != 1 ]]; then cat "$work/holder.log"; exit 1; fi
{
 printf '%s\n' 'BEGIN;' "$setup"
 cat <<SQL
DO \$\$
BEGIN
 BEGIN PERFORM $call; RAISE EXCEPTION 'concurrent transfer accepted'; EXCEPTION WHEN lock_not_available THEN NULL; END;
 BEGIN PERFORM public.fin_mc_settle_card_invoice_v1('10000000-0000-4000-8000-000000000005','30000000-0000-4000-8000-000000000006',current_setting('fixture.concurrent_card')::uuid,'bank.csv','csv',repeat('b',64),'pay-1','Pagamento de fatura',7,current_date-1,current_setting('fixture.concurrent_alloc')::jsonb); RAISE EXCEPTION 'concurrent settlement accepted'; EXCEPTION WHEN lock_not_available THEN NULL; END;
 BEGIN PERFORM public.fin_mc_reverse_composite_v1('10000000-0000-4000-8000-000000000005','transfer',current_setting('fixture.concurrent_group')::uuid,'concurrent reversal'); RAISE EXCEPTION 'concurrent reversal accepted'; EXCEPTION WHEN lock_not_available THEN NULL; END;
END \$\$;
ROLLBACK;
SQL
} | "${db[@]}"
wait "$holder" || { cat "$work/holder.log"; exit 1; }
holder=''
cat "$work/holder.log"
{
 printf '%s\n' 'BEGIN;' "$setup"
 cat <<SQL
DO \$\$
DECLARE r jsonb;
BEGIN
 r:=$call;
 IF r->>'replayed' IS DISTINCT FROM 'true' OR (r->>'from_balance')::numeric<>$before-1.37 OR (r->>'to_balance')::numeric<>$dest_before+1.37 THEN RAISE EXCEPTION 'concurrent retry not idempotent: %',r; END IF;
 r:=public.fin_mc_personal_economic_totals_v1('10000000-0000-4000-8000-000000000005',current_date-2,current_date+2);
 IF (r->>'income')::numeric<>7.25 OR (r->>'expense')::numeric<>12 OR (r->>'count')::int<>4 THEN RAISE EXCEPTION 'concurrent economic neutrality failed'; END IF;
END \$\$;
RESET ROLE;
DO \$\$
DECLARE g fin_mc_private.own_transfer_groups%ROWTYPE;
BEGIN
 SELECT * INTO STRICT g FROM fin_mc_private.own_transfer_groups WHERE debit_external='concurrency-out-v1';
 IF (SELECT count(*) FROM public.financial_entries WHERE id IN(g.debit_entry,g.credit_entry) AND lifecycle_status='active' AND value_paid=1.37)<>2 OR (SELECT count(*) FROM public.financial_movements WHERE entry_id IN(g.debit_entry,g.credit_entry))<>2 OR (SELECT count(*) FROM fin_mc_private.import_fact_receipts WHERE entry_id IN(g.debit_entry,g.credit_entry))<>2 THEN RAISE EXCEPTION 'concurrency duplicate or partial facts'; END IF;
 PERFORM set_config('fixture.new_group',g.id::text,true);
END \$\$;
SET LOCAL ROLE authenticated;
DO \$\$
DECLARE r jsonb;
BEGIN
 r:=public.fin_mc_reverse_composite_v1('10000000-0000-4000-8000-000000000005','transfer',current_setting('fixture.new_group')::uuid,'concurrency fixture correction');
 IF r->>'reversed' IS DISTINCT FROM 'true' OR (r->>'from_balance')::numeric<>$before OR (r->>'to_balance')::numeric<>$dest_before THEN RAISE EXCEPTION 'concurrent reversal failed: %',r; END IF;
END \$\$;
COMMIT;
SQL
} | "${db[@]}"
echo 'PASS independent-session composite concurrency, idempotency and reversal'
