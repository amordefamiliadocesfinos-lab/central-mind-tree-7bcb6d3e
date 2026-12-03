import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createHmac} from 'node:crypto';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {fileURLToPath} from 'node:url';

test('Verify window acknowledges only the signed technical probe', {timeout:10000}, async t=>{
 const reservation=createServer();
 reservation.listen(0,'127.0.0.1');
 await once(reservation,'listening');
 const {port}=reservation.address();
 await new Promise((resolve,reject)=>reservation.close(error=>error?reject(error):resolve()));
 const path='/callbacks/shopee/order-status';
 const callbackUrl='https://fixture.invalid'+path;
 const partnerKey='synthetic-verify-key';
 const source=fileURLToPath(new URL('../src/shopee-push-public-server-candidate.mjs',import.meta.url));
 const child=spawn(process.execPath,[source],{
  env:{PORT:String(port),SHOPEE_PUSH_CALLBACK_URL:callbackUrl,SHOPEE_PUSH_PARTNER_KEY:partnerKey,
   SHOPEE_PUSH_LIVE_SHADOW_ENABLED:'false',SHOPEE_PUSH_VERIFY_DIAGNOSTIC_UNTIL:new Date(Date.now()+60000).toISOString()},
  stdio:['ignore','pipe','inherit'],signal:t.signal,
 });
 const exited=once(child,'exit');
 t.after(async()=>{child.kill();await exited;});
 await Promise.race([once(child.stdout,'data'),exited.then(()=>{throw Error('Verify receiver exited before listening');})]);
 const probe={code:0,data:{}};
 const checks=[
  [probe,true,204],[probe,false,422],[{code:3,data:{},shop_id:5,timestamp:10},true,422],
  [{code:0},true,422],[{...probe,shop_id:5},true,422],[{...probe,timestamp:10},true,422],
 ];
 for(const [value,valid,expected] of checks){
  const body=JSON.stringify(value);
  const sign=createHmac('sha256',partnerKey).update(callbackUrl+'|'+body).digest('hex');
  const response=await fetch('http://127.0.0.1:'+port+path,{
   method:'POST',body,headers:{authorization:valid?sign:'0'.repeat(64)},signal:t.signal,
  });
  assert.equal(response.status,expected);
  assert.equal(await response.text(),'');
 }
});

test('real server supports the bounded Live Verify window without diagnostic mode', {timeout:10000}, async t=>{
 const reservation=createServer();
 reservation.listen(0,'127.0.0.1');
 await once(reservation,'listening');
 const {port}=reservation.address();
 await new Promise((resolve,reject)=>reservation.close(error=>error?reject(error):resolve()));
 const path='/callbacks/shopee/order-status';
 const callbackUrl='https://fixture.invalid'+path;
 const partnerKey='synthetic-live-verify-key';
 const source=fileURLToPath(new URL('../src/shopee-push-public-server-candidate.mjs',import.meta.url));
 const child=spawn(process.execPath,[source],{
  env:{PORT:String(port),SHOPEE_PUSH_CALLBACK_URL:callbackUrl,SHOPEE_PUSH_PARTNER_KEY:partnerKey,
   SHOPEE_PUSH_PARTNER_ID:'2047685',SHOPEE_PUSH_PERSISTENCE_SECRET:'synthetic-persistence-key',
   SHOPEE_PUSH_LIVE_SHADOW_ENABLED:'true',SHOPEE_PUSH_LIVE_VERIFY_UNTIL:new Date(Date.now()+60000).toISOString()},
  stdio:['ignore','pipe','inherit'],signal:t.signal,
 });
 const exited=once(child,'exit');
 t.after(async()=>{child.kill();await exited;});
 await Promise.race([once(child.stdout,'data'),exited.then(()=>{throw Error('Live receiver exited before listening');})]);
 const probe={code:0,data:{}};
 for(const [value,valid,expected] of [[probe,true,204],[probe,false,401],[{...probe,shop_id:5},true,422],[{...probe,timestamp:10},true,422],[{code:3,data:{}},true,422]]){
  const body=JSON.stringify(value);
  const sign=createHmac('sha256',partnerKey).update(callbackUrl+'|'+body).digest('hex');
  const response=await fetch('http://127.0.0.1:'+port+path,{
   method:'POST',body,headers:{authorization:valid?sign:'0'.repeat(64)},signal:t.signal,
  });
  assert.equal(response.status,expected);
  assert.equal(await response.text(),'');
 }
});
