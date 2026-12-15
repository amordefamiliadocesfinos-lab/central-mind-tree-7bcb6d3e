import { prepareExistingOrderFacts,lookupCommercialInstructions,lookupStableCommercialPolicies,specialConditionGuidance,type CommercialOrder,type OrderFactReader } from './commercialFulfillmentContext';
import { getUnsupportedCrmLiveDataRequirement as route } from './dynamicLiveData';
import { describeCurrentCrmConditionEvidence, describeCurrentCrmFreightInputs } from './recentCommercialReference';
import { suggestCrmReplyFromContext } from './aiReplySuggestion';
import type { CrmAiContext } from './aiContext';
import type { PaymentReadback } from '@/lib/financial/paymentReadback';
function assert(x:unknown,m:string):asserts x{if(!x)throw Error('CRM fulfillment: '+m)}
const q='O pagamento do pedido PED-12345 foi confirmado?';
let o:CommercialOrder={id:'o',contact_id:'c',internal_order_number:'PED-12345',channel:'whatsapp',deleted_at:null,status:'pendente',operational_status:'finalized',operational_destination:'transportadora',delivery_date:'2026-12-15',payment_status:'pago',payment_method:'pix',financial_account_id:'a',total_value:100,shipping_amount:15,discount_amount:5};
let entries:PaymentReadback[]=[{id:'e',type:'receber',lifecycle_status:'active',value:100,value_paid:100,payment_date:'2026-12-11',contact_id:'c',order_id:'o'}];
let calls=0;
const reader:OrderFactReader={order:async(c,ref)=>{calls++;assert(c==='c'&&ref==='PED-12345','exact scope');return [o]},receivables:async()=>entries,movements:async()=>[{entry_id:'e',account_id:'a',value:100,movement_date:'2026-12-11'}]};
const ctx=(text:string)=>({generatedAt:'2026-12-11T12:00:00Z',contact:{id:'c',name:'Synthetic',relationshipType:'cliente',optOut:false},conversation:{id:'conv',state:'em_atendimento',status:'open',needsReply:true,platformId:null},messages:[{direction:'inbound',sender:'customer',content:text,createdAt:'2026-12-11T12:00:00Z'}],history:[],lastResult:null,lastResultAt:null,nextAction:null,tasks:[],purchases:{paidOrdersCount:0,lifetimeValue:null,lastOrders:[]},tags:[],campaign:null,catalogs:{results:[],nextActions:[]},limits:{messages:15,historyEvents:8,tasks:3,orders:3}} as unknown as CrmAiContext);
async function run(){
 assert(route(q)?.kind==='current_order','payment current order route');
 const options={orderFactsLookup:(id:string,text:string)=>prepareExistingOrderFacts(id,text,reader),invoke:async()=>{throw Error('no model for commercial fact')},knowledgeFetcher:async()=>[]};
 let result=await suggestCrmReplyFromContext(ctx(q),options);
 assert(result.reply?.includes('integralmente registrado')&&Number(calls)===1,'receipt and movement verified');
 entries=[{...entries[0],value_paid:25}];
 result=await suggestCrmReplyFromContext(ctx(q),options);
 assert(result.reply?.includes('conferir a situação')&&!result.reply.includes('integralmente registrado'),'partial not confirmed');
 entries=[];
 result=await suggestCrmReplyFromContext(ctx(q),options);
 assert(result.reply?.includes('conferir a situação'),'paid flag alone not proof');

 // CRM19: explicit same-conversation order link feeds the existing live reader.
 const linkedCtx=(question:string)=>({...ctx(question),lastResult:{code:'CRM-RES-021',label:'Pedido confirmado',description:''},lastResultAt:'2026-12-10T12:00:00Z',linkedOrderReference:{orderId:'o',number:'PED-12345',resultAt:'2026-12-10T12:00:00Z'}});
 const liveLinked=await suggestCrmReplyFromContext(linkedCtx('Como está esse pedido?'),options);
 assert(liveLinked.reply?.includes('PED-12345')&&liveLinked.reason.includes('Resultado canônico desta conversa'),'linked question reuses verified order without asking the number again');
 const livePayment=await suggestCrmReplyFromContext(linkedCtx('O pagamento desse pedido foi confirmado?'.replace('desse','de esse')),options);
 assert(livePayment.reason.includes('Resultado canônico desta conversa')&&!livePayment.reply?.includes('integralmente registrado'),'order link alone does not prove receipt');
 const unlinked=await suggestCrmReplyFromContext({...linkedCtx('Como está esse pedido?'),linkedOrderReference:undefined},options);
 assert(unlinked.reply?.includes('número do pedido'),'missing link asks the number');
 const stale=await suggestCrmReplyFromContext({...linkedCtx('Como está esse pedido?'),lastResultAt:'2026-10-01T12:00:00Z',linkedOrderReference:{orderId:'o',number:'PED-12345',resultAt:'2026-10-01T12:00:00Z'}},options);
 assert(stale.reply?.includes('número do pedido'),'stale reference not used');
 const ambiguous=await suggestCrmReplyFromContext(linkedCtx('Como está esse pedido e o outro pedido?'),options);
 assert(ambiguous.reply?.includes('número do pedido'),'multiple orders require clarification');
 let usedQuestion='';
 const other=await suggestCrmReplyFromContext(linkedCtx('Como está esse pedido PED-98765?'),{...options,orderFactsLookup:async(_id,text)=>{usedQuestion=text;return {reply:null,reason:'Outra referência'}}});
 assert(usedQuestion.includes('PED-98765')&&!usedQuestion.includes('PED-12345')&&!other.reason.includes('Resultado canônico desta conversa'),'explicit customer number wins');
 const noLinked=await suggestCrmReplyFromContext(linkedCtx('Como está esse pedido?'),{...options,decision:{shouldReply:false,reason:'Sem resposta'} as any});
 assert(noLinked.reply===null,'canonical no-reply retained');
 const previous=calls;
 result=await suggestCrmReplyFromContext(ctx('Meu pagamento foi confirmado?'),options);
 assert(result.reply?.includes('número do pedido')&&calls===previous,'no guessed latest order');
 assert((await prepareExistingOrderFacts('c',q+' PED-12346',reader)).reply?.includes('número do pedido'),'ambiguous reference');
 const shipping=await suggestCrmReplyFromContext(ctx('Qual o frete registrado no pedido PED-12345?'),options);
 assert(shipping.reply?.includes('R$ 15,00')&&shipping.reason.includes('não cotação nova'),'historical charged freight not new quote');
 o={...o,shipping_amount:null};
 assert((await prepareExistingOrderFacts('c','Qual o frete do pedido PED-12345?',reader)).reply?.includes('conferir'),'null not free shipping');
 const delivery=await suggestCrmReplyFromContext(ctx('Qual o prazo de entrega do pedido PED-12345?'),options);
 assert(delivery.reply?.includes('15/12/2026')&&delivery.reply.includes('permanece válida')&&delivery.reason.includes('não comprova entrega'),'scheduled date is not delivery proof');
 const discount=await suggestCrmReplyFromContext(ctx('Qual o desconto aplicado no pedido PED-12345?'),options);
 assert(discount.reply?.includes('R$ 5,00')&&discount.reason.includes('não cotação nova'),'historical discount only');
 o={...o,contact_id:'other'};
 assert((await prepareExistingOrderFacts('c',q,reader)).reply===null,'cross-contact rejected');
 o={...o,contact_id:'c',status:'cancelado'};
 assert((await prepareExistingOrderFacts('c',q,reader)).reply===null,'canceled order no payment confirmation');
 assert((await prepareExistingOrderFacts('c',q,{...reader,order:async()=>{throw Error('offline')}})).reply===null,'failed read no invented facts');
 assert(specialConditionGuidance().includes('não reutilize desconto'),'no permanent special condition inferred');
 const faq=[{id:'f',category:'Entrega',question:'Como faço para saber o valor do frete?',answer:'Informe produtos, quantidades e CEP.',keywords:[],platformId:null},{id:'p',category:'Pagamento',question:'Quais são as formas de pagamento?',answer:'Aceitamos Pix e cartão via link.',keywords:[],platformId:null}];
 const fetcher=async()=>faq;
 const prep=await suggestCrmReplyFromContext(ctx('Como faço para saber o valor do frete?'),{...options,knowledgeFetcher:fetcher});
 assert(prep.reply==='Informe produtos, quantidades e CEP.','freight process from existing FAQ');
 faq[0].answer='Informe produtos, quantidades, apresentação e CEP.';
 assert((await lookupCommercialInstructions(faq[0].question,null,fetcher))?.reply===faq[0].answer,'updated guidance read live');
 assert((await suggestCrmReplyFromContext(ctx('Quais são as formas de pagamento?'),{...options,knowledgeFetcher:fetcher})).reply===faq[1].answer,'payment methods from official FAQ');
 assert((await suggestCrmReplyFromContext(ctx('Quanto custa o frete?'),options)).reply===null,'no quote invented');
 assert((await suggestCrmReplyFromContext(ctx(q+' Quanto custa 100 trufas?'),options)).reply===null,'mixed order and new price not swallowed');
 assert(route('Posso parcelar em 3 vezes sem juros?')?.kind==='current_payment_terms','installments need live approval');
 assert((await suggestCrmReplyFromContext(ctx('Posso parcelar em 3 vezes sem juros?'),options)).reply===null,'no invented credit terms');
 assert((await suggestCrmReplyFromContext(ctx(q+' Posso parcelar?'),options)).reply===null,'mixed payment confirmation and new credit not swallowed');
 assert((await suggestCrmReplyFromContext(ctx('Tem 100 trufas 30g disponíveis? Posso parcelar?'),{...options,availabilityLookup:async()=>{throw Error('no isolated stock response')}})).reply===null,'stock and credit preserved');
 const combined=await suggestCrmReplyFromContext(ctx('Qual o valor de 100 trufas 30g e quais são as formas de pagamento?'),{...options,priceLookup:async()=> 'Trufa 30g: referência oficial',knowledgeFetcher:fetcher});
 assert(combined.reply?.includes('referência oficial')&&combined.reply.includes(faq[1].answer),'price plus payment methods preserved');
 assert((await suggestCrmReplyFromContext(ctx(q),{...options,decision:{shouldReply:false,reason:'Sem resposta'} as any})).reply===null,'operator decision');

 // Contextual follow-up: preserve the already communicated total, not a new quote.
 assert(route('Esse valor parcela?')?.kind==='current_payment_terms','natural installment question routes to terms, not new price');
 assert(route('A embalagem é individual, certo?\nEsse valor parcela?')?.kind==='current_payment_terms','combined needs recognized across messages');
 assert(route('A parcela chegou')===null,'noun mention does not establish a request for terms');
 const mixedContext=ctx('Esse valor parcela?');
 const msg=(direction:'inbound'|'outbound',content:string)=>({direction,sender:direction==='inbound'?'customer':'agent',content,createdAt:'2026-12-11T12:00:00Z'});
 mixedContext.messages=[msg('outbound','R$ 240,00 total informado.'),msg('inbound','A embalagem é individual, certo?'),msg('inbound','Esse valor parcela?')];
 const contextualOptions={...options,priceLookup:async()=>{throw Error('must not recalculate')},knowledgeFetcher:async()=>{throw Error('must not use payment methods as terms')}};
 const composed=await suggestCrmReplyFromContext(mixedContext,contextualOptions);
 assert(composed.reply?.includes('confirmar se a embalagem é individual')&&composed.reply.includes('valor já informado')&&!composed.reply.includes('240')&&composed.reason.includes('Não recalcular'),'acknowledge both needs; no promise or new quote');
 const justTerms=await suggestCrmReplyFromContext({...mixedContext,messages:[mixedContext.messages[0],mixedContext.messages[2]]},contextualOptions);
 assert(justTerms.reply?.includes('valor já informado')&&!justTerms.reply.includes('embalagem'),'single terms question does not add another need');
 assert((await suggestCrmReplyFromContext(ctx('Esse valor parcela?'),contextualOptions)).reply===null,'no prior quote: do not infer total');
 assert((await suggestCrmReplyFromContext({...mixedContext,messages:[...mixedContext.messages,msg('inbound','Qual o frete?')]},contextualOptions)).reply===null,'third unresolved dynamic need not omitted');
 assert((await suggestCrmReplyFromContext({...mixedContext,contact:{...mixedContext.contact,relationshipType:'fornecedor'}},contextualOptions)).reply===null,'supplier context not treated as sale');
 assert((await suggestCrmReplyFromContext(mixedContext,{...contextualOptions,decision:{shouldReply:false,reason:'Sem resposta'} as any})).reply===null,'operator decision preserved');
 // A06: stable policies are selected by exact official identity, not generic FAQ overlap.
 const policies=[
   {id:'min',category:'Comercial',question:'Tem pedido mínimo?',answer:'Não temos pedido mínimo.',keywords:[],platformId:null},
   {id:'event',category:'Comercial',question:'Com quanto tempo de antecedência devo fazer o pedido para um evento?',answer:'Recomendamos 10 a 15 dias de antecedência.',keywords:[],platformId:null},
   {id:'uber',category:'Entrega',question:'Posso mandar um Uber buscar meu pedido?',answer:'O cliente pode solicitar a retirada por aplicativo.',keywords:[],platformId:null},
   {id:'delivery',category:'Entrega',question:'Quais são as formas de entrega?',answer:'Transportadora ou retirada.',keywords:[],platformId:null},
   {id:'pickup',category:'Retirada',question:'Onde posso retirar meu pedido?',answer:'Retirada na fábrica.',keywords:[],platformId:null},
   {id:'resale',category:'Revenda',question:'Por quanto posso revender os produtos?',answer:'Referência de acréscimo de 100%; valor final a definir pelo revendedor.',keywords:[],platformId:null},
   ...faq,
 ];
 let policyReads=0;
 const policyFetcher=async()=>{policyReads++;return policies;};
 const local={...options,localOnly:true,knowledgeFetcher:policyFetcher};
 const combinedPolicies=await suggestCrmReplyFromContext(ctx('Bom dia\nTem pedido mínimo?\nComo posso pagar?'),local);
 assert(combinedPolicies.reply?.includes(policies[0].answer)&&combinedPolicies.reply.includes(faq[1].answer)&&combinedPolicies.reason.includes('Políticas gerais')&&policyReads===1,'complete recognized block recovers both approved policies without model');
 for(const item of policies){
   const policy=await lookupStableCommercialPolicies([item.question],null,policyFetcher);
   assert(policy?.reply===item.answer,'exact official source: '+item.question);
 }
 const absent=await lookupStableCommercialPolicies(['Tem pedido mínimo?','Como posso pagar?'],null,async()=>[policies[0]]);
 assert(absent?.reply===null&&absent.reason.includes('nenhuma resposta parcial'),'missing source blocks complete set');
 assert((await lookupStableCommercialPolicies(['Tem pedido mínimo?'],null,async()=>[policies[0],{...policies[0],id:'dup'}]))?.reply===null,'duplicate source not silently selected');
 assert((await lookupStableCommercialPolicies(['Tem pedido mínimo?'],null,async()=>[{...policies[0],platformId:'other'}]))?.reply===null,'other platform excluded');
 assert((await lookupStableCommercialPolicies(['Tem pedido mínimo?'],null,async()=>{throw Error('offline')}))?.reply===null,'source failure no assumed policy');
 for(const question of ['Tem pedido mínimo e desconto?','Posso parcelar em 3 vezes?','Quanto custa o frete?','O pagamento foi confirmado?','Tem pedido mínimo? Qual o preço das trufas?']){
   assert(await lookupStableCommercialPolicies([question],null,policyFetcher)===null,'dynamic or unknown request not answered by static policy');
 }
 assert(await lookupStableCommercialPolicies(['Tem pedido mínimo?','Posso parcelar?'],null,policyFetcher)===null,'mixed live-data need excluded from new route');
 const unsafePolicy=await suggestCrmReplyFromContext(ctx('Como posso pagar?'),{...local,knowledgeFetcher:async()=>[{...faq[1],answer:'Pix chave 12345678901'}]});
 assert(unsafePolicy.reply===null,'credential guard preserved');
 const noPolicy=await suggestCrmReplyFromContext(ctx('Tem pedido mínimo?'),{...local,decision:{shouldReply:false,reason:'Sem resposta'} as any});
 assert(noPolicy.reply===null,'operator decision remains sovereign');
 // A06.2: prior conditions are internal references, not approved commitments.
 const turn=(previous:string,question:string)=>[
   {...msg('outbound',previous),createdAt:'2026-12-10T12:00:00Z'},
   msg('inbound',question)
 ];
 const conditionCases=[
   ['current_discount','Desconto: 5%','Mantém o desconto?','5%'],
   ['current_payment_terms','Parcelamento: 3x sem juros','Mantém o parcelamento?','3x sem juros'],
   ['current_freight','Frete: R$ 35,00','Esse frete ainda é válido?','35,00'],
   ['current_delivery_eta','Prazo de entrega: 3 dias úteis','O prazo de entrega continua o mesmo?','3 dias uteis'],
 ] as const;
 for(const [kind,previous,question,value] of conditionCases){
   const messages=turn(previous,question);
   const evidence=describeCurrentCrmConditionEvidence(messages,kind);
   assert(evidence?.includes(value)&&evidence.includes('não comprova vigência'),'prior condition is review evidence only: '+kind);
   const localCondition=await suggestCrmReplyFromContext({...ctx(question),messages},local);
   assert(localCondition.reply===null&&localCondition.reason.includes(value)&&localCondition.reason.includes('Referência interna'),'local route preserves prior condition without offering it: '+kind);
   assert(describeCurrentCrmConditionEvidence([{...messages[0],createdAt:'2026-10-01T12:00:00Z'},messages[1]],kind)===null,'stale reference not used');
   assert(describeCurrentCrmConditionEvidence([{...messages[0],sender:'system'},messages[1]],kind)===null,'non-operator reference not used');
   assert(describeCurrentCrmConditionEvidence([{...messages[0],content:previous+'\n'+previous},messages[1]],kind)===null,'duplicate reference not chosen');
   assert(describeCurrentCrmConditionEvidence([...messages,msg('inbound','Qual o valor?')],kind)===null,'mixed block not simplified');
 }
 assert(describeCurrentCrmConditionEvidence(turn('Desconto: 5%\nDesconsidera esse desconto','Mantém o desconto?'),'current_discount')===null,'withdrawn condition not reused');
 const noReference=await suggestCrmReplyFromContext(ctx('Mantém o desconto?'),local);
 assert(noReference.reply===null&&!noReference.reason.includes('Referência interna'),'no previous statement does not imply discount');
 const freightMessages=[msg('inbound','Quanto custa o frete?'),msg('inbound','Produto: Biscoito para alfajor\nQuantidade: 2 caixas\nCEP: 94000-000')];
 const freightEvidence=describeCurrentCrmFreightInputs(freightMessages);
 assert(freightEvidence?.includes('produto, quantidade, CEP')&&freightEvidence.includes('campos explícitos: apresentação')&&!freightEvidence.includes('94000'),'preparation recognizes provided fields without repeating location');
 const freightLocal=await suggestCrmReplyFromContext({...ctx('Quanto custa o frete?'),messages:freightMessages},local);
 assert(freightLocal.reply===null&&freightLocal.reason.includes('Preparação de frete')&&freightLocal.reason.includes('Nenhuma cotação'),'no freight quote without live source');
 const conflict=describeCurrentCrmFreightInputs([...freightMessages,msg('inbound','CEP: 95000-000')]);
 assert(conflict?.includes('Informações divergentes: CEP'),'conflicting destination must be verified');
 assert(describeCurrentCrmFreightInputs([...freightMessages,msg('inbound','E o desconto?')])===null,'mixed freight and discount preserved');
 assert(describeCurrentCrmFreightInputs([msg('inbound','CEP: 94000-000'),msg('outbound','Certo'),msg('inbound','Quanto custa o frete?')])===null,'older CEP not reused by inference');
 const localNoAction=await suggestCrmReplyFromContext({...ctx('Mantém o desconto?'),messages:turn('Desconto: 5%','Mantém o desconto?')},{...local,decision:{shouldReply:false,reason:'Sem resposta'} as any});
 assert(localNoAction.reply===null&&!localNoAction.reason.includes('Referência interna'),'no-action decision remains sovereign');
 console.log('commercialFulfillmentContext.test: OK');
}
run();
