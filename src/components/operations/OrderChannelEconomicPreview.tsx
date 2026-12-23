import {useState} from 'react';
import {Input} from '@/components/ui/input';
import {calculateMercadoLivreAdapterScenario} from '@/lib/economic-engine/mercadoLivreAdapter';
import {composeEconomicResult} from '@/lib/economic-engine/composer';
import type {Order} from '@/hooks/useOrders';
import {useOrderChannelEvidence} from '@/hooks/useOrderChannelEvidence';
import {formatCurrency} from '@/lib/utils';
import {ShopeeEscrowEvidencePanel} from '@/components/financial/ShopeeEscrowEvidencePanel';
import {contextualShopeeEscrowOrderId} from '@/lib/operations/orderChannelPreview';
const money=(n:number|null|undefined)=>n==null?'Pendente':formatCurrency(n);
function MercadoLivreEstimate({order}:{order:Order}){
 const [basis,setBasis]=useState(''),[pct,setPct]=useState(''),[fixed,setFixed]=useState(''),[source,setSource]=useState('');
 const details=order.operational_destination_details as {mercado_livre_pdf?:{financial_state?:string}}|null;
 const nominal=details?.mercado_livre_pdf?.financial_state==='nominal_catalog_price_pending_marketplace_report';
 const a=calculateMercadoLivreAdapterScenario({orderId:order.id,channelAccountId:order.channel_account_id??null,nominalOrderValue:nominal,feeBasis:basis,commissionPct:pct,fixedFeePerOrder:fixed,sourceNote:source});
 const result=composeEconomicResult({components:a.components}).blocks.B5;
 return <div className="space-y-2 rounded border p-2">
 <strong>Mercado Livre — previsão parcial B5</strong>
 <p className="text-xs text-muted-foreground">Base do pedido: {money(order.total_value)}{nominal?' (valor nominal do catálogo; relatório comercial pendente)':''}. Não assumir que esse total é a base de comissão. Preencha a base aplicável e os parâmetros de seu cenário.</p>
 <label className="block">Base da tarifa (R$)<Input type="number" min={0} step="any" value={basis} onChange={e=>setBasis(e.target.value)} placeholder="Não definida"/></label>
 <div className="grid grid-cols-2 gap-2"><label>Comissão (%)<Input type="number" min={0} max={100} step="any" value={pct} onChange={e=>setPct(e.target.value)} placeholder="Pendente"/></label>
 <label>Tarifa fixa total (R$)<Input type="number" min={0} step="any" value={fixed} onChange={e=>setFixed(e.target.value)} placeholder="Pendente"/></label></div>
 <label className="block">Origem da premissa / hipótese<Input value={source} onChange={e=>setSource(e.target.value)} placeholder="Ex.: hipótese manual, simulador da conta" maxLength={300}/></label>
 <p>Tarifa de venda estimada: {money(a.scenario.commission)} · Tarifa fixa estimada: {money(a.scenario.fixedFee)}</p>
 <p><strong>Subtotal B5 estimado: {result.countedComponentIds.length?money(result.knownNetAmount):'Pendente'}</strong></p>
 {a.meta.warnings.map(w=><p key={w} className="text-xs text-muted-foreground">{w}</p>)}
 <p className="text-xs text-muted-foreground">Não há tabela de tarifas ML ativa no motor. Zero informado é somente hipótese do cenário. Não grava custos ou altera o pedido.</p>
 </div>;
}
export function OrderChannelEconomicPreview({order}:{order:Order}){
 const {data,loading,error}=useOrderChannelEvidence(order.id);
 const e=data?.evidence;
 const escrowOrderId=!loading&&!error?contextualShopeeEscrowOrderId(order,data?.order):null;
 return <section className="rounded border p-3 space-y-2 text-sm">
 <h4 className="font-semibold">B5 — Canal e evidências de liquidação</h4>
 <p>Canal: {order.channel} · {order.channel_account_id?'Conta identificada':'Conta não identificada'}</p>
 <p>Valor no pedido: {money(order.total_value)} · Desconto cadastral: {money(order.discount_amount)}</p>
 <p className="text-xs text-muted-foreground">Desconto cadastral não identifica financiador e não é descontado novamente. A previsão Shopee permanece no Motor Shopee V2.</p>
 {loading?<p>Consultando evidências…</p>:error?<p role="alert" className="text-destructive">{error}</p>:e&&<>
 {e.settlement?<div className="rounded border p-2"><strong>Liquidação registrada</strong><p>Bruto: {money(e.settlement.gross)} · Deduções agregadas: {money(e.settlement.deductions)} · Líquido: {money(e.settlement.net)}</p><p className="text-xs">Origem: {e.settlement.id}</p>{!e.settlement.grossMatchesOrder&&<p className="text-amber-700">Base bruta difere do pedido: não comparar margem ou repasse automaticamente.</p>}</div>:<p>Sem liquidação de marketplace única com identidade e alocação conferidas.</p>}
 {e.documentary&&<div className="rounded border p-2"><strong>Relatório de venda Mercado Livre — evidência documental</strong><p>Bruto dos produtos: {money(e.documentary.gross)}</p><p>Tarifa de venda (B5): {money(e.documentary.saleFee)}</p><p>Frete declarado: {money(e.documentary.shippingFee)} · Receita de frete declarada: {money(e.documentary.shippingRevenue)}</p><p>Líquido ML: {money(e.documentary.net)} · Líquido MP: {money(e.documentary.paymentReportNet)}</p>{e.documentary.netDivergence!==0&&<p className="text-amber-700">Divergência entre relatórios: {money(e.documentary.netDivergence)}</p>}<p className="text-xs text-muted-foreground">Valores de metadados financeiros com referência aos arquivos originais, não leitura nova dos relatórios. Frete documental não somado ao B4 FIN-F17.</p></div>}
 <p><strong>Subtotal documental B5: {money(e.b5Subtotal)}</strong></p><p className="text-xs text-muted-foreground">Cobertura parcial. Deduções agregadas não equivalem a comissão; não somar aos custos B4/B6 ou à previsão. Sem comprovação de campanhas, financiador, taxas adicionais ou caixa integral.</p>
 </>}
 {/* Reuse the existing Finance evidence panel. It only requests the official
     channel when clicked; escrow stays separate from the B5 subtotal above. */}
 {escrowOrderId&&<ShopeeEscrowEvidencePanel key={escrowOrderId+':'+order.channel_account_id} orderId={escrowOrderId}/>}
 {['direto','whatsapp'].includes(order.channel)&&<p className="text-xs text-muted-foreground">Venda direta: não se presumem taxas ou liquidação de marketplace. Custos e recebimentos devem ser comprovados pelas fontes próprias do canal.</p>}
 {order.channel==='mercado_livre'&&<MercadoLivreEstimate key={order.id} order={order}/>}
 </section>;
}
