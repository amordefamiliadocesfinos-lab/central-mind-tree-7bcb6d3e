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
const validDay = value => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

function validCompletedPayout(payout) {
  return payout && nonempty(payout.payoutId) && nonempty(payout.officialSource) &&
    payout.withdrawalStatus === 'completed' &&
    validDay(payout.withdrawalCreatedOn) && validDay(payout.withdrawalCompletedOn) &&
    payout.withdrawalCreatedOn <= payout.withdrawalCompletedOn &&
    Number.isSafeInteger(payout.netAmountCents) && payout.netAmountCents > 0;
}

/**
 * Review a complete local-calendar-day wallet extract. This recognizes the simple
 * observed pattern of order income swept out by one withdrawal. It is NOT an
 * assertion that Maree exposes explicit payout membership or that the rows
 * belong to a particular bank credit. Mixed transactions require review.
 * Input is a normalized internal evidence contract, not an Open Platform schema.
 */
export function reviewShopeeWalletPayoutComposition({ payout, walletEvidence, expectedChannelAccountId }) {
  const unverified = {status: 'unverified_wallet_composition', eligibleForBankWrite: false};
  if (!validCompletedPayout(payout) || !nonempty(expectedChannelAccountId) ||
      payout.channelAccountId !== expectedChannelAccountId ||
      walletEvidence?.channelAccountId !== expectedChannelAccountId ||
      !nonempty(walletEvidence.officialSource) || walletEvidence.completeDay !== true ||
      walletEvidence.day !== payout.withdrawalCreatedOn ||
      !Array.isArray(walletEvidence.transactions)) return unverified;
  const withdrawals = walletEvidence.transactions.filter(row => row?.kind === 'withdrawal');
  const incomes = walletEvidence.transactions.filter(row => row?.kind === 'order_income');
  if (withdrawals.length !== 1 || incomes.length === 0 ||
      withdrawals.length + incomes.length !== walletEvidence.transactions.length) return unverified;
  const withdrawal = withdrawals[0];
  if (withdrawal.payoutId !== payout.payoutId ||
      withdrawal.amountCents !== -payout.netAmountCents ||
      withdrawal.balanceAfterCents !== 0 ||
      withdrawal.status !== 'completed' || withdrawal.day !== walletEvidence.day) return unverified;
  const orderSns = new Set();
  let incomeCents = 0;
  for (const income of incomes) {
    if (!nonempty(income.orderSn) || orderSns.has(income.orderSn) ||
        income.status !== 'completed' || income.day !== walletEvidence.day ||
        !Number.isSafeInteger(income.amountCents) || income.amountCents <= 0) return unverified;
    orderSns.add(income.orderSn);
    incomeCents += income.amountCents;
    if (!Number.isSafeInteger(incomeCents)) return unverified;
  }
  if (incomeCents !== payout.netAmountCents) return unverified;
  return {status: 'candidate_requires_membership_review', payoutId: payout.payoutId,
    orderSns: [...orderSns].sort(), incomeCents, eligibleForBankWrite: false};
}

/** Read-only candidate review. No write authority, even on an exact match. */
export function reviewShopeePayoutBankCandidate({ payout, movement, expectedChannelAccountId }) {
  if (!validCompletedPayout(payout) || !movement || !nonempty(expectedChannelAccountId) ||
      payout.channelAccountId !== expectedChannelAccountId ||
      !nonempty(payout.financialAccountId) || !validDay(movement.movementDate) ||
      payout.financialAccountId !== movement.accountId || !nonempty(movement.id) ||
      // An imported credit may be unassigned, but one assigned to another shop cannot be a candidate.
      (movement.entryChannelAccountId != null && movement.entryChannelAccountId !== expectedChannelAccountId) ||
      movement.entryType !== 'receber' || movement.entryLifecycleStatus !== 'active' ||
      movement.importSource !== 'extrato_arquivo' || !validHash(movement.importHash) ||
      !nonempty(movement.importedAt) || !Number.isFinite(Date.parse(movement.importedAt)) ||
      (movement.importExternalId != null && !nonempty(movement.importExternalId)) ||
      !Number.isSafeInteger(movement.amountCents) ||
      payout.netAmountCents !== movement.amountCents) {
    return { status: 'unverified_candidate', eligibleForBankWrite: false };
  }
  return {
    status: 'candidate_requires_uniqueness_review',
    payoutId: payout.payoutId, movementId: movement.id,
    // Bank posting, wallet withdrawal creation and provider completion are distinct.
    withdrawalCreatedOn: payout.withdrawalCreatedOn,
    withdrawalCompletedOn: payout.withdrawalCompletedOn,
    bankPostingOn: movement.movementDate,
    bankDateRelation: movement.movementDate >= payout.withdrawalCreatedOn &&
      movement.movementDate <= payout.withdrawalCompletedOn
      ? 'within_withdrawal_window' : 'outside_window_requires_review',
    bankIdentityKind: movement.importExternalId ? 'canonical_hash_with_external_id' : 'canonical_hash_only',
    eligibleForBankWrite: false,
    requires: ['official_payout_and_transfer_reference', 'verified_payout_membership',
      'unique_payout_id_per_channel_account', 'unique_bank_import_identity',
      'verified_destination_and_credit', 'verified_bank_posting_date', 'human_approval'],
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
