import assert from 'node:assert/strict';
import test from 'node:test';
import { createShopeeFinanceOrderEvidenceRoute } from '../../../services/integration-hub/src/shopee-finance-order-evidence-route.mjs';
import { fetchShopeeEscrowForScreen, SHOPEE_ESCROW_GATEWAY } from './shopeeEscrowScreen.ts';

const origin='https://finance-fixture.example';
const orderId='00000000-0000-4000-8000-000000000001';
const account='00000000-0000-4000-8000-000000000002';
const visibleOrder={id:orderId,order_number:'FIXTURE123',channel:'shopee',channel_account_id:account,total_value:22.50};
const observedAt='2026-12-19T19:46:18Z';
const adminJWT='fixture.admin.token';
const deniedJWT='fixture.denied.token';
const settings: Record<string,string> = {
  SHOPEE_FINANCE_EVIDENCE_ENABLED:'true', SHOPEE_FINANCE_EVIDENCE_ORIGIN:origin,
  SHOPEE_FINANCE_EVIDENCE_ACCOUNTS:account, SHOPEE_FINANCE_SUPABASE_PUBLIC_KEY:'public-fixture-key',
  SHOPEE_LIVE_PARTNER_ID:'13', SHOPEE_LIVE_TOKEN_ENCRYPTION_KEY:'fixture-encryption-key',
  SHOPEE_LIVE_PARTNER_KEY:'fixture-partner-key',
};
function fixture({missing=false,invisible=false,inactive=false}={}) {
  const state = { order:{...visibleOrder}, receivable:{status:'open',amountCents:2250}, settlement:null, cashMovements:[] };
  let providerReads=0, credentialReads=0;
  const trace: string[] = [];
  const route=createShopeeFinanceOrderEvidenceRoute({
    getEnv:(name:string)=>settings[name],
    now:()=>Date.parse(observedAt),
    fetchCore:async (url:URL, init:RequestInit)=>{
      const authorization=new Headers(init.headers).get('authorization');
      const isAdmin=authorization==='Bearer '+adminJWT;
      trace.push((init.method??'GET')+' '+url.pathname);
      if(url.pathname.endsWith('/rpc/current_app_user_role')) {
        assert.equal(init.method,'POST'); // Existing read-only role RPC.
        assert.equal(init.body,'{}');
        return Response.json(isAdmin?'Administrador':'VENDA');
      }
      assert(isAdmin);
      assert.equal(init.method??'GET','GET');
      if(url.pathname.endsWith('/orders')){
        assert.equal(url.searchParams.get('id'),'eq.'+orderId);
        assert.equal(url.searchParams.get('deleted_at'),'is.null');
        return Response.json(invisible?[]:[state.order]);
      }
      if(url.pathname.endsWith('/channel_accounts')){
        assert.equal(url.searchParams.get('id'),'eq.'+account);
        return Response.json(inactive?[]:[{id:account,is_active:true,external_identifier:'42'}]);
      }
      assert.fail('Unexpected Core call: '+url.pathname);
    },
    readConnection:async (data:{channel_account_id:string})=>{
      credentialReads++;
      assert.deepEqual(data,{channel_account_id:account});
      return {ok:true,payload:{shop_id:42,partner_id:13,access_token_ciphertext:'fixture',
        access_token_expires_at:'2026-12-19T21:00:00Z'}};
    },
    decryptToken:async ()=> 'fixture-access-token',
    readEscrow:async (args:{shopId:number;orderSn:string;channelAccountId:string})=>{
      providerReads++;
      assert.equal(args.shopId,42);
      assert.equal(args.orderSn,visibleOrder.order_number);
      assert.equal(args.channelAccountId,account);
      return missing?{status:'missing_order_income'}:{
        status:'observed_platform_escrow',sourceEndpoint:'/api/v2/payment/get_escrow_detail',observedAt,
        channelAccountId:account,shopId:42,orderSn:visibleOrder.order_number,observedEscrowAmount:20,
        amounts:{escrow_amount:20},
      };
    },
  });
  const request: typeof fetch=async(input, init)=>{
    const url=new URL(String(input));
    assert.equal(url.origin,SHOPEE_ESCROW_GATEWAY);
    assert.equal(url.pathname,'/finance/shopee/escrow');
    assert.equal(url.searchParams.toString(),'order_id='+orderId);
    assert.equal(init?.method,'GET');
    assert.equal(init?.redirect,'error');
    assert.equal(init?.credentials,'omit');
    const response=await route({method:init.method,query:Object.fromEntries(url.searchParams),headers:{
      origin,'x-forwarded-authorization':new Headers(init.headers).get('authorization'),
    }});
    assert.equal(response.headers['cache-control'],'no-store');
    return new Response(response.body,{status:response.status,headers:response.headers});
  };
  const read=(jwt=adminJWT)=>fetchShopeeEscrowForScreen(orderId,jwt,new AbortController().signal,request);
  return {read,state,trace,counts:()=>({providerReads,credentialReads})};
}

test('Finance through escrow route: repeat authorized reads observe escrow separately, without financial effects',async()=>{
  const x=fixture(), before=structuredClone(x.state);
  const expected={status:'escrow_observed_not_settled',orderId,observedAt,commercialGrossCents:2250,platformEscrowCents:2000,accountingObservationsCents:{escrow_amount:2000}};
  assert.deepEqual(await x.read(),expected);
  assert.deepEqual(await x.read(),expected);
  assert.deepEqual(x.counts(),{providerReads:2,credentialReads:2});
  assert.deepEqual(x.state,before);
});
test('denied user, invisible order and inactive account never reach credentials or Shopee',async()=>{
  const denied=fixture();
  assert.equal(await denied.read(deniedJWT),null);
  assert.deepEqual(denied.trace,['POST /rest/v1/rpc/current_app_user_role']);
  for(const x of [denied,fixture({invisible:true}),fixture({inactive:true})]){
    if(x!==denied) assert.equal(await x.read(),null);
    assert.deepEqual(x.counts(),{providerReads:0,credentialReads:0});
  }
});
test('missing official evidence is unavailable, not zero, and leaves the prior financial state intact',async()=>{
  const x=fixture({missing:true}), before=structuredClone(x.state);
  assert.equal(await x.read(),null);
  assert.deepEqual(x.counts(),{providerReads:1,credentialReads:1});
  assert.deepEqual(x.state,before);
});
