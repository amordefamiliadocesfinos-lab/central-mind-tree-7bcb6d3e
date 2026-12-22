import test from 'node:test';
import assert from 'node:assert/strict';
import { composeShopeeFinancialEvidence, reviewShopeePayoutBankCandidate, reviewShopeePayoutBankCandidates } from '../src/shopee-financial-evidence-bridge.mjs';
const account='f81cb160-badf-4382-863e-b8fd78bdfe7a';
const order={id:'406ca634-f6d1-413b-b9cd-93f8ca7c8aa3',order_number:'2612199WDT7S6A',channel:'shopee',channel_account_id:account,total_value:97.85};
const escrowEvidence={status:'observed_platform_escrow',sourceEndpoint:'/api/v2/payment/get_escrow_detail',orderSn:order.order_number,channelAccountId:account,shopId:255964662,observedAt:'2026-12-19T19:46:18.923Z',observedEscrowAmount:61.88,amounts:{escrow_amount:61.88}};
test('composes existing financial evidence without changing settlement or booking cash',()=>{
 const existing={settlement:null,documentary:null,b5Subtotal:null,comparisonEligible:false,pending:['settlement_missing']};
 const r=composeShopeeFinancialEvidence({order,escrowEvidence,existingFinancialEvidence:existing,expectedChannelAccountId:account,expectedShopId:255964662});
 assert.strictEqual(r.existingFinancialEvidence,existing);
 assert.equal(r.escrow.platformEscrowCents,6188);
 assert.equal(r.escrow.status,'escrow_observed_not_settled');
 assert.equal(r.settlementFromEscrow,null);
 assert.equal(r.receivableFromEscrow,null);
 assert.equal(r.bankMovementFromEscrow,null);
 assert.equal(r.bankReconciliation,null);
 assert.equal(r.nextGate,'official_payout_evidence');
});
const payout={channelAccountId:account,payoutId:'payout-1',officialSource:'shopee-report',financialAccountId:'bank-1',netAmountCents:6188};
const movement={id:'move-1',accountId:'bank-1',entryType:'receber',entryLifecycleStatus:'active',
  importSource:'extrato_arquivo',importedAt:'2026-12-19T20:00:00Z',importExternalId:'bank-ext-1',
  importHash:'a'.repeat(64),amountCents:6188};
const review=(m)=>reviewShopeePayoutBankCandidate({payout,movement:m,expectedChannelAccountId:account});

test('bank candidate accepts canonical importer identity with or without optional external ID, never writes',()=>{
 for (const [external,kind] of [['bank-ext-1','canonical_hash_with_external_id'],[null,'canonical_hash_only']]) {
  const result=review({...movement,importExternalId:external});
  assert.equal(result.status,'candidate_requires_uniqueness_review');
  assert.equal(result.bankIdentityKind,kind);
  assert.equal(result.eligibleForBankWrite,false);
  assert.ok(result.requires.includes('verified_payout_membership'));
  assert.ok(result.requires.includes('official_payout_and_transfer_reference'));
 }
});
test('rejects absent canonical hash, manual or inactive entries, payables, nonpositive or wrong-account credits',()=>{
 for(const patch of [{importHash:null,importExternalId:'bank-ext-1'},{importHash:null,importExternalId:null},
  {importHash:'hash-1'},{importSource:'manual'},{importedAt:null},{entryType:'pagar'},
  {entryLifecycleStatus:'cancelled'},{amountCents:0},{amountCents:6189},{accountId:'bank-2'},{id:null}]){
  assert.deepEqual(review({...movement,...patch}),{status:'unverified_candidate',eligibleForBankWrite:false});
 }
 assert.equal(reviewShopeePayoutBankCandidate({payout:{...payout,netAmountCents:0},movement:{...movement,amountCents:0},expectedChannelAccountId:account}).status,'unverified_candidate');
});
test('two credits of the same value are ambiguous; duplicated inputs and repeated reads never reconcile',()=>{
 const second={...movement,id:'move-2',importHash:'b'.repeat(64),importExternalId:null};
 const run=movements=>reviewShopeePayoutBankCandidates({payout,movements,expectedChannelAccountId:account});
 const value=run([movement,second]);
 assert.deepEqual(value,{status:'ambiguous_candidates',movementIds:['move-1','move-2'],eligibleForBankWrite:false});
 assert.deepEqual(run([second,movement]),value);
 assert.equal(run([movement,movement]).status,'duplicate_candidate_input');
 assert.equal(run([movement,{...second,importHash:movement.importHash}]).status,'duplicate_candidate_input');
 assert.deepEqual(run([movement]),review(movement));
 assert.equal(run([movement]).eligibleForBankWrite,false);
});
