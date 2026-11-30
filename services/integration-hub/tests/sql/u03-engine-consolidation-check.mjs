// CI-only: compare the checked-in unapplied proposal with the precise source
// sequence, including Git blob fingerprints. No external network or DB.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const order=['authority','fence','author','effects','direct-guards','rpc','consent','oauth-guard','mode-lifecycle','policy-fence','finalize','mode-admission','intake-direct-fence','intake','f12','admin-reader'];
const proposal=readFileSync(new URL('../../../../supabase/proposals/U03_SHOPEE_ENGINE_UNIVERSAL_UNAPPLIED.sql',import.meta.url),'utf8');
const marker='\n-- ===== ';
const first=proposal.indexOf(marker);
assert.ok(first>0);
assert.ok(proposal.slice(0,first).includes('UNAPPLIED'));
let expected='';
for(const name of order){
 const data=readFileSync(new URL('u03-engine-'+name+'-candidate.sql',import.meta.url));
 const hash=createHash('sha1').update('blob '+data.length+'\0').update(data).digest('hex');
 expected+=marker+name+' | '+hash+' =====\n'+data.toString('utf8').trim()+'\n';
}
assert.equal(proposal.slice(first),expected,'Consolidated SQL has diverged from candidate sources');
console.log('U03.5: all 16 consolidated sections are byte-for-byte aligned with source blob fingerprints.');
