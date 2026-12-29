export const SALES_CHANNELS = [
  { value: 'whatsapp', label: 'WhatsApp / venda direta' },
  { value: 'shopee', label: 'Shopee' },
  { value: 'mercado_livre', label: 'Mercado Livre' },
  { value: 'atacado', label: 'Grandes clientes / atacado' },
  { value: 'outros', label: 'Outros' },
] as const;

export const salesChannelLabel = (value?: string | null) =>
  SALES_CHANNELS.find(channel => channel.value === value)?.label || value || 'Não informado';

export const channelNeedsAccount = (value?: string | null) =>
  value === 'shopee' || value === 'mercado_livre';

// Canonical order origins already persisted by Operations. Keep this
// independent from the older CRM/editor SALES_CHANNELS (which also contains
// customer segments). Grouping is managerial only; it does not rewrite codes.
export const CANONICAL_ORDER_CHANNELS=['shopee','mercado_livre','whatsapp','direto','ecommerce','marketplace'] as const;
export type CanonicalOrderChannel=typeof CANONICAL_ORDER_CHANNELS[number];
export const ORDER_CHANNEL_LABEL:Record<CanonicalOrderChannel,string>={shopee:'Shopee',mercado_livre:'Mercado Livre',whatsapp:'WhatsApp',direto:'Venda direta',ecommerce:'E-commerce',marketplace:'Marketplace não especificado'};
export type SalesChannelFamily='shopee'|'mercado_livre'|'direct'|'others';
export const ORDER_CHANNEL_FAMILY:Record<CanonicalOrderChannel,SalesChannelFamily>={shopee:'shopee',mercado_livre:'mercado_livre',whatsapp:'direct',direto:'direct',ecommerce:'others',marketplace:'others'};
export const salesChannelFamily=(origin:CanonicalOrderChannel)=>ORDER_CHANNEL_FAMILY[origin];
export const isCanonicalOrderChannel=(origin:string):origin is CanonicalOrderChannel=>(CANONICAL_ORDER_CHANNELS as readonly string[]).includes(origin);

// Manual sale entry points share the same origin vocabulary, without offering
// integration-owned Shopee as a manually typed channel. ML requires the existing
// Operations account/identity workflow. Social acquisition is not a new sale channel.
export const CRM_MANUAL_ORDER_ORIGINS=['direto','whatsapp','ecommerce','marketplace'] as const satisfies readonly CanonicalOrderChannel[];
export const OPERATIONS_MANUAL_ORDER_ORIGINS=['direto','whatsapp','mercado_livre','ecommerce','marketplace'] as const satisfies readonly CanonicalOrderChannel[];
