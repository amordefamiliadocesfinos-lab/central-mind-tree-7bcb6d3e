import test from 'node:test';
import assert from 'node:assert/strict';
import {createClient} from '@supabase/supabase-js';
import {submitPersonalCatalogRpc} from './personalCatalogRpc.ts';
const context='11111111-1111-4111-8111-111111111111',id='22222222-2222-4222-8222-222222222222';
function fixture(replayed=false){
 const calls:{url:string,body:any}[]=[];
 const client=createClient('https://fixture.supabase.co','fixture-public-key',{
  auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
  global:{fetch:async(input,init)=>{
   calls.push({url:String(input),body:JSON.parse(String(init?.body))});
   return new Response(JSON.stringify({id,context_id:context,replayed}),{status:200,headers:{'Content-Type':'application/json'}});
  }}
 });
 return {client,calls};
}
test('actual installed SDK must retain its receiver; account sends exactly one scoped request',async()=>{
 const {client,calls}=fixture();
 const detached=client.rpc as any;
 assert.throws(()=>detached('fin_mc_personal_create_account_v1',{}));
 assert.equal(calls.length,0);
 const args={p_name:'Fixture',p_type:'banco',p_initial:'404.07',p_opening:'2026-09-01',p_bank:'Fixture bank'};
 assert.deepEqual(await submitPersonalCatalogRpc(client as any,'account',context,id,args),{id,context_id:context,replayed:false});
 assert.equal(calls.length,1);
 assert.match(calls[0].url,/\/rest\/v1\/rpc\/fin_mc_personal_create_account_v1$/);
 assert.deepEqual(calls[0].body,{...args,p_context:context,p_id:id});
});
test('category uses same bound SDK call and replay response',async()=>{
 const {client,calls}=fixture(true);
 const args={p_name:'Fixture',p_type:'pagar'};
 assert.equal((await submitPersonalCatalogRpc(client as any,'category',context,id,args)).replayed,true);
 assert.equal(calls.length,1);
 assert.match(calls[0].url,/\/rest\/v1\/rpc\/fin_mc_personal_create_category_v1$/);
 assert.deepEqual(calls[0].body,{...args,p_context:context,p_id:id});
});
test('errors and invalid receipt are not treated as confirmed writes',async()=>{
 const error={code:'42501',message:'denied'};
 await assert.rejects(submitPersonalCatalogRpc({rpc:async()=>({data:null,error})},'account',context,id,{}),e=>e===error);
 await assert.rejects(submitPersonalCatalogRpc({rpc:async()=>({data:{id,context_id:'wrong',replayed:false},error:null})},'account',context,id,{}),/Cadastro não confirmado/);
});
