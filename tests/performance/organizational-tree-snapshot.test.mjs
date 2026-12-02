import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildTreeStructure, buildTreeSnapshot, readTreePages, startTreeSnapshotSession } from '../../src/lib/organizationalTreeSnapshot.ts';

const node=(id,parent_id)=>({id,parent_id,title:id,color:'roxo',is_visible:true});
const settle=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
test('single root and ordered children; exclude disconnected/hidden-parent branches',()=>{
  const s=buildTreeStructure([node('r',null),node('b','r'),node('a','r'),node('c','b'),node('orphan','hidden')]);
  assert.equal(s.root.id,'r');
  assert.deepEqual(s.childrenByParent.get('r').map(n=>n.id),['b','a']);
  assert.deepEqual(s.reachable.map(n=>n.id),['r','b','c','a']);
  assert.deepEqual(s.childrenByParent.get('a'),[]);
  assert.equal(buildTreeStructure([]).root,null);
  assert.throws(()=>buildTreeStructure([node('a',null),node('b',null)]),/raiz/);
});
test('badge and task metrics match the previous per-node rules including hidden children',()=>{
  const nodes=[node('r',null),node('b','r'),node('a','r')];
  const tasks=[
    {node_id:'r',status:'estrutural',progress:0},
    {node_id:'r',status:'andamento',progress:65},
    {node_id:'r',status:'pendente',progress:null},
    {node_id:'r',status:'concluído',progress:100},
    {node_id:'r',status:'other',progress:10},
    {node_id:'a',status:'pendente',progress:20},
    {node_id:'hidden',status:'andamento',progress:90},
  ];
  const s=buildTreeSnapshot(buildTreeStructure(nodes),[...nodes,{id:'archived',parent_id:'b'}],tasks);
  assert.deepEqual(s.summaryById.get('r'),{hasChildren:true,hasTasks:true,taskCounts:{estrutural:1,andamento:1,pendente:1,concluido:1},averageProgress:35});
  assert.deepEqual(s.summaryById.get('b'),{hasChildren:true,hasTasks:false,taskCounts:{estrutural:0,andamento:0,pendente:0,concluido:0},averageProgress:null});
  assert.equal(s.summaryById.get('a').averageProgress,20);
  assert.equal(s.summaryById.has('hidden'),false);
});
test('move and visibility changes reconstruct current structure instead of retaining old parent',()=>{
  let s=buildTreeStructure([node('r',null),node('a','r'),node('b','r'),node('c','a')]);
  assert.equal(s.childrenByParent.get('a').length,1);
  s=buildTreeStructure([node('r',null),node('a','r'),node('b','r'),node('c','b')]);
  assert.deepEqual(s.childrenByParent.get('a'),[]);
  assert.equal(s.childrenByParent.get('b')[0].id,'c');
  s=buildTreeStructure([node('r',null),node('a','r'),node('c','b')]);
  assert.equal(s.reachable.some(n=>n.id==='c'),false);
});
test('paged reads include all 602 rows and fail rather than publish partial data',async()=>{
  const source=Array.from({length:602},(_,id)=>({id})),ranges=[];
  const c=new AbortController();
  const rows=await readTreePages(async(from,to)=>{ranges.push([from,to]);return {data:source.slice(from,to+1),error:null};},c.signal);
  assert.equal(rows.length,602);
  assert.deepEqual(ranges,[[0,499],[500,999]]);
  await assert.rejects(readTreePages(async(from)=>from===0?{data:source.slice(0,500),error:null}:{data:null,error:Error('failed')},c.signal));
  c.abort();
  await assert.rejects(readTreePages(async()=>{throw Error('should not load');},c.signal),/cancelled/);
});
test('one in-flight snapshot and one queued refresh; cleanup ignores stale results',async()=>{
  const calls=[],snapshots=[];let change,removed=0;
  const session=startTreeSnapshotSession({
    load:signal=>new Promise(resolve=>calls.push({resolve,signal})),
    subscribe:r=>{change=r;return()=>removed++;},onSnapshot:s=>snapshots.push(s),onError:()=>assert.fail('unexpected')
  });
  assert.equal(calls.length,1);
  change();change();session.refresh();
  assert.equal(calls.length,1);
  calls[0].resolve('first');await settle();
  assert.deepEqual(snapshots,['first']);assert.equal(calls.length,2);
  session.stop();assert.equal(removed,1);assert.ok(calls[1].signal.aborted);
  calls[1].resolve('stale');change();await settle();
  assert.deepEqual(snapshots,['first']);assert.equal(calls.length,2);
});
test('timeout is explicit and later refresh recovers',async()=>{
  const snapshots=[];let n=0,errors=0,signal;
  const session=startTreeSnapshotSession({load:s=>{signal=s;return ++n===1?new Promise(()=>{}):Promise.resolve('recovered');},subscribe:()=>()=>{},onSnapshot:s=>snapshots.push(s),onError:()=>errors++,timeoutMs:10});
  await new Promise(r=>setTimeout(r,40));assert.equal(errors,1);assert.equal(signal.aborted,true);
  session.refresh();await settle();assert.deepEqual(snapshots,['recovered']);session.stop();
});
test('page supplies snapshot and every recursive instance bypasses legacy reads',()=>{
  const read=path=>readFileSync(new URL('../../'+path,import.meta.url),'utf8');
  const page=read('src/pages/Index.tsx'),tree=read('src/components/NodeTree.tsx'),box=read('src/components/NodeBox.tsx'),hook=read('src/hooks/useOrganizationalTree.ts');
  assert.match(page,/useOrganizationalTree\(refreshKey\)/);
  assert.match(page,/summary=\{treeSnapshot.summaryById.get\(rootNode.id\)\}/);
  assert.match(page,/snapshot=\{treeSnapshot\}/);
  assert.doesNotMatch(page,/channel\('root-node'\)/);
  assert.match(tree,/if \(shared\) return;\s*fetchChildren\(\)/);
  assert.match(tree,/if \(!shared\) fetchChildren\(\)/);
  assert.match(tree,/snapshot=\{snapshot\}/);
  assert.match(tree,/summary=\{snapshot\?\.summaryById.get\(node.id\)\}/);
  assert.match(box,/if \(shared\) return;/);
  assert.match(box,/summary \? summary.averageProgress : localAverageProgress/);
  assert.equal((hook.match(/supabase.channel\(/g)||[]).length,1);
  assert.match(hook,/\.in\("node_id", batch\)/);
  assert.match(hook,/\.select\("node_id, status, progress"\)/);
  assert.match(hook,/\.select\("id, parent_id"\)/);
  assert.match(hook,/removeChannel\(channel\)/);
  assert.match(page,/Dados da Árvore desatualizados/);
});
