// Select a contextual consultation, never calculate charges or authorize an
// external read. The existing Finance screen/route enforce permissions,
// feature flags and the canonical account mapping when the user consults.
type OrderIdentity = {
  id: string;
  channel: string;
  channel_account_id?: string | null;
};

export function contextualShopeeEscrowOrderId(
  displayed: OrderIdentity,
  canonical: OrderIdentity | null | undefined,
): string | null {
  if (!canonical || displayed.channel !== 'shopee' || canonical.channel !== 'shopee' ||
    !displayed.id || displayed.id !== canonical.id || !displayed.channel_account_id ||
    displayed.channel_account_id !== canonical.channel_account_id) return null;
  return canonical.id;
}
