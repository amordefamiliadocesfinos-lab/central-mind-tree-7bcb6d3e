import { isCanonicalOrderChannel, salesChannelFamily, type SalesChannelFamily } from '../salesChannels.ts';
import { remainingPrincipal, type CreditBalance } from './supplierCredit.ts';

export const channelTitles = {
  shopee: 'Shopee',
  mercado_livre: 'Mercado Livre',
  direct: 'Vendas diretas',
  others: 'Outros canais',
  all: 'Comparar canais',
} as const;
export type ChannelSelection = keyof typeof channelTitles;
export const businessTabs = [
  'dashboard',
  'receber',
  'pagar',
  'contas',
  'canais',
  'fluxo',
  'gestao',
  'notas',
  'contatos',
  'categorias',
  'mais',
] as const;
export type BusinessTab = (typeof businessTabs)[number];

export function businessView(params: URLSearchParams) {
  const tab = params.get('tab') as BusinessTab;
  const channel = params.get('canal') as ChannelSelection;
  return {
    tab: businessTabs.includes(tab) ? tab : ('dashboard' as const),
    channel: Object.hasOwn(channelTitles, channel) ? channel : ('shopee' as const),
  };
}

export function businessDestination(current: URLSearchParams, tab: BusinessTab, channel?: ChannelSelection) {
  const next = new URLSearchParams(current);
  next.delete('painel');
  if (tab === 'dashboard') next.delete('tab');
  else next.set('tab', tab);
  if (tab === 'canais') next.set('canal', channel ?? 'shopee');
  else next.delete('canal');
  return next;
}

type ChannelEntry = CreditBalance & {
  type: string;
  sales_channel?: string | null;
  lifecycle_status?: string | null;
};
type Bucket = SalesChannelFamily | 'unassigned';

// This is the distribution of the open ledger only. Never infer a shop or
// reclassify unrecognised ledger codes as an official Operations origin.
export function openByChannel(entries: readonly ChannelEntry[]) {
  const groups = new Map<Bucket, number>();
  for (const entry of entries) {
    if (entry.type !== 'receber' || entry.lifecycle_status === 'cancelled') continue;
    const open = remainingPrincipal(entry);
    if (!Number.isFinite(open)) return null;
    if (open <= 0) continue;
    const code = entry.sales_channel ?? '';
    const family = isCanonicalOrderChannel(code) ? salesChannelFamily(code) : 'unassigned';
    groups.set(family, (groups.get(family) ?? 0) + open);
  }
  return Array.from(groups, ([family, open]) => ({ family, open })).sort((a, b) => b.open - a.open);
}
