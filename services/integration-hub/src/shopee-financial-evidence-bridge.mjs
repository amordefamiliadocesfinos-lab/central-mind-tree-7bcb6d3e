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

// A bank external ID is optional: the account-bound SHA-256 hash is the
// deduplication identity. Positive amounts occur for both receivables and payables.
const nonempty = value => typeof value === 'string' && value.trim() !== '';
const validHash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

/** Read-only candidate review. No write authority, even on an exact match. */
export function reviewShopeePayoutBankCandidate({ payout, movement, expectedChannelAccountId }) {
  if (!payout || !movement || !nonempty(expectedChannelAccountId) ||
      payout.channelAccountId !== expectedChannelAccountId ||
      !nonempty(payout.payoutId) || !nonempty(payout.officialSource) || !nonempty(payout.financialAccountId) ||
      payout.financialAccountId !== movement.accountId || !nonempty(movement.id) ||
      movement.entryType !== 'receber' || movement.entryLifecycleStatus !== 'active' ||
      movement.importSource !== 'extrato_arquivo' || !validHash(movement.importHash) ||
      !nonempty(movement.importedAt) || !Number.isFinite(Date.parse(movement.importedAt)) ||
      (movement.importExternalId != null && !nonempty(movement.importExternalId)) ||
      !Number.isSafeInteger(payout.netAmountCents) || payout.netAmountCents <= 0 ||
      !Number.isSafeInteger(movement.amountCents) ||
      payout.netAmountCents !== movement.amountCents) {
    return { status: 'unverified_candidate', eligibleForBankWrite: false };
  }
  return {
    status: 'candidate_requires_uniqueness_review',
    payoutId: payout.payoutId, movementId: movement.id,
    bankIdentityKind: movement.importExternalId ? 'canonical_hash_with_external_id' : 'canonical_hash_only',
    eligibleForBankWrite: false,
    requires: ['official_payout_and_transfer_reference', 'verified_payout_membership',
      'unique_payout_id_per_channel_account', 'unique_bank_import_identity',
      'verified_destination_and_credit', 'human_approval'],
  };
}

/** Never select a credit just because its amount matches.
 * The caller must establish completeness of the bank extract and existing payout links. */
export function reviewShopeePayoutBankCandidates({ payout, movements, expectedChannelAccountId }) {
  if (!Array.isArray(movements)) return { status: 'unverified_candidate', eligibleForBankWrite: false };
  const ids = new Set();
  const hashes = new Set();
  const eligible = [];
  for (const movement of movements) {
    const candidate = reviewShopeePayoutBankCandidate({ payout, movement, expectedChannelAccountId });
    if (candidate.status !== 'candidate_requires_uniqueness_review') continue;
    if (ids.has(movement.id) || hashes.has(movement.importHash)) {
      return { status: 'duplicate_candidate_input', eligibleForBankWrite: false };
    }
    ids.add(movement.id);
    hashes.add(movement.importHash);
    eligible.push(candidate);
  }
  if (!eligible.length) return { status: 'unverified_candidate', eligibleForBankWrite: false };
  if (eligible.length > 1) return { status: 'ambiguous_candidates', movementIds: [...ids].sort(), eligibleForBankWrite: false };
  return eligible[0];
}
