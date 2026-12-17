import type {Order} from '@/hooks/useOrders';
import {useOrderChannelEvidence} from '@/hooks/useOrderChannelEvidence';
import {formatCurrency} from '@/lib/utils';
const money=(n:number|null|undefined)=>n==null?'Pendente':formatCurrency(n);
export function OrderChannelEconomicPreview({order}:{order:Order}){
 const {data,loading,error}=useOrderChannelEvidence(order.id);
 const e=data?.evidence;
 return <section className="rounded border p-3 space-y-2 text-sm">
 <h4 className="font-semibold">B5 — Canal e evidências de liquidação</h4>
 <p>Canal: {order.channel} · {order.channel_account_id?'Conta identificada':'Conta não identificada'}</p>
 <p>Valor no pedido: {money(order.total_value)} · Desconto cadastral: {money(order.discount_amount)}</p>
 <p className="text-xs text-muted-foreground">Desconto cadastral não identifica financiador e não é descontado novamente. A previsão Shopee permanece no Motor Shopee V2.</p>
 {loading?<p>Consultando evidências…</p>:error?<p role="alert" className="text-destructive">{error}</p>:e&&<>
 {e.settlement?<div className="rounded border p-2"><strong>Liquidação registrada</strong><p>Bruto: {money(e.settlement.gross)} · Deduções agregadas: {money(e.settlement.deductions)} · Líquido: {money(e.settlement.net)}</p><p className="text-xs">Origem: {e.settlement.id}</p>{!e.settlement.grossMatchesOrder&&<p className="text-amber-700">Base bruta difere do pedido: não comparar margem ou repasse automaticamente.</p>}</div>:<p>Sem liquidação única com identidade e alocação conferidas.</p>}
 {e.documentary&&<div className="rounded border p-2"><strong>Relatório de venda Mercado Livre — evidência documental</strong><p>Bruto dos produtos: {money(e.documentary.gross)}</p><p>Tarifa de venda (B5): {money(e.documentary.saleFee)}</p><p>Frete declarado: {money(e.documentary.shippingFee)} · Receita de frete declarada: {money(e.documentary.shippingRevenue)}</p><p>Líquido ML: {money(e.documentary.net)} · Líquido MP: {money(e.documentary.paymentReportNet)}</p>{e.documentary.netDivergence!==0&&<p className="text-amber-700">Divergência entre relatórios: {money(e.documentary.netDivergence)}</p>}<p className="text-xs text-muted-foreground">Valores de metadados financeiros com referência aos arquivos originais, não leitura nova dos relatórios. Frete documental não somado ao B4 FIN-F17.</p></div>}
 <p><strong>Subtotal documental B5: {money(e.b5Subtotal)}</strong></p><p className="text-xs text-muted-foreground">Cobertura parcial. Deduções agregadas não equivalem a comissão; não somar aos custos B4/B6 ou à previsão. Sem comprovação de campanhas, financiador, taxas adicionais ou caixa integral.</p>
 </>}
 </section>;
}
