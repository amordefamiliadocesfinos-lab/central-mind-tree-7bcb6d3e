import test from 'node:test';
import assert from 'node:assert/strict';
import { createShopeeFinanceOrderEvidenceRoute } from '../src/shopee-finance-order-evidence-route.mjs';
const origin = 'https://finance.example';
const account = '00000000-0000-4000-8000-000000000002';
const id = '00000000-0000-4000-8000-000000000001';
const order = {id, channel:'shopee',channel_account_id:account,order_number:'ORDER123',total_value:22.50};
const auth = 'Bearer a.b.c';
const request = {method:'GET',query:{order_id:id},headers:{origin,'x-forwarded-authorization':auth}};
const values = {
  SHOPEE_FINANCE_EVIDENCE_ENABLED:'true',SHOPEE_FINANCE_EVIDENCE_ORIGIN:origin,
  SHOPEE_FINANCE_EVIDENCE_ACCOUNTS:account,SHOPEE_FINANCE_SUPABASE_PUBLIC_KEY:'fixture-public',
  SHOPEE_LIVE_PARTNER_ID:'31',SHOPEE_LIVE_PARTNER_KEY:'private-partner',SHOPEE_LIVE_TOKEN_ENCRYPTION_KEY:'private-key',
};
const observedAt='2026-12-19T19:46:18Z';
const fixture = ({role='Administrador', orderRows=[order], external=null, scopedShop=42, returnedShop=42, expired=false, settings={}}={}) => {
  const calls=[];
  const route=createShopeeFinanceOrderEvidenceRoute({
    getEnv:key=>({...values,...settings})[key],now:()=>Date.parse(observedAt),
    fetchCore:async (url, init)=>{
      assert.equal(init.headers.authorization,auth);
      assert.equal(init.headers.apikey,'fixture-public');
      calls.push(url.pathname);
      if(url.pathname.endsWith('/current_app_user_role')) return Response.json(role);
      assert.ok(!init.method || init.method==='GET');
      if(url.pathname.endsWith('/orders')){
        assert.equal(url.searchParams.get('id'),'eq.'+id);
        assert.equal(url.searchParams.get('deleted_at'),'is.null');
        return Response.json(orderRows);
      }
      assert.equal(url.searchParams.get('id'),'eq.'+account);
      return Response.json([{id:account,is_active:true,external_identifier:external}]);
    },
    readConnection:async data=>{
      assert.deepEqual(data,{channel_account_id:account});
      calls.push('oauth-read');
      return {ok:true,payload:{shop_id:scopedShop,partner_id:31,access_token_expires_at: expired?observedAt:'2026-12-19T21:00:00Z',access_token_ciphertext:'fixture-cipher'}};
    },
    decryptToken:async ()=>{calls.push('decrypt');return 'private-token';},
    readEscrow:async params=>{
      calls.push('shopee-get');
      assert.equal(params.orderSn,order.order_number);
      return {status:'observed_platform_escrow',sourceEndpoint:'/api/v2/payment/get_escrow_detail',observedAt,
        channelAccountId:account,shopId:returnedShop,orderSn:order.order_number,observedEscrowAmount:20,amounts:{escrow_amount:20}};
    },
  });
  return {route,calls};
};
test('disabled by default and CORS admits only the configured frontend', async()=>{
  const off=fixture({settings:{SHOPEE_FINANCE_EVIDENCE_ENABLED:undefined}});
  assert.equal((await off.route(request)).status,404);
  assert.deepEqual(off.calls,[]);
  const live=fixture();
  assert.equal((await live.route({...request,headers:{...request.headers,origin:'https://other.example'}})).status,403);
  const preflight=await live.route({method:'OPTIONS',headers:{origin}});
  assert.equal(preflight.status,204);
  assert.equal(preflight.headers['access-control-allow-origin'],origin);
  assert.deepEqual(live.calls,[]);
});
test('role and order visibility gate precede any credential resolution',async()=>{
  const staff=fixture({role:'VENDA'});
  assert.equal((await staff.route(request)).status,403);
  assert.deepEqual(staff.calls,['/rest/v1/rpc/current_app_user_role']);
  const inaccessible=fixture({orderRows:[]});
  assert.equal((await inaccessible.route(request)).status,404);
  assert.deepEqual(inaccessible.calls,['/rest/v1/rpc/current_app_user_role','/rest/v1/orders']);
  assert.equal((await inaccessible.route({...request,headers:{origin,authorization:auth}})).status,401);
  assert.equal((await inaccessible.route({...request,query:{...request.query,shop_id:'42'}})).status,400);
});
test('scoped account, catalog mismatch, expired OAuth and observed shop mismatch fail closed',async()=>{
  for (const settings of [{settings:{SHOPEE_FINANCE_EVIDENCE_ACCOUNTS:''}},{external:'43'},{expired:true},{returnedShop:43}]){
    const {route,calls}=fixture(settings);
    const r=await route(request);
    assert.deepEqual(JSON.parse(r.body),{status:'unavailable',orderId:id});
    if (!settings.returnedShop) assert(!calls.includes('shopee-get'));
  }
});
test('Finance response is minimal and repeat reads do not touch any writer',async()=>{
  const {route,calls}=fixture();
  const first=await route(request);
  assert.deepEqual(await route(request),first);
  assert.equal(first.headers['cache-control'],'no-store');
  assert.deepEqual(JSON.parse(first.body),{status:'escrow_observed_not_settled',orderId:id,observedAt,commercialGrossCents:2250,platformEscrowCents:2000});
  assert.deepEqual(calls,['/rest/v1/rpc/current_app_user_role','/rest/v1/orders','/rest/v1/channel_accounts','oauth-read','decrypt','shopee-get',
    '/rest/v1/rpc/current_app_user_role','/rest/v1/orders','/rest/v1/channel_accounts','oauth-read','decrypt','shopee-get']);
});
