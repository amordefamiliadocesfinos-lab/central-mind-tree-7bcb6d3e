import { test } from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../../src/components/admin/ShopeeEngineMigrationControl.tsx',import.meta.url),'utf8');
test('approved transition is not disabled by a client build flag',()=>{
 assert.doesNotMatch(source,/VITE_SHOPEE_U03_ADMIN_WRITES_ENABLED|Migração desabilitada nesta versão/);
 assert.match(source,/const canSubmit=admin&&\(starting\|\|\(finishing&&drained&&a.enabled===true&&a.paused===false\)\)/);
});
test('migration keeps real authenticated actor, confirmation, serialization and receipt-free finalizer',()=>{
 assert.match(source,/appUser.auth_user_id===user.id/);
 assert.match(source,/appUser\?\.is_active===true/);
 assert.match(source,/ADMINISTRADOR/);
 assert.match(source,/supabase.auth.getUser\(\)/);
 assert.match(source,/session.data.user\?\.id!==user.id/);
 assert.match(source,/!confirmed\|\|uncertain\|\|lock.current/);
 assert.match(source,/p_receipt:null/);
 assert.match(source,/a.open_refresh===0&&a.open_ship===0&&a.open_label===0/);
});

const policy=readFileSync(new URL('../../src/components/admin/ShopeeCyclePolicyControl.tsx',import.meta.url),'utf8');
const overview=readFileSync(new URL('../../src/components/admin/ShopeeEngineOverview.tsx',import.meta.url),'utf8');
test('permanent decision and automatic references without manual input',()=>{
 assert.doesNotMatch(policy,/Vigência \(1 a 29 dias\)|setDays|setEvidence/);
 assert.doesNotMatch(source,/setEvidence|evidencePattern/);
 assert.match(policy,/expires_at: 'infinity'/);
 assert.match(policy,/SHO-D11\/\$\{operation\}\/\$\{request\}/);
 assert.match(source,/SHO-D11\//);
 assert.match(overview,/policy_permanent===true/);
 assert.match(policy,/await requireSession\(\)/);
});
