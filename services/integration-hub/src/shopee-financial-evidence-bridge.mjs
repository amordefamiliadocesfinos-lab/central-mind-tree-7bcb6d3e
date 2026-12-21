// FIN-RC01-D / MP-F02 — bridge to existing Financeiro orderChannelEvidence result.
// Pure read-only composition: settlement remains authoritative only when independently validated.
import { projectShopeeEscrowToOrder } from './shopee-escrow-order-contract.mjs';

/**
 * Existing Financeiro orderChannelEvidence result must be computed by the Core's
 * established settlement attribution rules; escrow does not change its result.
 */
export function composeShopeeFinancialEvidence({ order, escrowEvidence, existingFinancialEvidence, expectedChannelAccountId, expectedShopId }) {
  const escrow = projectShopeeEscrowToOrder({ order, evidence: escrowEvidence, expectedChannelAccountId, expectedShopId });
  const existing = existingFinancialEvidence && typeof existingFinancialEvidence === 'object'
    ? existingFinancialEvidence : null;
  // Fail closed: never promote an observed escrow to the preexisting settlement or B5 subtotal.
  return {
    orderId: order?.id ?? null,
    escrow,
    existingFinancialEvidence: existing,
    settlementFromEscrow: null,
    receivableFromEscrow: null,
    bankMovementFromEscrow: null,
    payoutLink: null,
    bankReconciliation: null,
    nextGate: escrow.status === 'escrow_observed_not_settled' ? 'official_payout_evidence' : 'verify_order_and_escrow_identity',
  };
}

/** Conservative read-only candidate review for a future payout-to-bank reconciliation. */
export function reviewShopeePayoutBankCandidate({ payout, movement, expectedChannelAccountId }) {
  if (!payout || !movement || payout.channelAccountId !== expectedChannelAccountId ||
      !payout.payoutId || !payout.officialSource || !payout.financialAccountId ||
      payout.financialAccountId !== movement.accountId ||
      !movement.importExternalId || !movement.importHash ||
      !Number.isSafeInteger(payout.netAmountCents) || payout.netAmountCents < 0 ||
      !Number.isSafeInteger(movement.amountCents) ||
      payout.netAmountCents !== movement.amountCents) {
    return { status: 'unverified_candidate', eligibleForBankWrite: false };
  }
  // Even a matching bank candidate needs authoritative uniqueness and settlement checks.
  return {
    status: 'candidate_requires_uniqueness_review',
    payoutId: payout.payoutId, movementId: movement.id ?? null,
    eligibleForBankWrite: false,
    requires: ['unique_payout_id_per_channel_account', 'unique_bank_import_identity', 'verified_payout_membership', 'human_approval'],
  };
}
