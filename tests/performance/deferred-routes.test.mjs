import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import ts from 'typescript';
const source=readFileSync(new URL('../../src/App.tsx',import.meta.url),'utf8');
const baseRef=process.env.PE04_BASE_SHA || '53eb1ffcf293be3dd881c094e0eae23720dedd34';
const baseline=execFileSync('git',['show',baseRef+':src/App.tsx'],{encoding:'utf8'});
const modules=['Digital','Planilhas','Nucleo'];
test('pilot only defers three routes; access, navigation, global runtime and other routes unchanged',()=>{
  let expected=baseline.replace('import { useEffect, useState } from "react";','import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";');
  for(const name of modules){
    expected=expected.replace('import '+name+' from "./pages/'+name+'";\n','').replace('element={<'+name+' />}','element={<DeferredRoute><'+name+' /></DeferredRoute>}');
  }
  const blockStart=source.indexOf('// Load only the selected pilot modules');
  const blockEnd=source.indexOf('const queryClient = new QueryClient();',blockStart);
  assert.ok(blockStart>=0&&blockEnd>blockStart);
  assert.equal(source.slice(0,blockStart)+source.slice(blockEnd),expected);
});
test('lazy imports are factories, not eager calls, with local fallback on rejection',async()=>{
  const block=source.slice(source.indexOf('const Digital = lazy('),source.indexOf('function DeferredRoute('));
  const factories=[];
  const calls=[];
  let fail=false;
  const mockImport=async name=>{calls.push(name);if(fail)throw Error('network');return {default:name};};
  const code=block.replace(/import\(/g,'mockImport(');
  const fallback=()=>null;
  new Function('lazy','mockImport','ModuleLoadFailure',code)(factory=>{factories.push(factory);return factory;},mockImport,fallback);
  assert.equal(factories.length,3);
  assert.deepEqual(calls,[]);
  assert.equal((await factories[1]()).default,'./pages/Planilhas');
  assert.deepEqual(calls,['./pages/Planilhas']);
  fail=true;
  assert.equal((await factories[2]()).default,fallback);
  assert.deepEqual(calls,['./pages/Planilhas','./pages/Nucleo']);
});
test('pending and failed module states are visible, recovery requires explicit user action',()=>{
  const sf=ts.createSourceFile('App.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  assert.equal(sf.parseDiagnostics.length,0);
  assert.match(source,/<Suspense fallback=/);
  assert.match(source,/Carregando módulo/);
  assert.match(source,/role="alert"/);
  assert.match(source,/onClick=\{\(\) => window.location.reload\(\)\}/);
  assert.equal((source.match(/window\.location\.reload\(\)/g)||[]).length,1);
});
