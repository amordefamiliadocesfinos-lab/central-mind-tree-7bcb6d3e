import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const db=new PGlite();
const ctx='10000000-0000-4000-8000-000000000001', actor='20000000-0000-4000-8000-000000000001', shop='30000000-0000-4000-8000-000000000001', platform='40000000-0000-4000-8000-000000000001', bank='50000000-0000-4000-8000-000000000001', src='60000000-0000-4000-8000-000000000001', mid='70000000-0000-4000-8000-000000000001', a='80000000-0000-4000-8000-000000000001', b='80000000-0000-4000-8000-000000000002', oa='90000000-0000-4000-8000-000000000001', ob='90000000-0000-4000-8000-000000000002', hash='a'.repeat(64);
await db.exec(`
CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;
CREATE SCHEMA auth;CREATE SCHEMA fin_mc_private;CREATE SCHEMA fin_e3_card_private;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT '${actor}'::uuid$$;
CREATE FUNCTION public.current_app_user_role() RETURNS text LANGUAGE sql AS $$SELECT 'Administrador'::text$$;
CREATE FUNCTION public.fin_mc_can_access(uuid,boolean) RETURNS boolean LANGUAGE sql AS $$SELECT true$$;
CREATE FUNCTION fin_e3_card_private.statement_hash(uuid,date,numeric,text,text,text) RETURNS text LANGUAGE sql AS $$SELECT '${hash}'::text$$;
CREATE TABLE public.channel_accounts(id uuid primary key,name text,platform_id uuid,is_active boolean);
CREATE TABLE public.digital_platforms(id uuid primary key,name text,is_active boolean,group_type text);
CREATE TABLE public.financial_accounts(id uuid primary key,context_id uuid,type text,is_active boolean,balance_opening_date date,current_balance numeric);
CREATE TABLE public.orders(id uuid primary key,channel text,channel_account_id uuid,deleted_at timestamptz,order_number text,payment_status text,operational_status text,updated_at timestamptz);
CREATE TABLE public.financial_entries(id uuid primary key,context_id uuid,type text,lifecycle_status text,order_id uuid,purchase_order_id uuid,external_freight_purchase_order_id uuid,channel_account_id uuid,platform_id uuid,account_id uuid,import_source text,import_hash text,value numeric,value_paid numeric DEFAULT 0,value_supplier_credit numeric DEFAULT 0,value_historical_settlement numeric DEFAULT 0,is_conciliated boolean DEFAULT false,payment_date date,conciliated_at timestamptz,parent_entry_id uuid,description text,cancelled_at timestamptz,cancelled_reason text);
CREATE TABLE public.financial_movements(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),context_id uuid,entry_id uuid REFERENCES public.financial_entries(id),account_id uuid,value numeric,movement_date date,notes text,created_by text,import_source text,import_hash text,imported_at timestamptz,import_file_name text,import_file_type text,import_external_id text);
CREATE TABLE public.financial_order_links(financial_entry_id uuid,order_id uuid);
CREATE TABLE public.economic_financial_attributions(financial_entry_id uuid,order_id uuid);
CREATE TABLE public.economic_prediction_reconciliations(financial_entry_id uuid);
CREATE TABLE fin_mc_private.import_fact_receipts(movement_id uuid,entry_id uuid);
CREATE TABLE public.fin_bank_statement_evidence_groups(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),account_id uuid,movement_date date,file_name text,file_type text,created_by uuid,bank_rows jsonb,movement_snapshot jsonb);
CREATE TABLE public.fin_bank_statement_evidence_rows(hash text primary key,group_id uuid);
CREATE TABLE public.fin_bank_statement_evidence_movements(movement_id uuid primary key,group_id uuid);
CREATE TABLE public.marketplace_settlements(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),marketplace text,marketplace_account text,channel_account_id uuid,platform_id uuid,financial_account_id uuid,settlement_date date,gross_value numeric,fee_value numeric,net_value numeric,status text);
CREATE TABLE public.marketplace_settlement_orders(settlement_id uuid,order_id uuid,gross_value numeric,fee_value numeric,net_value numeric);
CREATE FUNCTION movement_trigger() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
IF TG_OP='INSERT' THEN UPDATE public.financial_accounts SET current_balance=current_balance+NEW.value WHERE id=NEW.account_id;
UPDATE public.financial_entries SET value_paid=(SELECT coalesce(sum(value),0) FROM public.financial_movements WHERE entry_id=NEW.entry_id) WHERE id=NEW.entry_id; RETURN NEW;
ELSE UPDATE public.financial_accounts SET current_balance=current_balance-OLD.value WHERE id=OLD.account_id;
UPDATE public.financial_entries SET value_paid=(SELECT coalesce(sum(value),0) FROM public.financial_movements WHERE entry_id=OLD.entry_id) WHERE id=OLD.entry_id; RETURN OLD; END IF; END $$;
CREATE TRIGGER movement_trigger AFTER INSERT OR DELETE ON public.financial_movements FOR EACH ROW EXECUTE FUNCTION movement_trigger();
INSERT INTO public.channel_accounts VALUES('${shop}','SYNTHETIC','${platform}',true);
INSERT INTO public.digital_platforms VALUES('${platform}','Shopee',true,'marketplace');
INSERT INTO public.financial_accounts VALUES('${bank}','${ctx}','banco',true,'2026-01-01',1000);
INSERT INTO public.orders VALUES ('${oa}','shopee','${shop}',NULL,'ORDER-A','pendente','finalized',now()),('${ob}','shopee','${shop}',NULL,'ORDER-B','pendente','finalized',now());
INSERT INTO public.financial_entries(id,context_id,type,lifecycle_status,account_id,import_source,import_hash,value,value_paid,is_conciliated,description) VALUES ('${src}','${ctx}','receber','active','${bank}','extrato_arquivo','${hash}',100,0,true,'synthetic credit');
INSERT INTO public.financial_entries(id,context_id,type,lifecycle_status,order_id,channel_account_id,platform_id,import_source,value,value_paid,is_conciliated) VALUES ('${a}','${ctx}','receber','active','${oa}','${shop}','${platform}','fin_rc01_c_shopee_new_order',40,0,false),('${b}','${ctx}','receber','active','${ob}','${shop}','${platform}','fin_rc01_c_shopee_new_order',60,0,false);
INSERT INTO public.financial_movements(id,context_id,entry_id,account_id,value,movement_date,import_source,import_hash,imported_at,import_file_name,import_file_type,import_external_id) VALUES('${mid}','${ctx}','${src}','${bank}',100,'2026-12-01','extrato_arquivo','${hash}',now(),'synthetic.ofx','ofx','SYNTHETIC-REF');
`);
await db.exec(readFileSync('./FIN_RC01_D_ALOCACAO_EXISTENTE_NAO_APLICAR.sql','utf8'));
const items=[{entry_id:a,order_sn:'ORDER-A',amount:40},{entry_id:b,order_sn:'ORDER-B',amount:60}], proof={method:'official_document_operator_confirmed',membership_ref:'synthetic membership',bank_transfer_ref:'synthetic bank transfer',destination_ref:'synthetic destination'};
async function run(payout,alloc,evidence){return (await db.query('SELECT public.fin_rc01_d_allocate_existing_credit_candidate($1,$2,$3,$4::jsonb,$5::jsonb) AS result',[shop,mid,payout,JSON.stringify(alloc),JSON.stringify(evidence)])).rows[0].result}
await assert.rejects(()=>run('123456789',[{...items[0],amount:39},items[1]],proof),/imported_credit_required/);
assert.equal((await db.query('SELECT current_balance FROM public.financial_accounts')).rows[0].current_balance,'1100');
await assert.rejects(()=>run('123456789',items,{...proof,membership_ref:''}),/documentary_evidence_required/);
const res=await run('123456789',items,proof);assert.equal(res.allocated,100);assert.equal(res.unchanged_balance,1100);
const rows=(await db.query('SELECT id,value_paid,lifecycle_status,is_conciliated FROM public.financial_entries ORDER BY id')).rows;assert.deepEqual(rows.map(x=>[x.value_paid,x.lifecycle_status,x.is_conciliated]),[['0','cancelled',false],['40','active',true],['60','active',true]]);
assert.equal((await db.query('SELECT current_balance FROM public.financial_accounts')).rows[0].current_balance,'1100');
assert.equal((await db.query('SELECT count(*)::int AS n FROM public.financial_movements')).rows[0].n,2);
assert.equal((await db.query('SELECT count(*)::int AS n FROM public.fin_bank_statement_evidence_rows')).rows[0].n,1);
assert.equal((await run('123456789',items,proof)).replayed,true);
await assert.rejects(()=>run('123456789',items,{...proof,membership_ref:'different'}),/payout_replay_conflict/);
console.log('PASS: 2 allocations, same bank balance, one canonical evidence, replay and malformed evidence blocked (synthetic fixture)');

/* Disposable readback contract, NOT a production view/RPC. A future manager reader
 * may expose only the order allocation and group identity after role/context checks.
 * Never read or expose the original bank_rows JSON in the browser. */
async function managerReadback(){
 return (await db.query(`
 WITH matched AS (
  SELECT e.order_id,e.id AS entry_id,m.id AS movement_id,m.value AS allocated,g.id AS evidence_group_id,
         s.id AS settlement_id,s.net_value AS settlement_net,(g.bank_rows->0->>'value')::numeric AS bank_credit
  FROM public.financial_movements m
  JOIN public.financial_entries e ON e.id=m.entry_id AND e.context_id=m.context_id
  JOIN public.fin_bank_statement_evidence_movements em ON em.movement_id=m.id
  JOIN public.fin_bank_statement_evidence_groups g ON g.id=em.group_id
  JOIN public.fin_bank_statement_evidence_rows er ON er.group_id=g.id AND er.hash=g.bank_rows->0->>'hash'
  JOIN public.marketplace_settlements s ON s.rc01_evidence_group_id=g.id AND s.rc01_bank_hash=er.hash
  JOIN public.marketplace_settlement_orders so ON so.settlement_id=s.id AND so.order_id=e.order_id
  JOIN public.financial_accounts b ON b.id=g.account_id AND b.context_id=e.context_id
  WHERE e.context_id='${ctx}' AND e.type='receber' AND e.lifecycle_status='active' AND e.is_conciliated
    AND e.channel_account_id=s.channel_account_id AND s.status='conciliado'
    AND m.account_id=g.account_id AND s.financial_account_id=g.account_id AND b.type='banco'
    AND m.movement_date=g.movement_date AND s.settlement_date=g.movement_date
    AND m.value>0 AND m.value=e.value_paid AND m.value=so.net_value
    AND m.import_hash IS NULL AND jsonb_array_length(g.bank_rows)=1
    AND EXISTS(SELECT 1 FROM jsonb_array_elements(g.movement_snapshot) x
      WHERE x->>'id'=m.id::text AND x->>'entry_id'=e.id::text AND x->>'date'=m.movement_date::text
        AND x->>'type'='receber' AND (x->>'value')::numeric=m.value)
 ), complete_groups AS (
  SELECT x.evidence_group_id FROM matched x
  JOIN public.fin_bank_statement_evidence_groups g ON g.id=x.evidence_group_id
  GROUP BY x.evidence_group_id
  HAVING count(*)=count(DISTINCT x.movement_id)
    AND count(*)=count(DISTINCT x.order_id)
    AND count(*)=(SELECT count(*) FROM public.fin_bank_statement_evidence_movements em WHERE em.group_id=x.evidence_group_id)
    AND count(*)=max(jsonb_array_length(g.movement_snapshot))
    AND sum(x.allocated)=max(x.bank_credit) AND sum(x.allocated)=max(x.settlement_net)
 )
 SELECT order_id,allocated,evidence_group_id FROM matched
 WHERE evidence_group_id IN (SELECT evidence_group_id FROM complete_groups) ORDER BY order_id
 `)).rows;
}
const readback=await managerReadback();
assert.deepEqual(readback.map(x=>[x.order_id,x.allocated]),[[oa,'40'],[ob,'60']]);
assert.equal(new Set(readback.map(x=>x.evidence_group_id)).size,1);
assert.equal(readback.reduce((sum,x)=>sum+Number(x.allocated),0),100);
assert.equal((await db.query('SELECT count(*)::int AS n FROM public.financial_movements WHERE import_hash IS NOT NULL')).rows[0].n,0);
assert.equal((await db.query('SELECT count(*)::int AS n FROM public.fin_bank_statement_evidence_rows WHERE hash=$1',[hash])).rows[0].n,1);
// A single inconsistent snapshot invalidates the whole group; no partial certification.
await db.query("UPDATE public.fin_bank_statement_evidence_groups SET movement_snapshot=jsonb_set(movement_snapshot,'{0,value}','39'::jsonb) WHERE id=$1",[res.group_id]);
assert.deepEqual(await managerReadback(),[]);
console.log('PASS: manager readback recognized two order allocations, one documentary bank posting, no duplicated hash; tampered group rejected');

await db.close();
