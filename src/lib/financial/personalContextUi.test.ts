import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// Structural regression guard for the duplicate sibling key observed during context switches.
// The authenticated browser switching sequence remains a separate acceptance test.
const source=readFileSync(new URL('../../components/financial/PersonalFinancialCard.tsx',import.meta.url),'utf8');
test('import and catalog have distinct context-scoped React keys',()=>{
 assert.equal((source.match(/<PersonalBankImport\b/g)||[]).length,1);
 assert.equal((source.match(/<PersonalCatalogForm\b/g)||[]).length,1);
 assert.ok(source.includes("<PersonalBankImport key={'bank-import:'+selected}"));
 assert.ok(source.includes("<PersonalCatalogForm key={'catalog:'+selected}"));
 assert.ok(!source.includes('key={selected}'));
});
test('context position and forms require an explicit authorized context',()=>{
 assert.ok(source.includes('Boolean(selected&&contexts?.some(c=>c.id===selected))'));
 assert.ok(source.includes('selectedAuthorized&&result?.contextId===selected?result.position:null'));
 assert.ok(source.includes("{visible&&!error&&(!contextId||section==='bank-import')&&<PersonalBankImport"));
 assert.ok(source.includes("{selectedAuthorized&&(!contextId||section==='catalog')&&<PersonalCatalogForm"));
 assert.ok(source.includes("rows.some(c=>c.id===contextId)?contextId:''"));
 assert.ok(source.includes('readSelectedContextPosition(selected,localDay(),controller.signal,true)'));
});

// FIN-UX13: switching an area must not remount the entire authenticated context.
test('personal section switching keeps context-scoped component mounted',()=>{
 const workspace=readFileSync(new URL('../../pages/FinancialContextWorkspace.tsx',import.meta.url),'utf8');
 assert.ok(workspace.includes("<PersonalFinancialCard key={contextId} contextId={contextId} section={active}"));
 assert.ok(!workspace.includes("key={contextId+':'+active}"));
 assert.ok(workspace.includes('onClick={()=>setActive(key)}'));
});
