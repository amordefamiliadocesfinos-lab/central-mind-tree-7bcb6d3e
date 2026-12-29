// FIN-RC01-E3: one read-only projection over existing order receipts and movements.
import {storedMoneyCents as cents} from './manualMoney.ts';
import {CANONICAL_ORDER_CHANNELS,ORDER_CHANNEL_LABEL,isCanonicalOrderChannel,channelNeedsAccount,type CanonicalOrderChannel} from '../salesChannels.ts';
export const CHANNELS=CANONICAL_ORDER_CHANNELS;
export type Channel=CanonicalOrderChannel;
export const CHANNEL_LABEL=ORDER_CHANNEL_LABEL;
type Money=string|number|null;
type MLFinance={release_state?:string;reported_release_date?:string|null;mp_report_net?:Money;product_gross?:Money;actual_release_date?:string;actual_credit_amount?:Money;actual_reference_id?:string;actual_bank_account?:string;existing_movement_id?:string|null};
type MLMeta={schema?:string;mp_operation_id?:string;mp_report_order_id?:string;financial?:MLFinance};
export type ChannelReceipt={id:string;order_id:string;parent_entry_id:string|null;channel_account_id:string|null;platform_id:string|null;sales_channel:string|null;value:Money;value_paid:Money;value_supplier_credit:Money;value_historical_settlement:Money;due_date:string;payment_date:string|null;is_conciliated:boolean;import_source:string|null;import_external_id:string|null;order:{id:string;channel:string;channel_account_id:string|null;internal_order_number:string|null;order_number:string|null;status:string;operational_status:string|null;deleted_at:string|null;total_value:Money;ml:MLMeta|null}|null};
export type ChannelShop={id:string;name:string;is_active?:boolean;platform_id:string;platform:{id:string;name:string;group_type:string}|null};
export type ChannelMove={id:string;entry_id:string;account_id:string|null;movement_date:string;value:Money;import_source:string|null;import_hash:string|null;import_external_id:string|null;account:{name:string;type:string}|null};
export type MovementIdentity=Pick<ChannelMove,'id'|'account_id'|'import_external_id'|'import_hash'>;
export type ChannelException={entryId:string;orderId:string;orderNumber:string;channel:Channel;shopId:string|null;recordedPaymentDate:string|null;dueDate:string|null;kind:'identity'|'precision'|'balance'|'link'|'duplicate';reason:string};
export type ChannelRow={id:string;orderId:string;orderNumber:string;channel:Channel;shopId:string|null;shopName:string;dueDate:string;forecastDate:string;registered:number;open:number;paid:number;historical:number;gross:number|null;netForecast:number|null;operation:string|null;received:number|null;reconciled:number|null;creditDate:string|null;reviewDate:string|null;timingDays:number|null;creditKind:'statement'|'compensated'|'registered'|'allocation'|null;state:'open'|'forecast'|'received'|'conciliated'|'review'|'historic';reason:string;movements:{id:string;date:string;cents:number;accountId:string;accountName:string}[]};
const day=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const sum=(xs:number[])=>{const n=xs.reduce((s,x)=>s+x,0);if(!Number.isSafeInteger(n))throw Error('Total fora da precisão suportada.');return n;};
const id=(v:unknown):v is string=>typeof v==='string'&&v.trim()===v&&v.length>0;
const isChannel=isCanonicalOrderChannel;
const isRetail=(c:Channel)=>c==='whatsapp'||c==='direto';
// Identity is a persisted FK, not editable platform/account display text.
const marketplaceScope=(e:ChannelReceipt,s:ChannelShop|undefined)=>!!s?.platform&&s.platform.group_type==='marketplace'&&s.platform.id===s.platform_id&&e.platform_id===s.platform_id&&e.channel_account_id===s.id&&e.order?.channel_account_id===s.id;
const approvedML=(m:MLMeta|null)=>m&&typeof m.schema==='string'&&m.schema.startsWith('fin_op_marketplace_')&&id(m.mp_report_order_id)&&id(m.mp_operation_id)&&m.financial?m:null;

export function buildChannelReceivables(receipts:ChannelReceipt[],shops:ChannelShop[],moves:ChannelMove[],identities:MovementIdentity[],linkedEntries:Set<string>,documentedShopee:Map<string,{movementId:string;cents:number;bankDate:string;shopId:string}>,today:string){
 if(!day(today))throw Error('Data inválida.');
 const results:ChannelRow[]=[],exceptions:ChannelException[]=[];
 const shopMap=new Map(shops.map(s=>[s.id,s])),byOrder=new Map<string,ChannelReceipt[]>(),byEntry=new Map<string,ChannelMove[]>(),identityMap=new Map<string,MovementIdentity>();
 const opOrders=new Map<string,Set<string>>();
 const platformChannels=new Map<string,Set<Channel>>(),channelPlatforms=new Map<Channel,Set<string>>();
 for(const e of receipts){const channel=e.order?.channel,s=e.channel_account_id?shopMap.get(e.channel_account_id):undefined;if(!channel||!isChannel(channel)||!channelNeedsAccount(channel)||e.sales_channel!==channel||!marketplaceScope(e,s)||!s)continue;const pc=platformChannels.get(s.platform_id)??new Set<Channel>();pc.add(channel);platformChannels.set(s.platform_id,pc);const cp=channelPlatforms.get(channel)??new Set<string>();cp.add(s.platform_id);channelPlatforms.set(channel,cp);}
 const canonicalPlatforms=Object.fromEntries([...channelPlatforms].flatMap(([channel,ids])=>ids.size===1&&platformChannels.get([...ids][0])?.size===1?[[channel,[...ids][0]]]:[])) as Partial<Record<Channel,string>>;
 for(const e of receipts){if(e.order_id)byOrder.set(e.order_id,[...(byOrder.get(e.order_id)??[]),e]);const m=approvedML(e.order?.ml??null);if(e.order?.channel==='mercado_livre'&&m?.mp_operation_id){const set=opOrders.get(m.mp_operation_id)??new Set<string>();set.add(e.order_id);opOrders.set(m.mp_operation_id,set);}}
 for(const m of moves)byEntry.set(m.entry_id,[...(byEntry.get(m.entry_id)??[]),m]);
 for(const m of identities){const prior=identityMap.get(m.id);if(prior&&(prior.account_id!==m.account_id||prior.import_external_id!==m.import_external_id||prior.import_hash!==m.import_hash))throw Error('Identidade do movimento alterada durante consulta.');identityMap.set(m.id,m);}
 const hashCount=new Map<string,number>(),extCount=new Map<string,number>();
 const key=(a:string|null,v:string)=>JSON.stringify([a,v]);
 for(const m of identityMap.values()){if(m.import_hash)hashCount.set(key(m.account_id,m.import_hash),(hashCount.get(key(m.account_id,m.import_hash))??0)+1);if(m.import_external_id)extCount.set(key(m.account_id,m.import_external_id),(extCount.get(key(m.account_id,m.import_external_id))??0)+1);}
 const uniqueMovement=(m:ChannelMove)=>{
  const i=identityMap.get(m.id);
  return !!i&&i.account_id===m.account_id&&i.import_hash===m.import_hash&&i.import_external_id===m.import_external_id&&
   (!m.import_hash||hashCount.get(key(m.account_id,m.import_hash))===1)&&(!m.import_external_id||extCount.get(key(m.account_id,m.import_external_id))===1);
 };
 const seen=new Set<string>();
 for(const e of receipts){
  const o=e.order;if(!o||!isChannel(o.channel))continue;
  const channel=o.channel,shop=e.channel_account_id?shopMap.get(e.channel_account_id):undefined;
  if(channel==='shopee'&&e.import_source!=='fin_rc01_c_shopee_new_order')continue;
  if(o.deleted_at||['cancelado','cancelled','devolvido','refunded'].includes(o.status)||o.operational_status==='cancelled')continue;
  const bad=(kind:ChannelException['kind'],reason:string)=>exceptions.push({entryId:e.id,orderId:o.id,orderNumber:o.internal_order_number??o.order_number??o.id,channel,shopId:o.channel_account_id,recordedPaymentDate:day(e.payment_date)?e.payment_date:null,dueDate:day(e.due_date)?e.due_date:null,kind,reason});
  if(seen.has(e.id)){bad('duplicate','Recebível duplicado');continue;}seen.add(e.id);
  const all=byOrder.get(e.order_id)??[];
  const installment=all.length===1||isRetail(channel)&&all.some(x=>!x.parent_entry_id)&&all.every(x=>x.id===all.find(y=>!y.parent_entry_id)?.id||x.parent_entry_id===all.find(y=>!y.parent_entry_id)?.id);
  if((!isRetail(channel)&&e.sales_channel!==channel)||(isRetail(channel)&&e.sales_channel!==null&&e.sales_channel!==channel)){bad('identity',`Origem do pedido: ${CHANNEL_LABEL[channel]}; classificação financeira: ${e.sales_channel??'não informada'}`);continue;}
  if((['ecommerce','marketplace'].includes(channel)&&shop&&platformChannels.has(shop.platform_id))||o.id!==e.order_id||o.channel_account_id!==e.channel_account_id||(channelNeedsAccount(channel)&&(!marketplaceScope(e,shop)||canonicalPlatforms[channel]!==shop?.platform_id))){bad('identity','Identidade do pedido, loja ou plataforma incompatível');continue;}
  if(!installment||linkedEntries.has(e.id)||!day(e.due_date)){bad('link','Parcelas, vínculo financeiro ou vencimento a revisar');continue;}
  const values=[cents(e.value),cents(e.value_paid),cents(e.value_supplier_credit??0),cents(e.value_historical_settlement??0)];
  if(values.some(v=>v===null)){bad('precision','Valor gravado com precisão incompatível com centavos; não arredondado');continue;}
  const [registered,paid,credit,historical]=values as number[],open=registered-paid-credit-historical;
  if(registered<=0||open<0){bad('balance','Saldo inconsistente');continue;}
  const m=channel==='mercado_livre'?approvedML(o.ml):null,f=m?.financial;
  const op=m?.mp_operation_id??null,uniqueOp=!!op&&opOrders.get(op)?.size===1;
  const reportKnown=uniqueOp&&['forecast_not_bank_confirmed','confirmed_by_existing_statement','bank_confirmed','bank_confirmed_after_adjustments'].includes(f?.release_state??'');
  const forecast=channel==='mercado_livre'&&reportKnown&&day(f?.reported_release_date)&&f?.mp_report_net!=null?cents(f.mp_report_net):null;
  const forecastDate=channel==='mercado_livre'&&uniqueOp&&day(f?.reported_release_date)?f.reported_release_date:e.due_date;
  const gross=channel==='mercado_livre'&&uniqueOp?cents(f?.product_gross):cents(o.total_value);
  const row:ChannelRow={id:e.id,orderId:o.id,orderNumber:o.internal_order_number??o.order_number??o.id,channel,shopId:e.channel_account_id,shopName:shop?.name??(isRetail(channel)?'Canal direto':'Loja não identificada'),dueDate:e.due_date,forecastDate,registered,open,paid,historical,gross,netForecast:forecast,operation:uniqueOp?op:null,received:null,reconciled:null,creditDate:null,reviewDate:day(e.payment_date)&&e.payment_date<=today?e.payment_date:null,timingDays:null,creditKind:null,state:'open',reason:'Saldo registrado no Painel',movements:[]};
  if(historical>0){row.state='historic';row.reason='Quitação histórica administrativa, sem novo caixa';results.push(row);continue;}
  if(channel==='mercado_livre'){row.state=forecast!==null?'forecast':'open';row.reason=forecast!==null?'Líquido e data informados no relatório; não prova liberação':'Sem relatório líquido identificado';if(op&&!uniqueOp){row.state='review';row.reason='Operação repetida em pedidos; não atribuir crédito';}}
  const ms=byEntry.get(e.id)??[];
  // A data de baixa cadastrada NÃO comprova crédito. Serve apenas para organizar a revisão histórica.
  // Um movimento inválido, sem data ou posterior ao recorte impede esconder uma exceção atual.
  if(ms.length)row.reviewDate=ms.every(x=>day(x.movement_date)&&x.movement_date<=today)?[row.reviewDate,...ms.map(x=>x.movement_date)].filter((x):x is string=>!!x).sort().at(-1)!:null;
  if(paid>0||ms.length){
   const amounts=ms.map(x=>cents(x.value));
   const valid=ms.length>0&&new Set(ms.map(x=>x.id)).size===ms.length&&ms.every((x,i)=>id(x.account_id)&&!!x.account&&['banco','caixa'].includes(x.account.type)&&day(x.movement_date)&&x.movement_date<=today&&amounts[i]!==null&&amounts[i]!>0&&uniqueMovement(x))&&sum(amounts.filter((x):x is number=>x!==null))===paid;
   if(!valid){row.state='review';row.reason=ms.length?'Baixa e movimentos não demonstram o mesmo valor/identidade':'Baixa cadastrada sem movimento financeiro vinculado';results.push(row);continue;}
   row.movements=ms.map((x,i)=>({id:x.id,date:x.movement_date,cents:amounts[i]!,accountId:x.account_id!,accountName:x.account!.name}));
   row.received=paid;row.creditDate=ms.map(x=>x.movement_date).sort().at(-1)!;
   row.creditKind='registered';row.state='received';row.reason='Pagamento registrado e movimentos vinculados';
   if(channel==='mercado_livre'){
    const x=ms[0],actual=cents(f?.actual_credit_amount),report=cents(f?.mp_report_net);
    const evidence=uniqueOp&&ms.length===1&&x.account?.type==='banco'&&x.import_external_id===op&&
      (f?.actual_reference_id==null||f.actual_reference_id===op)&&(f?.actual_bank_account==null||f.actual_bank_account===x.account.name)&&
      (f?.actual_release_date==null||f.actual_release_date===x.movement_date)&&(f?.existing_movement_id==null||f.existing_movement_id===x.id)&&
      (e.import_external_id==null||e.import_external_id===op)&&(actual??report)===paid&&
      ['confirmed_by_existing_statement','bank_confirmed','bank_confirmed_after_adjustments'].includes(f?.release_state??'');
    if(evidence&&x.import_source==='extrato_arquivo')row.creditKind='statement';
    else if(evidence&&x.import_source==='conciliacao_manual_compensada_mp'&&f?.release_state==='bank_confirmed_after_adjustments')row.creditKind='compensated';
    else {row.state='review';row.reason='Crédito registrado; operação/extrato não confirmado de forma única';}
   } else if(channel==='shopee'){
    const a=documentedShopee.get(e.id),x=ms[0];
    if(a&&ms.length===1&&a.movementId===x.id&&a.cents===paid&&a.bankDate===x.movement_date&&a.shopId===row.shopId&&x.account?.type==='banco'&&x.import_source==='fin_rc01_existing_payout_allocation')row.creditKind='allocation';
    else {row.state='review';row.reason='Crédito registrado; conferir jornada específica Shopee';}
   }else if(ms.every(x=>x.account?.type==='banco'&&x.import_source==='extrato_arquivo'&&!!(x.import_hash||x.import_external_id)))row.creditKind='statement';
   if(row.state!=='review'&&e.is_conciliated&&open===0&&day(e.payment_date)&&e.payment_date===row.creditDate&&credit===0){
    row.reconciled=paid;row.state='conciliated';row.reason=row.creditKind==='compensated'?'Conciliação compensada registrada; não é crédito adicional':row.creditKind==='statement'?'Crédito do extrato vinculado e conciliado':'Baixa e conciliação registradas';
    if(channel==='mercado_livre'&&reportKnown&&day(f?.reported_release_date))row.timingDays=(Date.parse(row.creditDate)-Date.parse(f.reported_release_date))/86400000;
   }else if(e.is_conciliated&&row.state!=='review'){row.state='review';row.reason='Conciliação sinalizada, mas baixa/data não fecham integralmente';}
  }
  results.push(row);
 }
 return {rows:results,exceptions,canonicalPlatforms};
}
// Revisões sem data ou com saldo aberto permanecem acionáveis. Baixas antigas sem prova
// continuam visíveis em fila separada, sem virar dívida, crédito ou quitação administrativa.
export function isReviewOutsidePeriod(r:ChannelRow,from:string){return r.state==='review'&&r.open===0&&r.paid>0&&!!r.reviewDate&&r.reviewDate<from;}
export function isReviewInPeriod(r:ChannelRow,today:string,until:string,from:string){return r.state==='review'&&!isReviewOutsidePeriod(r,from)&&(r.open>0&&r.forecastDate<=until||r.creditDate!==null&&r.creditDate>=from&&r.creditDate<=today||r.paid>0&&!r.creditDate);}
export function summarizeChannelRows(rows:ChannelRow[],today:string,until:string,from:string,bank:string){
 const active=rows.filter(r=>r.state!=='historic'),open=active.filter(r=>r.open>0&&r.forecastDate<=until);
 const period=active.filter(r=>r.state!=='review').flatMap(r=>r.movements.filter(m=>m.date>=from&&m.date<=today&&(!bank||m.accountId===bank)).map(m=>({r,m})));
 const reconciled=period.filter(({r})=>r.reconciled!==null);
 const net=open.filter(r=>r.netForecast!==null&&r.open===r.registered&&r.paid===0&&r.state!=='review');
 const receivedRows=new Set(period.map(x=>x.r.orderId));
 return {open:sum(open.map(r=>r.open)),openOrders:new Set(open.map(r=>r.orderId)).size,overdue:sum(open.filter(r=>r.forecastDate<today).map(r=>r.open)),net:net.length?sum(net.map(r=>r.netForecast!)):null,covered:net.length,received:sum(period.map(x=>x.m.cents)),receivedOrders:receivedRows.size,reconciled:sum(reconciled.map(x=>x.m.cents)),statement:sum(reconciled.filter(x=>x.r.creditKind==='statement').map(x=>x.m.cents)),compensated:sum(reconciled.filter(x=>x.r.creditKind==='compensated').map(x=>x.m.cents)),historic:rows.filter(r=>r.state==='historic').length,review:new Set(active.filter(r=>isReviewInPeriod(r,today,until,from)).map(r=>r.orderId)).size,reviewOutside:new Set(active.filter(r=>isReviewOutsidePeriod(r,from)).map(r=>r.orderId)).size};
}
