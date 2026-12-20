import {useState} from 'react';
import {useOrderLogisticsEvidence} from '@/hooks/useOrderLogisticsEvidence';
import type {Order} from '@/hooks/useOrders';
import {buildB4Components,calculateB4FundingSummary,B4_LOGISTICS_MODES,B4_LOGISTICS_MODE_LABELS,type B4LogisticsMode} from '@/lib/economic-engine/b4';
import {OrderDispatchCostPanel} from './OrderDispatchCostPanel';
import {Input} from '@/components/ui/input';
import {formatCurrency} from '@/lib/utils';
function nonnegative(s:string){const n=Number(s);return s.trim()!==''&&Number.isFinite(n)&&n>=0?n:null;}
export function OrderLogisticsEconomicPreview({order}:{order:Order}){
 const recorded=useOrderLogisticsEvidence(order.id);
 const evidence=recorded.data?.evidence;
 const destination=order.operational_destination;
 const mode=destination&&B4_LOGISTICS_MODES.includes(destination as B4LogisticsMode)?destination as B4LogisticsMode:null;
 const [cost,setCost]=useState(''),[customer,setCustomer]=useState(''),[subsidy,setSubsidy]=useState('');
 const logisticsCost=nonnegative(cost);
 // A recorded pickup is a destination, not automatic proof of cost zero.
 const input={mode:logisticsCost===null&&mode==='retirada_fabrica'?null:mode,logisticsCost,source:logisticsCost===null?'missing' as const:'manual_simulation' as const,orderId:order.id,customerFreightPaid:nonnegative(customer),channelFreightSubsidy:nonnegative(subsidy)};
 const funding=calculateB4FundingSummary(input);
 const components=buildB4Components(input);
 return <section className="rounded border p-3 space-y-2 text-sm">
 <h4 className="font-semibold">B4 — Logística do pedido</h4>
 <p>Destino registrado: {mode?B4_LOGISTICS_MODE_LABELS[mode]:'Não definido'}</p>
 {order.logistics_mode&&<p className="text-xs text-muted-foreground">Modalidade informada: {order.logistics_mode}</p>}
 <p className="text-xs text-muted-foreground">Frete no cadastro do pedido: {order.shipping_amount==null?'Não informado':formatCurrency(order.shipping_amount)}. Não comprova custo, pagamento ou financiador. A simulação abaixo não é somada às tarifas B5, nem gravada no Financeiro.</p>
 <OrderDispatchCostPanel order={order}/>
 <div className="rounded border p-2 space-y-1">
 <strong>Financeiro — evidência logística FIN-F17 (fora da categoria de deslocamento)</strong>
 {recorded.loading?<p>Consultando…</p>:recorded.error?<p role="alert" className="text-destructive">{recorded.error}</p>:!evidence?<p>Sem despesa logística FIN-F17 vinculada ao pedido. Não significa custo zero.</p>:<>
 <p>Obrigações registradas: {evidence.cost===null?'Pendente':formatCurrency(evidence.cost)}</p>
 <p>Baixas registradas: {evidence.paid===null?'Pendente':formatCurrency(evidence.paid)}</p>
 <p>Movimentos vinculados conferidos: {evidence.movementTotal===null?'Pendente':formatCurrency(evidence.movementTotal)}</p>
 <p>{evidence.conciliated??0}/{evidence.ids.length} obrigações conciliadas</p>
 {evidence.issue&&<p className="text-destructive">{evidence.issue}</p>}
 <p className="text-xs text-muted-foreground">Subtotal de despesas vinculadas, não custo integral do B4. Não adicionar à simulação abaixo; não comprova frete cliente ou subsídio.</p>
 {evidence.ids.map(id=><p key={id} className="text-xs text-muted-foreground">Origem: {id}</p>)}</>}
 </div>
 {mode?<><div className="grid gap-2 sm:grid-cols-3">
 <label>Frete / logística simulada (R$)<Input type="number" min={0} step="any" value={cost} onChange={e=>setCost(e.target.value)} placeholder="Pendente"/></label>
 <label>Frete cliente (R$)<Input type="number" min={0} step="any" value={customer} onChange={e=>setCustomer(e.target.value)} placeholder="Pendente"/></label>
 <label>Subsídio canal (R$)<Input type="number" min={0} step="any" value={subsidy} onChange={e=>setSubsidy(e.target.value)} placeholder="Pendente"/></label>
 </div><p>Referência simulada B4: {components[0]?.amount==null?'Pendente':formatCurrency(components[0].amount)}</p><p>Absorção estimada pelo vendedor: {funding.sellerAbsorptionKnown===null?'Pendente':formatCurrency(funding.sellerAbsorptionKnown)}</p></>:<p>Defina o destino no pedido para simular logística.</p>}
 <p className="text-xs text-muted-foreground">Informe zero apenas se explicitamente aplicável ao cenário. Custo efetivo e atribuições financeiras ainda exigem evidência por pedido ou rota.</p>
 </section>;
}
