import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {confirmedSeparationStatus,readSeparationBatches} from './separationRead.ts';

test('637 orders use bounded requests with no missing or repeated IDs',async()=>{
  const ids=Array.from({length:637},(_,i)=>'order-'+i), sizes:number[]=[];
  const data=await readSeparationBatches([...ids,ids[0]],async batch=>{
    sizes.push(batch.length);
    return {data:batch.map(id=>({id,order_id:id})),count:batch.length,error:null};
  });
  assert.deepEqual(sizes,[100,100,100,100,100,100,37]);
  assert.deepEqual(data.map(row=>row.order_id),ids);
  const positions=new Map([['finalized',0],['preparing',0],['todo',0]]);
  for (let i=0;i<data.length;i++){
    const state=i<574?'finalized':i<597?'preparing':'todo';
    const confirmed=confirmedSeparationStatus(state,state)!;
    positions.set(confirmed,positions.get(confirmed)!+1);
  }
  assert.deepEqual([...positions.values()],[574,23,40]);
});

test('documents retain all rows across pages even on a server with a lower cap',async()=>{
  const rows=Array.from({length:355},(_,i)=>({id:'doc-'+i,order_id:'a'}));
  const read=await readSeparationBatches(['a'],async (_ids,from)=>({
    data:rows.slice(from,from+150),count:rows.length,error:null,
  }));
  assert.deepEqual(read,rows);
});

test('network error or missing page aborts instead of returning a partial board',async()=>{
  const ids=Array.from({length:101},(_,i)=>String(i));
  await assert.rejects(readSeparationBatches(ids,async batch=>batch.length===1
    ?{data:null,count:null,error:{message:'request failed'}}
    :{data:batch.map(id=>({id,order_id:id})),count:100,error:null}));
  await assert.rejects(readSeparationBatches(['a'],async()=>({data:[],count:1,error:null})));
  await assert.rejects(readSeparationBatches(['a'],async()=>({data:[{id:'x',order_id:'other'}],count:1,error:null})));
  const c=new AbortController();
  await assert.rejects(readSeparationBatches(['a'],async()=>{
    c.abort();
    return {data:[],count:0,error:null};
  },c.signal));
});

test('no guessed A Fazer; a recent print can move an order forward',()=>{
  assert.equal(confirmedSeparationStatus(null,null),null);
  assert.equal(confirmedSeparationStatus(null,'unknown'),null);
  assert.equal(confirmedSeparationStatus('finalized',undefined),'finalized');
  assert.equal(confirmedSeparationStatus('finalized','todo'),null);
  assert.equal(confirmedSeparationStatus('todo','preparing'),'preparing');
  assert.equal(confirmedSeparationStatus('todo',undefined),'todo');
});
