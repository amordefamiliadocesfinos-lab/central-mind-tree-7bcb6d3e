import { scopeBusinessQuery } from '@/lib/financial/businessContext';
import { supabase } from '@/integrations/supabase/client';
import { confirmedUnifiedReceipt, type PaymentReadback } from '@/lib/financial/paymentReadback';
import { moneyCents } from '@/lib/financial/manualMoney';
import { isOperationalDestination,getOperationalDestinationLabel } from '@/lib/orders/operationalDestination';
import { ORDER_OPERATIONAL_STATUS } from '@/lib/orders/operationalStatus';
import { resolveUnconfiguredSpecialCondition } from '@/lib/operations/commercialPricing';
import { explicitInternalOrderReferences,requestedOrderFacts,isFreightPreparationQuestion,isPaymentMethodsQuestion } from './commercialFulfillmentIntent';
import type { CrmKnowledgeFetcher } from './knowledgeContext';

type Money=number|string|null;
export type CommercialOrder={id:string;contact_id:string|null;internal_order_number:string|null;channel:string|null;deleted_at:string|null;status:string|null;operational_status:string|null;operational_destination:string|null;delivery_date:string|null;payment_status:string|null;payment_method:string|null;financial_account_id:string|null;total_value:Money;shipping_amount:Money;discount_amount:Money};
type Movement={entry_id:string;account_id:string|null;value:number|string;movement_date:string};
export type OrderFactReader={order:(contactId:string,reference:string)=>Promise<CommercialOrder[]>;receivables:(contactId:string,orderId:string)=>Promise<PaymentReadback[]>;movements:(entryId:string)=>Promise<Movement[]>};
export type FulfillmentSuggestion={reply:string|null;reason:string};
const no=(reason:string):FulfillmentSuggestion=>({reply:null,reason});
const norm=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
const money=(n:Money)=>n===null?null:moneyCents(n);
const brl=(n:number)=>'R$ '+(n/100).toFixed(2).replace('.',',');
const date=(s:string|null)=>s&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s?s.split('-').reverse().join('/'):null;

/** Read one exact internal reference, within the current contact, not a recent-order guess. */
export async function prepareExistingOrderFacts(contactId:string,question:string,reader:OrderFactReader):Promise<FulfillmentSuggestion>{
  const refs=explicitInternalOrderReferences(question),facts=requestedOrderFacts(question);
  if(refs.length!==1)return {reply:'Pode me informar o número do pedido (PED-...)? Assim consigo conferir os dados corretos.',reason:'Pedido não identificado de forma única; não reutilizar o último pedido por inferência.'};
  if(!contactId||!facts.length)return no('Pedido ou necessidade não identificados.');
  try{
    const rows=await reader.order(contactId,refs[0]);
    if(rows.length!==1)return no('Não foi localizado um único pedido correspondente neste contato.');
    const o=rows[0];
    if(o.contact_id!==contactId||o.internal_order_number!==refs[0]||o.deleted_at||!['whatsapp','direto'].includes(o.channel??''))return no('Pedido fora da identidade ou canal direto consultado.');
    if(o.status==='cancelado'||o.operational_status==='cancelled')return no('Pedido cancelado; conferir histórico e eventual devolução no Financeiro.');
    const lines:string[]=[],details:string[]=[];
    for(const fact of facts){
      if(fact==='payment'){
        // Same receipt contract already used by unified sales. Multiple/partial
        // receipts need finance reconciliation; never turn a flag into proof.
        const entries=await reader.receivables(contactId,o.id);
        const e=entries.length===1?entries[0]:null;
        const total=money(o.total_value);
        const confirmed=e&&total!==null&&total>0&&o.payment_status==='pago'&&o.financial_account_id
          ? confirmedUnifiedReceipt(e,await reader.movements(e.id),{entryId:e.id,contactId,orderId:o.id,accountId:o.financial_account_id,value:total/100})
          :null;
        if(confirmed){
          lines.push('O recebimento deste pedido consta integralmente registrado no Financeiro.');
          details.push('Recebível e movimento vinculados, valor integral e status do pedido coerentes (contrato de leitura da venda unificada); não é confirmação bancária independente.');
        }else{
          lines.push('Vou conferir a situação do pagamento com o Financeiro antes de confirmar o recebimento.');
          details.push('Status registrado no pedido: '+(o.payment_status??'não informado')+'; recebimento integral não comprovado pelo contrato de leitura.');
        }
      }else if(fact==='freight'||fact==='discount'){
        const amount=money(fact==='freight'?o.shipping_amount:o.discount_amount);
        const label=fact==='freight'?'frete':'desconto';
        if(amount===null){lines.push('Vou conferir o '+label+' registrado neste pedido.');details.push(label+' sem valor confiável.');}
        else {lines.push('O '+label+' registrado neste pedido é de '+brl(amount)+'.');details.push(label+' histórico do pedido, não cotação nova nem condição permanente.');}
      }else if(fact==='delivery'||fact==='status'){
        const destination=isOperationalDestination(o.operational_destination)?getOperationalDestinationLabel(o.operational_destination):null;
        const scheduled=date(o.delivery_date);
        const op=o.operational_status&&Object.prototype.hasOwnProperty.call(ORDER_OPERATIONAL_STATUS,o.operational_status)?ORDER_OPERATIONAL_STATUS[o.operational_status as keyof typeof ORDER_OPERATIONAL_STATUS].label:null;
        if(op&&!lines.some(l=>l.startsWith('Situação operacional:')))lines.push('Situação operacional: '+op.toLowerCase()+'.');
        if(fact==='delivery'){
          if(destination)lines.push('Modalidade registrada: '+destination.toLowerCase()+'.');
          if(scheduled)lines.push('Data registrada para entrega: '+scheduled+'. Preciso conferir se permanece válida.');
          else lines.push('Vou conferir a previsão de entrega com a operação.');
        }
        if(fact==='status'&&!op)lines.push('Vou conferir a situação operacional do pedido.');
        details.push('Estado/destino/data registrados no pedido; finalização da separação não comprova entrega ao cliente.');
      }
    }
    return {reply:lines.length?'Sobre o pedido '+refs[0]+': '+lines.join(' '):null,reason:details.join(' ')};
  }catch{return no('Não foi possível consultar integralmente os fatos oficiais deste pedido. Conferir a fonte antes de responder.');}
}

const db=supabase as any;
async function completeRows<T>(query:any):Promise<T[]>{
  const {data,error,count}=await query.limit(1000);
  if(error||!Array.isArray(data)||count!==data.length)throw Error('Leitura incompleta');
  return data as T[];
}
export async function lookupExistingOrderFacts(contactId:string,question:string):Promise<FulfillmentSuggestion>{
  return prepareExistingOrderFacts(contactId,question,{
    order:async(id,ref)=>{
      const {data:role,error}=await db.rpc('current_app_user_role');
      if(error||!['Administrador','VENDA','LIDER PRODUÇÃO'].includes(role))throw Error('Visibilidade do pedido indisponível');
      return completeRows<CommercialOrder>(db.from('orders').select('id,contact_id,internal_order_number,channel,deleted_at,status,operational_status,operational_destination,delivery_date,payment_status,payment_method,financial_account_id,total_value,shipping_amount,discount_amount',{count:'exact'}).eq('contact_id',id).eq('internal_order_number',ref).is('deleted_at',null).in('channel',['whatsapp','direto']));
    },
    receivables:(id,orderId)=>completeRows<PaymentReadback>(scopeBusinessQuery(db.from('financial_entries').select('id,type,lifecycle_status,value,value_paid,payment_date,contact_id,order_id',{count:'exact'})).eq('contact_id',id).eq('order_id',orderId).eq('type','receber').eq('lifecycle_status','active')),
    movements:entryId=>completeRows<Movement>(scopeBusinessQuery(db.from('financial_movements').select('entry_id,account_id,value,movement_date',{count:'exact'})).eq('entry_id',entryId)),
  });
}
export function specialConditionGuidance():string{
  const condition=resolveUnconfiguredSpecialCondition();
  return condition.kind==='not_configured'?'Não há condição especial individual confirmada por esta fonte. Preserve eventual proposta negociada e confira a aprovação comercial; não reutilize desconto de pedido anterior.':'Confira a condição comercial vigente.';
}
/** Explicit stable commercial policies. Only the identity of each official
 * FAQ is mapped here; its content remains in the active knowledge base.
 * No terms, discount, price, ETA, payment confirmation or credential inferred.
 */
const policyText=(s:string)=>norm(s).replace(/[?!.,]+$/,'').replace(/\s+/g,' ').trim();
const commercialPolicies=[
  {category:'Comercial',question:'Tem pedido mínimo?',match:/^(?:tem|existe|ha|voces tem) (?:um )?pedido minimo$|^qual (?:e )?o pedido minimo$/},
  {category:'Comercial',question:'Com quanto tempo de antecedência devo fazer o pedido para um evento?',match:/^com quanto tempo de antecedencia (?:devo|preciso) fazer o pedido para (?:um )?evento$|^qual (?:e )?a antecedencia recomendada para eventos?$/},
  {category:'Entrega',question:'Como faço para saber o valor do frete?',match:/^como (?:faco para saber|faco para calcular|calcular) o (?:valor do )?frete$|^quais dados (?:precisam|sao necessarios) para calcular o frete$/},
  {category:'Entrega',question:'Posso mandar um Uber buscar meu pedido?',match:/^posso (?:mandar|chamar|enviar) (?:um )?uber (?:buscar|retirar) (?:o|meu) pedido$/},
  {category:'Entrega',question:'Quais são as formas de entrega?',match:/^quais (?:sao )?(?:as )?(?:formas|opcoes) de entrega$/},
  {category:'Pagamento',question:'Quais são as formas de pagamento?',match:/^quais (?:sao )?(?:as )?(?:formas|meios|opcoes) de pagamento$|^como (?:posso|podemos) pagar$/},
  {category:'Retirada',question:'Onde posso retirar meu pedido?',match:/^onde (?:posso|podemos) retirar (?:o|meu) pedido$|^qual (?:e )?o endereco (?:da fabrica|de retirada)$/},
  {category:'Revenda',question:'Por quanto posso revender os produtos?',match:/^por quanto (?:posso|podemos) revender (?:os )?produtos$|^qual (?:e )?a margem de referencia para revenda$/},
] as const;

export async function lookupStableCommercialPolicies(messages:readonly string[],platformId:string|null,fetcher:CrmKnowledgeFetcher):Promise<FulfillmentSuggestion|null>{
  const clauses=messages.flatMap(m=>m.split(/(?<=[?!])\s+|\r?\n/)).map(policyText).filter(Boolean);
  const greeting=/^(?:(?:oi|ola)[ ,]+)?(?:bom dia|boa tarde|boa noite)$|^(?:oi|ola)$/;
  const questions=clauses.filter(c=>!greeting.test(c));
  if(!questions.length||questions.length>4)return null;
  const requested=questions.map(c=>commercialPolicies.find(p=>p.match.test(c)));
  if(requested.some(p=>!p))return null;
  try{
    const items=await fetcher(platformId);
    const answers:string[]=[],references:string[]=[];
    for(const policy of [...new Set(requested)]){
      if(!policy)continue;
      const matches=items.filter(i=>(!i.platformId||i.platformId===platformId)&&norm(i.category)===norm(policy.category)&&policyText(i.question)===policyText(policy.question));
      if(matches.length!==1||!matches[0].answer.trim())return no('Orientação comercial oficial ausente ou ambígua. Confira todas as políticas solicitadas; nenhuma resposta parcial foi preparada.');
      answers.push(matches[0].answer.trim());
      references.push(policy.category+' / '+policy.question);
    }
    return {reply:answers.join('\n\n'),reason:'Políticas gerais consultadas na base oficial ativa: '+references.join('; ')+'. Não confirmam desconto, margem garantida, crédito, prazo de entrega, recebimento, estoque ou cotação individual.'};
  }catch{return no('Não foi possível consultar as políticas comerciais oficiais; nenhuma condição foi presumida.');}
}

/** Stable instructions only, selected from the existing active official FAQ. */
export async function lookupCommercialInstructions(question:string,platformId:string|null,fetcher:CrmKnowledgeFetcher):Promise<FulfillmentSuggestion|null>{
  const freight=isFreightPreparationQuestion(question),payment=isPaymentMethodsQuestion(question);
  if(!freight&&!payment)return null;
  try{
    const items=await fetcher(platformId);
    const matches=items.filter(i=>(!i.platformId||i.platformId===platformId)&&(
      freight?norm(i.category)==='entrega'&&isFreightPreparationQuestion(i.question):
      norm(i.category)==='pagamento'&&isPaymentMethodsQuestion(i.question)));
    if(matches.length!==1||!matches[0].answer.trim())return no('Orientação comercial oficial ausente ou ambígua.');
    return {reply:matches[0].answer.trim(),reason:freight?'Procedimento de preparação de frete da base oficial, sem cotação ou prazo.':'Formas de pagamento da base oficial, sem confirmar recebimento ou criar link.'};
  }catch{return no('Não foi possível consultar a orientação comercial oficial.');}
}
