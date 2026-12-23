import {formatCurrency} from '@/lib/utils';
import {summarizeEscrowAccounting} from '@/lib/financial/shopeeEscrowAccounting';
import type {ShopeeEscrowScreenObservation} from '@/lib/financial/shopeeEscrowScreen';
const money=(v:number|null)=>v===null?'Não informado':formatCurrency(v/100);
const groups=[{key:'base',title:'Bases do pedido (não somar)'},{key:'promo',title:'Descontos, vouchers e subsídios'},{key:'fees',title:'Comissão e serviços do canal'},{key:'shipping',title:'Frete e logística'},{key:'adjustments',title:'Ajustes e escrow'}] as const;
export function ShopeeEscrowAccountingDetail({observations,expected}:{observations:ShopeeEscrowScreenObservation[];expected:number}){
 const rows=summarizeEscrowAccounting(observations.map(o=>o.accountingObservationsCents));
 const coverage=observations.filter(o=>!!o.accountingObservationsCents&&Object.keys(o.accountingObservationsCents).length>0).length;
 if(!coverage)return <p className="text-xs text-muted-foreground">Detalhamento financeiro oficial ainda não disponível neste retorno. Escrow informado não é prova da composição das deduções.</p>;
 const top=['net_commission_fee','net_service_fee','voucher_from_shopee','voucher_from_seller','final_shipping_fee','seller_product_rebate_amount'] as const;
 return <section className="space-y-2 rounded-lg border p-3" aria-label="Composição financeira oficial Shopee">
  <div><h5 className="font-semibold text-sm">Composição financeira oficial</h5><p className="text-xs text-muted-foreground">{coverage}/{expected} pedidos com algum campo detalhado. Totais por campo apenas quando informado. A mesma base pode aparecer em mais de um campo de desconto; comissão/serviço brutos, líquidos e compensações não são cumulativos.</p></div>
  <div className="grid grid-cols-2 md:grid-cols-3 gap-2">{top.map(key=>{const row=rows.find(r=>r.key===key)!;return <div key={key} className="rounded border p-2"><p className="text-xs text-muted-foreground">{row.label}</p><strong>{money(row.value)}</strong><p className="text-xs">{row.count}/{expected} pedidos</p></div>})}</div>
  {groups.map(g=><details key={g.key} className="rounded border p-2"><summary className="cursor-pointer text-sm font-medium">{g.title}</summary><div className="overflow-x-auto"><table className="w-full text-xs"><thead><tr><th className="text-left p-1">Campo oficial</th><th className="text-right p-1">Valor</th><th className="text-right p-1">Cobertura</th></tr></thead><tbody>{rows.filter(r=>r.group===g.key).map(r=><tr key={r.key} className="border-t"><td className="p-1">{r.label}</td><td className="p-1 text-right">{money(r.value)}</td><td className="p-1 text-right">{r.count}/{expected}</td></tr>)}</tbody></table></div></details>)}
  <p className="text-xs text-muted-foreground">Não reconstruímos o escrow por soma presumida. Os valores são observações oficiais de natureza diferente, não taxas duplicadas, faturas ou movimentos de caixa.</p>
 </section>;
}
