// Measure the App chunk AND its static JS dependency closure, not dynamic imports.
// This is a build-size proxy, not an observed browser download or LCP.
import { readFileSync,readdirSync,statSync,writeFileSync,existsSync } from 'node:fs';
import { resolve,dirname,basename } from 'node:path';
import { gzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
import ts from 'typescript';
const [mode,report]=process.argv.slice(2);
const root=resolve('dist/client/assets');
const names=readdirSync(root);
const roots=names.filter(n=>/^App-[\w-]+\.js$/.test(n));
assert.equal(roots.length,1,'Expected exactly one App entry chunk');
const visited=new Set();
function walk(file){
  if(visited.has(file))return;
  visited.add(file);
  const text=readFileSync(file,'utf8');
  const tree=ts.createSourceFile(file,text,ts.ScriptTarget.Latest,false,ts.ScriptKind.JS);
  for(const node of tree.statements){
    if((ts.isImportDeclaration(node)||ts.isExportDeclaration(node))&&node.moduleSpecifier&&ts.isStringLiteral(node.moduleSpecifier)){
      const target=node.moduleSpecifier.text;
      if(!target.startsWith('.'))throw Error('Unresolved static JS dependency: '+target);
      const next=resolve(dirname(file),target);
      if(!existsSync(next))throw Error('Missing static dependency '+next);
      if(next.endsWith('.js'))walk(next);
    }
  }
}
walk(resolve(root,roots[0]));
const files=[...visited].map(file=>({file:basename(file),bytes:statSync(file).size,gzip:gzipSync(readFileSync(file)).length}));
const result={entry:roots[0],entryBytes:files[0].bytes,entryGzip:files[0].gzip,staticFiles:files.length,staticBytes:files.reduce((a,b)=>a+b.bytes,0),staticGzip:files.reduce((a,b)=>a+b.gzip,0),files};
console.log(JSON.stringify(result));
if(mode==='baseline'){writeFileSync(report,JSON.stringify(result));}
else if(mode==='candidate'){
 const base=JSON.parse(readFileSync(report,'utf8'));
 const reduction=100*(1-result.staticGzip/base.staticGzip);
 console.log(JSON.stringify({baseline:base,candidate:result,reductionPct:reduction}));
 assert.ok(result.staticGzip<base.staticGzip,'Static App closure must actually shrink');
 for(const name of ['Digital','Planilhas','Nucleo']){
   const chunks=names.filter(n=>new RegExp('^'+name+'-[\\w-]+\\.js$').test(n));
   assert.ok(chunks.length>0,'Expected deferred output for '+name);
   assert.ok(chunks.every(n=>!visited.has(resolve(root,n))),name+' remains in static closure');
 }
}else throw Error('Unknown measurement mode');
