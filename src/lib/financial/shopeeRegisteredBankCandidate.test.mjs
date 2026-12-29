import assert from 'node:assert/strict';
import {supplementRegisteredBankReview} from './shopeeRegisteredBankCandidate.ts';
const p={payoutId:'263463554613515719',channelAccountId:'viviane',financialAccountId:'pagbank',netAmountCents:177365,withdrawalStatus:'completed',withdrawalCreatedOn:'2026-12-23',withdrawalCompletedOn:'2026-12-24',officialSource:'hub_wallet_observed'};
const m={id:'existing',entryId:'entry',accountId:'pagbank',amountCents:177365,movementDate:'2026-12-23',entryType:'receber',entryLifecycleStatus:'active',entryChannelAccountId:'viviane',entryOrderId:null,entryValueCents:177365,entryPaidCents:177365,importSource:'extrato_arquivo',importHash:null,importExternalId:'bank-external-id',importedAt:'2026-12-28T19:24:39Z',externalIdentityCount:1};
const canonical={status:'unverified_candidate',eligibleForBankWrite:false};
const run=(movements,original=canonical,payout=p)=>supplementRegisteredBankReview(payout,movements,'viviane',original);
let candidate=run([m]);assert.equal(candidate.status,'registered_credit_candidate');assert.equal(candidate.movementId,'existing');assert.equal(candidate.eligibleForBankWrite,false);
for(const patch of [{entryChannelAccountId:'other'},{entryChannelAccountId:null},{entryType:'pagar'},{entryLifecycleStatus:'cancelled'},{entryOrderId:'order'},{entryPaidCents:0},{entryValueCents:200000},{importSource:null},{importExternalId:null},{externalIdentityCount:2},{externalIdentityCount:undefined},{accountId:'other'},{movementDate:'2026-12-25'},{amountCents:100},{importHash:'invalid'}])assert.equal(run([{...m,...patch}]).status,'unverified_candidate');
assert.equal(run([m,m]).status,'duplicate_candidate_input');
assert.equal(run([m,{...m,id:'second',importExternalId:'other-external'}]).status,'ambiguous_candidates');
assert.equal(run([m],{status:'candidate_requires_uniqueness_review',movementId:'canonical',eligibleForBankWrite:false}).status,'ambiguous_candidates');
assert.equal(run([m],canonical,{...p,withdrawalStatus:'created'}).status,'unverified_candidate');
assert.equal(run([],{status:'candidate_requires_uniqueness_review',movementId:'canonical',eligibleForBankWrite:false}).movementId,'canonical');
console.log('PASS: existing paid registered credit, no hash requirement for review, exact shop/account/date, external ID uniqueness and ambiguity; no write.');

// FK names verified in pg_constraint of the official Core; no guessed/truncated names.
import {readFileSync} from 'node:fs';
const shopeeLoader=readFileSync(new URL('./readShopeeOrderEconomicReferences.ts',import.meta.url),'utf8');
const otherLoader=readFileSync(new URL('./readMultichannelB1.ts',import.meta.url),'utf8');
assert.match(shopeeLoader,/readOrderPresentationCosts\(/);assert.match(otherLoader,/readOrderPresentationCosts\(/);
const loader=readFileSync(new URL('./readOrderPresentationCosts.ts',import.meta.url),'utf8');
assert.match(loader,/products!economic_cost_configuration_component_component_product_id_fkey\(/);
assert.match(loader,/product_variants!economic_cost_configuration_component_component_variant_id_fkey\(/);
