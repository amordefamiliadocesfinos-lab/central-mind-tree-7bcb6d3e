import test from 'node:test';import assert from 'node:assert/strict';import {readFinancialPages} from './readFinancialPages.ts';
const rows=Array.from({length:1850},(_,i)=>({id:String(i)}));
test('reads beyond API row cap, stable order, and explicit empty result',async()=>{
 const calls:number[]=[];
 const result=await readFinancialPages(async(from,to)=>{calls.push(from);return {data:rows.slice(from,to+1),count:rows.length,error:null};});
 assert.deepEqual(result,rows);assert.deepEqual(calls,[0,500,1000,1500]);
 assert.deepEqual(await readFinancialPages(async()=>({data:[],count:0,error:null})),[]);
});
test('rejects partial, inconsistent count, repeated ID and server failure',async()=>{
 await assert.rejects(readFinancialPages(async()=>({data:rows.slice(0,2),count:1850,error:null})));
 await assert.rejects(readFinancialPages(async(from,to)=>({data:rows.slice(from,to+1),count:from===0?1850:1851,error:null})));
 await assert.rejects(readFinancialPages(async()=>({data:rows.slice(0,500),count:1000,error:null})));
 await assert.rejects(readFinancialPages(async()=>({data:null,count:null,error:'failed'})));
});
test('cancelled request never returns old results',async()=>{
 const controller=new AbortController();
 await assert.rejects(readFinancialPages(async()=>{controller.abort();return {data:rows.slice(0,500),count:1850,error:null};},controller.signal));
});
