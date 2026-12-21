import test from 'node:test';
import assert from 'node:assert/strict';
import { composeShopeeFinancialEvidence, reviewShopeePayoutBankCandidate } from '../src/shopee-financial-evidence-bridge.mjs';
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
test('payout-bank candidate requires identity, official source and imported bank identity',()=>{
 const payout={channelAccountId:account,payoutId:'payout-1',officialSource:'shopee-report',financialAccountId:'bank-1',netAmountCents:6188};
 const movement={id:'move-1',accountId:'bank-1',importExternalId:'bank-ext-1',importHash:'hash-1',amountCents:6188};
 assert.equal(reviewShopeePayoutBankCandidate({payout,movement,expectedChannelAccountId:account}).status,'candidate_requires_uniqueness_review');
 assert.equal(reviewShopeePayoutBankCandidate({payout,movement,expectedChannelAccountId:account}).eligibleForBankWrite,false);
 assert.equal(reviewShopeePayoutBankCandidate({payout,movement:{...movement,amountCents:6189},expectedChannelAccountId:account}).status,'unverified_candidate');
 assert.equal(reviewShopeePayoutBankCandidate({payout,movement:{...movement,importHash:null},expectedChannelAccountId:account}).status,'unverified_candidate');
});
