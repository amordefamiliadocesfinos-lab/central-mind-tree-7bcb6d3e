import { getUnsupportedCrmLiveDataRequirement as route } from './dynamicLiveData';
import { isDynamicCrmKnowledgeQuestion, resolveCrmKnowledgeContext, shouldQueryCrmKnowledge } from './knowledgeContext';
import { getOfficialWhatsappPriceQuote, getOfficialWhatsappBudgetAlternatives, parseCrmBudgetQuestion, parseCrmMixedBudgetQuestion, parseCrmResaleBudgetQuestion, buildCrmQualifiedBudgetReference, getAcceptedCrmProposalReference, findRecentAcceptedCrmProposal, acceptedProposalSalePatch, prepareAcceptedProposalItems, buildAcceptedProposalDraftPatch, reviewAcceptedProposalDraft, type CrmCommercialPriceRow } from './commercialPriceContext';
import { suggestCrmReplyFromContext } from './aiReplySuggestion';
import type { CrmAiContext } from './aiContext';

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error('CRM18 commercial routing: ' + message);
}
const rows: CrmCommercialPriceRow[] = [{
  name:'TRUFA ARTESANAL 30G', is_active:true, deleted_at:null,
  attributes:{crm_direct_whatsapp_price_table:{
    version:1, channel:'whatsapp_direto', unit:'unit',
    approved_on:'2026-11-04',valid_from:'2026-11-04',valid_until:null,
    prices:[
      {level:'varejo',min_qty:1,max_qty:20,price_brl:1.4},
      {level:'atacado_1',min_qty:21,max_qty:200,price_brl:1.3},
      {level:'atacado_2',min_qty:201,max_qty:500,price_brl:1.25},
      {level:'atacado_3',min_qty:501,max_qty:1000,price_brl:1.2},
      {level:'atacado_4',min_qty:1001,max_qty:2000,price_brl:1.15},
      {level:'atacado_5',min_qty:2001,max_qty:null,price_brl:1.1},
    ],
  }},
}];
const incoming=(content:string)=>({id:'synthetic-in',direction:'inbound',content,createdAt:'2026-12-11T12:00:00Z'});
const outgoing=(content:string)=>({...incoming(content),direction:'outbound',id:'synthetic-out'});
function context(messages:ReturnType<typeof incoming>[], relationshipType='cliente'):CrmAiContext {
  return {
    generatedAt:'2026-12-11T12:00:00Z',
    contact:{id:'synthetic-contact',name:'Synthetic',relationshipType,optOut:false},
    conversation:{id:'synthetic-conversation',state:'em_atendimento',status:'open',needsReply:true,platformId:null},
    messages,history:[],lastResult:null,lastResultAt:null,nextAction:null,tasks:[],
    purchases:{paidOrdersCount:0,lifetimeValue:null,lastOrders:[]},tags:[],campaign:null,
    catalogs:{results:[],nextActions:[]},limits:{messages:15,historyEvents:8,tasks:3,orders:3},
  } as unknown as CrmAiContext;
}
async function run(){
  let quotes=0;
  let faqCalls=0;
  let gatewayCalls=0;
  const options={
    priceLookup:async (message:string)=>{quotes++;return getOfficialWhatsappPriceQuote(rows,message,'2026-12-11')},
    knowledgeFetcher:async()=>{faqCalls++;return []},
    availabilityLookup:async()=>null,
    catalogLookup:async()=>null,
    invoke:async()=>{gatewayCalls++;throw Error('no live gateway in synthetic test')},
  };
  for(const expression of ['Quanto custa','Quanto sai','Quanto fica','Quanto ficaria','Quanto custaria','Quanto sairia']){
    const question=expression+' 100 trufas 30g?';
    assert(route(question)?.kind==='current_price',question+' uses official-price route');
    assert(isDynamicCrmKnowledgeQuestion(question)&&!shouldQueryCrmKnowledge(question),question+' is not a static FAQ');
    const r=await suggestCrmReplyFromContext(context([incoming(question)]),options);
    assert(r.reply?.includes('R$ 1,30 por unidade')&&r.reply.includes('100 unidades')&&r.reply.includes('confirmação da disponibilidade'),question+' uses real tier resolver and caveat');
  }
  assert(quotes===6&&faqCalls===0&&gatewayCalls===0,'all six variants use table without FAQ/model');
  const before=quotes;
  const blocked=await suggestCrmReplyFromContext(context([incoming('Quanto fica 100 trufas 30g?')]),{...options,priceLookup:async()=>null});
  assert(blocked.reply===null&&gatewayCalls===0,'missing table abstains');
  for(const [question,kind] of [
    ['Quanto fica o frete?','current_freight'],
    ['Quanto ficaria o prazo de entrega?','current_delivery_eta'],
    ['Quanto custa com desconto?','current_discount'],
    ['Vocês têm trufas disponíveis?','current_stock'],
  ] as const){
    assert(route(question)?.kind===kind,question+' preserves source precedence');
    assert((await suggestCrmReplyFromContext(context([incoming(question)]),options)).reply===null,question+' does not quote unsupported fact');
  }
  for(const messages of [
    [incoming('Qual o frete?'),incoming('Quanto fica 100 trufas 30g?')],
    [incoming('Quanto ficaria 100 trufas 30g?'),incoming('Tem disponíveis?')],
    [incoming('Quais sabores de trufa e quanto ficaria?'),incoming('Tem pronta entrega?')],
    [incoming('Quanto fica 100 trufas 30g com desconto?')],
  ]){
    assert((await suggestCrmReplyFromContext(context(messages),options)).reply===null,'mixed pending dynamic needs cannot turn into standalone quote');
  }
  assert(quotes===before&&gatewayCalls===0,'no quote/model for mixed or unsupported needs');
  const fresh=await suggestCrmReplyFromContext(context([incoming('Qual o frete?'),outgoing('Já conferi.'),incoming('Quanto fica 100 trufas 30g?')]),options);
  assert(fresh.reply?.includes('R$ 1,30'), 'previous outbound ends old pending block');
  const prior=quotes;
  const refused=await suggestCrmReplyFromContext(context([incoming('Quanto fica 100 trufas 30g?')]),{...options,decision:{shouldReply:false,reason:'Sem resposta'} as any});
  assert(refused.reply===null&&quotes===prior,'operator decision wins');
  const supplier=await suggestCrmReplyFromContext(context([outgoing('Quanto custa?'),incoming('Quanto ficaria 100 trufas 30g?')],'fornecedor'),options);
  assert(supplier.reply===null&&quotes===prior,'supplier purchase context does not use sales table');
  assert(route('Quais são as formas de entrega?')===null&&!isDynamicCrmKnowledgeQuestion('Quais são as formas de entrega?'),'stable delivery FAQ preserved');
  assert(shouldQueryCrmKnowledge('Qual a validade da trufa 30g?'),'stable validity FAQ preserved');
  const q=await resolveCrmKnowledgeContext({message:'Quanto ficaria a caixa de trufas?'},options.knowledgeFetcher);
  assert(!q.matched&&faqCalls===0,'dynamic variants never access static FAQ');
  const ambiguous=await suggestCrmReplyFromContext(context([incoming('Quanto fica 3 caixas de trufa 30g?')]),options);
  assert(ambiguous.reply?.includes('Valores de referência')&&!ambiguous.reply.includes('3 unidades'),'ambiguous packaging is not silently converted');
  assert(ambiguous.reply?.includes('composição da apresentação informada')&&!ambiguous.reply.includes('Qual quantidade você pretende comprar?'),'caixas informadas: conferir apresentação, não repetir quantidade');
  const splitPackage=await suggestCrmReplyFromContext(context([incoming('Quero 3 caixas de trufa 30g'),incoming('Quanto fica?')]),options);
  assert(splitPackage.reply?.includes('composição da apresentação informada')&&!splitPackage.reply.includes('Qual quantidade você pretende comprar?'),'quantidade em mensagem anterior do mesmo bloco preservada');
  const missingQty=await suggestCrmReplyFromContext(context([incoming('Qual o preço da trufa 30g?')]),options);
  assert(missingQty.reply?.includes('Qual quantidade você pretende comprar?'),'quantidade realmente ausente ainda solicitada');
  const mixed=await suggestCrmReplyFromContext(context([incoming('Qual o valor da trufa 30g e os sabores?')]),{...options,catalogLookup:async()=> 'Opções cadastradas atualmente: Brigadeiro.'});
  assert(mixed.reply?.includes('Brigadeiro')&&mixed.reply.includes('R$ 1,40')&&faqCalls===0,'preço e catálogo consultados sem FAQ antiga');
  const unknown=await suggestCrmReplyFromContext(context([incoming('Qual o valor da trufa 30g e os sabores?')]),{...options,priceLookup:async()=>null,catalogLookup:async()=> 'Opções cadastradas atualmente: Brigadeiro.'});
  assert(unknown.reply?.includes('Brigadeiro')&&unknown.reply.includes('preciso confirmar a tabela')&&!unknown.reply.includes('R$'),'catálogo sem preço não inventa valor');

  const budgetQuestion='Quantas unidades de trufa 30g consigo comprar com R$ 100,00?';
  const budgetResult=getOfficialWhatsappBudgetAlternatives(rows,budgetQuestion,'2026-12-11');
  assert(budgetResult?.includes('76 unidades a R$ 1,30 = R$ 98,80')&&budgetResult.includes('20 unidades a R$ 1,40 = R$ 28,00'),'evaluate different tiers and remain within goods budget');
  const threshold=getOfficialWhatsappBudgetAlternatives(rows,'Quantas unidades de trufa 30g posso comprar com R$ 27,30?','2026-12-11');
  assert(threshold?.includes('21 unidades a R$ 1,30 = R$ 27,30'),'exact price breakpoint evaluated rather than extrapolated from retail');
  assert(getOfficialWhatsappBudgetAlternatives(rows,'Quantas unidades de trufa 30g posso comprar com R$ 1,00?','2026-12-11')?.includes('não foi encontrada quantidade'),'budget below a unit');
  assert(getOfficialWhatsappBudgetAlternatives(rows,'Quantas bandejas de trufa 30g consigo comprar com R$ 100?','2026-12-11')===null,'incompatible presentation');
  assert(getOfficialWhatsappBudgetAlternatives(rows,'Quantas unidades de trufa consigo comprar com R$ 100?','2026-12-11')===null,'ambiguous weight');
  assert(getOfficialWhatsappBudgetAlternatives([...rows,...rows],budgetQuestion,'2026-12-11')===null,'ambiguous product record');
  assert(getOfficialWhatsappBudgetAlternatives(rows,budgetQuestion,'2026-11-03')===null,'table not yet valid');
  assert(parseCrmBudgetQuestion('Quantas unidades de trufa 30g consigo comprar com R$ 100,00 com frete?')===null,'mixed request not treated as goods-only budget');
  const alfajorRows:CrmCommercialPriceRow[]=[{...rows[0],id:'alfajor',name:'ALFAJOR ARTESANAL 60G DOCE DE LEITE',attributes:{crm_direct_whatsapp_price_table:{...rows[0].attributes!.crm_direct_whatsapp_price_table!,unit:'bandeja',prices:rows[0].attributes!.crm_direct_whatsapp_price_table!.prices.map(t=>({...t,price_brl:35}))}}}];
  const alfajorQuestion='Quantas bandejas de alfajor 60g consigo comprar com R$ 100?';
  assert(getOfficialWhatsappBudgetAlternatives(alfajorRows,alfajorQuestion,'2026-12-11')===null,'bandeja requires registered compatible presentation');
  assert(getOfficialWhatsappBudgetAlternatives(alfajorRows,alfajorQuestion,'2026-12-11',[{product_id:'alfajor',is_active:true,commercial_unit_label:'bandeja',conversion_factor:18}])?.includes('2 bandejas a R$ 35,00 = R$ 70,00'),'registered compatible bandeja');
  let budgetCalls=0;
  const budgetOptions={...options,budgetLookup:async(message:string)=>{budgetCalls++;return getOfficialWhatsappBudgetAlternatives(rows,message,'2026-12-11')}};
  const internalProposal=await suggestCrmReplyFromContext(context([incoming(budgetQuestion)]),budgetOptions);
  assert(internalProposal.reply===null&&internalProposal.reason.includes('76 unidades')&&internalProposal.reason.includes('Preserve as condições'),'operator-only reference with negotiated conditions preserved');
  const noBudget=await suggestCrmReplyFromContext(context([incoming(budgetQuestion)]),{...budgetOptions,budgetLookup:async()=>null});
  assert(noBudget.reply===null&&noBudget.reason.includes('Não foi possível confirmar'),'missing source no guessed proposal');
  assert((await suggestCrmReplyFromContext(context([incoming(budgetQuestion)],'fornecedor'),budgetOptions)).reply===null&&budgetCalls===1,'supplier does not trigger budget calculation');
  assert((await suggestCrmReplyFromContext(context([incoming(budgetQuestion)]),{...budgetOptions,decision:{shouldReply:false,reason:'Sem resposta'} as any})).reply===null&&Number(budgetCalls)===1,'no-reply decision remains sovereign');

  const mixedRows=[...rows,...alfajorRows];
  const presentations=[{product_id:'alfajor',is_active:true,commercial_unit_label:'bandeja',conversion_factor:18}];
  const mixedQuestion='Com R$ 100,00, quero 1 bandeja de alfajor 60g e o restante em unidades de trufa 30g.';
  const combination=getOfficialWhatsappBudgetAlternatives(mixedRows,mixedQuestion,'2026-12-11',presentations);
  assert(combination?.includes('Quantidade fixa preservada — Alfajor 60g: 1 bandeja a R$ 35,00 = R$ 35,00')&&combination.includes('50 unidades a R$ 1,30 = R$ 65,00')&&combination.includes('total dos produtos R$ 100,00; saldo R$ 0,00'),'fixed presentation plus flexible quantity uses each official tier separately');
  assert(combination?.includes('20 unidades a R$ 1,40 = R$ 28,00; total dos produtos R$ 63,00; saldo R$ 37,00'),'alternative lower tier preserves fixed line and balance');
  const reversed=getOfficialWhatsappBudgetAlternatives(mixedRows,'Com R$ 100,00, quero 30 unidades de trufa 30g e o restante em bandejas de alfajor 60g.','2026-12-11',presentations);
  assert(reversed?.includes('30 unidades a R$ 1,30 = R$ 39,00')&&reversed.includes('1 bandeja a R$ 35,00 = R$ 35,00')&&reversed.includes('total dos produtos R$ 74,00; saldo R$ 26,00'),'reverse fixed and flexible commercial units');
  assert(getOfficialWhatsappBudgetAlternatives(mixedRows,mixedQuestion.replace('100,00','30,00'),'2026-12-11',presentations)?.includes('ultrapassa o orçamento informado em R$ 5,00'),'fixed line over budget is not reduced or proposed as feasible');
  assert(getOfficialWhatsappBudgetAlternatives(mixedRows,mixedQuestion.replace('100,00','35,50'),'2026-12-11',presentations)?.includes('Não foi encontrada quantidade inteira do segundo produto'),'insufficient remainder preserves both product preferences');
  assert(getOfficialWhatsappBudgetAlternatives(mixedRows,mixedQuestion,'2026-12-11')===null,'mixed proposal requires registered presentation');
  assert(getOfficialWhatsappBudgetAlternatives(mixedRows,mixedQuestion.replace('trufa 30g','trufa'),'2026-12-11',presentations)===null,'ambiguous second product not substituted');
  assert(getOfficialWhatsappBudgetAlternatives(mixedRows,'Com R$ 100,00, quero 20 unidades de trufa 30g e o restante em unidades de trufa 30g.','2026-12-11',presentations)===null,'same product cannot split pricing tiers');
  assert(getOfficialWhatsappBudgetAlternatives([...mixedRows,...rows],mixedQuestion,'2026-12-11',presentations)===null,'duplicate active product invalidates composition');
  assert(parseCrmMixedBudgetQuestion(mixedQuestion.replace('1 bandeja','0 bandejas'))===null,'zero fixed line not an explicit positive preference');
  assert(parseCrmMixedBudgetQuestion(mixedQuestion.replace('100,00','0,00'))===null,'zero budget excluded');
  assert(parseCrmMixedBudgetQuestion(mixedQuestion.replace('30g.','30g com frete.'))===null,'mixed freight remains outside goods budget calculation');
  const mixedInternal=await suggestCrmReplyFromContext(context([incoming(mixedQuestion)]),{...options,budgetLookup:async message=>getOfficialWhatsappBudgetAlternatives(mixedRows,message,'2026-12-11',presentations)});
  assert(mixedInternal.reply===null&&mixedInternal.reason.includes('total dos produtos R$ 100,00')&&mixedInternal.reason.includes('Preserve as condições'),'mixed composition remains operator-only');

  const chocoimRows:CrmCommercialPriceRow[]=[{...rows[0],id:'chocoim',name:'CHOCOIM ARTESANAL 34G AMENDOIM - EMBALAGEM FLOWPACK'}];
  const resaleRows=[...mixedRows,...chocoimRows];
  const resaleQuestion='Com R$ 150,00, quero um pedido diversificado para revenda com unidades de trufa 30g, unidades de chocoim e bandejas de alfajor 60g.';
  const mix=getOfficialWhatsappBudgetAlternatives(resaleRows,resaleQuestion,'2026-12-11',presentations);
  assert(mix?.includes('Trufa 30g: 38 unidades a R$ 1,30 = R$ 49,40')&&mix.includes('Chocoim 34g: 38 unidades a R$ 1,30 = R$ 49,40')&&mix.includes('Alfajor 60g: 1 bandeja a R$ 35,00 = R$ 35,00')&&mix.includes('total dos produtos R$ 133,80; saldo R$ 16,20'),'balanced investment reference includes every requested family');
  assert(mix?.includes('Alternativa de aproveitamento do saldo na ordem informada')&&mix.includes('50 unidades a R$ 1,30 = R$ 65,00')&&mix.includes('total dos produtos R$ 149,40; saldo R$ 0,60'),'residual allocation stays within cap');
  assert(mix?.includes('Rentabilidade não estimada')&&mix.includes('critério de referência, não preferência presumida'),'no unsupported profitability or preference claims');
  const lowBudget=getOfficialWhatsappBudgetAlternatives(resaleRows,resaleQuestion.replace('150,00','40,00'),'2026-12-11',presentations);
  assert(lowBudget?.includes('Alfajor 60g: 1 bandeja')&&lowBudget.includes('Trufa 30g: 1 unidade')&&lowBudget.includes('Chocoim 34g: 1 unidade'),'reserve expensive presentation before sharing remaining budget');
  assert(getOfficialWhatsappBudgetAlternatives(resaleRows,resaleQuestion.replace('150,00','35,00'),'2026-12-11',presentations)?.includes('não cobre a referência inicial'),'insufficient budget does not drop family');
  assert(getOfficialWhatsappBudgetAlternatives(resaleRows,resaleQuestion,'2026-12-11')===null,'unconfirmed bandeja prevents proposal');
  assert(getOfficialWhatsappBudgetAlternatives(resaleRows,resaleQuestion.replace('chocoim','trufa 30g'),'2026-12-11',presentations)===null,'duplicate family cannot split quantity tiers');
  assert(getOfficialWhatsappBudgetAlternatives(resaleRows,resaleQuestion.replace('chocoim','trufa'),'2026-12-11',presentations)===null,'ambiguous family not silently substituted');
  assert(getOfficialWhatsappBudgetAlternatives(resaleRows,resaleQuestion,'2026-11-03',presentations)===null,'not-yet-valid official table rejects composition');
  assert(parseCrmResaleBudgetQuestion(resaleQuestion.replace('60g.','60g com frete.'))===null,'freight is not part of goods budget');
  assert(parseCrmResaleBudgetQuestion(resaleQuestion.replace('60g.','60g e qual o lucro?'))===null,'profit query does not silently become acquisition proposal');
  assert(parseCrmResaleBudgetQuestion(resaleQuestion.replace('150,00','0,00'))===null,'zero investment excluded');
  let resaleCalls=0;
  const resaleOptions={...options,budgetLookup:async(message:string)=>{resaleCalls++;return getOfficialWhatsappBudgetAlternatives(resaleRows,message,'2026-12-11',presentations)}};
  const resaleInternal=await suggestCrmReplyFromContext(context([incoming(resaleQuestion)]),resaleOptions);
  assert(resaleInternal.reply===null&&resaleInternal.reason.includes('R$ 149,40')&&resaleInternal.reason.includes('Preserve as condições'),'resale reference remains operator-only');
  assert((await suggestCrmReplyFromContext(context([incoming(resaleQuestion)],'fornecedor'),resaleOptions)).reply===null&&resaleCalls===1,'supplier remains outside sales proposal route');
  assert((await suggestCrmReplyFromContext(context([incoming(resaleQuestion)]),{...resaleOptions,decision:{shouldReply:false,reason:'Sem resposta'} as any})).reply===null&&Number(resaleCalls)===1,'no-reply decision remains sovereign');

  // CRM19: bridge qualification to the same official budget resolver.
  const qualifiedRef=buildCrmQualifiedBudgetReference(15000,['trufas 30g','alfajor 60g']);
  assert(qualifiedRef!==null&&parseCrmResaleBudgetQuestion(qualifiedRef)?.products.length===2,'exact preferences become internal canonical reference');
  assert(buildCrmQualifiedBudgetReference(15000,['trufas','alfajor 60g'])===null,'ambiguous family cannot be chosen');
  assert(buildCrmQualifiedBudgetReference(15000,['trufa 30g','trufas 30g'])===null,'duplicate family is not a mix');
  assert(buildCrmQualifiedBudgetReference(0,['trufa 30g'])===null,'nonpositive budget excluded');
  const singleRef=buildCrmQualifiedBudgetReference(10000,['trufa 30g']);
  assert(singleRef!==null&&getOfficialWhatsappBudgetAlternatives(rows,singleRef,'2026-12-11')?.includes('76 unidades'),'single preference uses existing single-product resolver');
  let qualifiedCalls=0;
  const qualifiedOptions={...options,budgetLookup:async(message:string)=>{qualifiedCalls++;return getOfficialWhatsappBudgetAlternatives(resaleRows,message,'2026-12-11',presentations)}};
  const qualifiedMessages=[incoming('Quero começar a revender'),outgoing('Quanto pretende investir?'),incoming('Posso investir R$ 150,00'),outgoing('Quais produtos prefere?'),incoming('Prefiro trufas 30g e alfajor 60g')];
  const qualifiedProposal=await suggestCrmReplyFromContext(context(qualifiedMessages),qualifiedOptions);
  assert(qualifiedProposal.reply===null&&qualifiedProposal.reason.includes('Alternativas para avaliação do operador a partir da qualificação atual')&&qualifiedProposal.reason.includes('Trufa 30g:')&&qualifiedProposal.reason.includes('Alfajor 60g:')&&qualifiedProposal.reason.includes('não preferência de embalagem confirmada'),'budget and product preference already suffice; no audience requirement');
  const changedBudget=await suggestCrmReplyFromContext(context([...qualifiedMessages,outgoing('Vou conferir.'),incoming('Posso investir R$ 100,00')]),qualifiedOptions);
  assert(changedBudget.reason.includes('total dos produtos')&&!changedBudget.reason.includes('R$ 149,30'),'latest recognized budget replaces earlier amount');
  const beforeQualified=qualifiedCalls;
  const existingOnly=await suggestCrmReplyFromContext(context([...qualifiedMessages.slice(0,4),incoming('Já vendo trufas 30g')]),qualifiedOptions);
  assert(qualifiedCalls===beforeQualified&&!existingOnly.reason.includes('Alternativas para avaliação'),'existing product sold does not establish purchase preference');
  const ambiguousQualified=await suggestCrmReplyFromContext(context([...qualifiedMessages.slice(0,4),incoming('Prefiro trufas e alfajor 60g')]),qualifiedOptions);
  assert(qualifiedCalls===beforeQualified&&!ambiguousQualified.reason.includes('Alternativas para avaliação'),'ambiguous preference cannot trigger calculation');
  const fixedQualified=await suggestCrmReplyFromContext(context([incoming('Quero 30 unidades de trufa 30g'),...qualifiedMessages]),qualifiedOptions);
  assert(qualifiedCalls===beforeQualified&&!fixedQualified.reason.includes('Alternativas para avaliação'),'unrecognized fixed quantity not overwritten by free composition');
  const sourceUnavailable=await suggestCrmReplyFromContext(context(qualifiedMessages),{...qualifiedOptions,budgetLookup:async()=>null});
  assert(sourceUnavailable.reason.includes('Não foi possível confirmar a proposta pelas fontes oficiais')&&!sourceUnavailable.reason.includes('R$ 149,30'),'missing source no estimated price');
  const mixedQualified=await suggestCrmReplyFromContext(context([...qualifiedMessages,incoming('Qual o frete?')]),qualifiedOptions);
  assert(mixedQualified.reply===null&&mixedQualified.reason.includes('Frete')&&qualifiedCalls===beforeQualified,'freight request keeps official route');
  const noQualified=await suggestCrmReplyFromContext(context(qualifiedMessages),{...qualifiedOptions,decision:{shouldReply:false,reason:'Sem resposta'} as any});
  assert(noQualified.reply===null&&qualifiedCalls===beforeQualified,'no-reply decision remains sovereign');

  // CRM19: reuse literal accepted commercial terms, not the current price table.
  const originalQuote='Proposta: Trufa 30g: 50 unidades a R$ 1,25 = R$ 62,50; Alfajor 60g: 1 bandeja a R$ 35,00 = R$ 35,00; Total dos produtos R$ 97,50.';
  const proposalMessages=(quote=originalQuote,acceptance='Pode fechar o pedido')=>[
    {id:'q1',conversation_id:'conv1',direction:'outbound',sender:'agent',message_type:'text',source:'crm',delivery_status:'delivered',content:quote,created_at:'2026-12-12T12:00:00Z'},
    {id:'a1',conversation_id:'conv1',direction:'inbound',sender:'customer',message_type:'text',source:'provider',delivery_status:'received',content:acceptance,created_at:'2026-12-12T12:01:00Z'}
  ];
  const reference=getAcceptedCrmProposalReference(proposalMessages(),'conv1');
  const attachment={id:'img1',conversation_id:'conv1',direction:'inbound',sender:'customer',message_type:'image',source:'provider',delivery_status:'received',content:'Imagem recebida',created_at:'2026-12-12T12:02:00Z'};
  assert(findRecentAcceptedCrmProposal([...proposalMessages(),attachment],'conv1')?.lines.length===2,'recover accepted proposal before generic image');
  assert(findRecentAcceptedCrmProposal(proposalMessages(),'conv1')?.proposalId==='q1','preserve direct accepted pair');
  assert(findRecentAcceptedCrmProposal([...proposalMessages(),{...attachment,content:'Quero mudar a quantidade'}],'conv1')===null,'caption may change the agreement');
  assert(findRecentAcceptedCrmProposal([...proposalMessages(),{...attachment,message_type:'text',content:'Cancela'}],'conv1')===null,'later text prevents reuse');
  assert(findRecentAcceptedCrmProposal([...proposalMessages(),{...attachment,conversation_id:'other'}],'conv1')===null,'never cross conversation');
  assert(findRecentAcceptedCrmProposal([...proposalMessages(),{...attachment,created_at:'2026-12-15T12:00:00Z'}],'conv1')===null,'old proposal not silently reused');
  assert(findRecentAcceptedCrmProposal([...proposalMessages(originalQuote,'Sim'),attachment],'conv1')===null,'ambiguous acceptance remains ambiguous');
  assert(findRecentAcceptedCrmProposal([...proposalMessages(),{...attachment,direction:'outbound',sender:'agent'}],'conv1')===null,'outbound attachment may revise proposal');

  assert(reference?.lines.length===2&&reference.lines[0].unitCents===125&&reference.lines[1].quantity===1,'literal negotiated prices and quantities from accepted proposal');
  assert(reference?.original===originalQuote&&reference.accepted==='Pode fechar o pedido','original source and acceptance retained');
  assert(getAcceptedCrmProposalReference(proposalMessages(),'another')===null,'no cross-conversation source');
  assert(getAcceptedCrmProposalReference(proposalMessages(originalQuote,'Sim'),'conv1')===null,'ambiguous acknowledgement not an acceptance');
  assert(getAcceptedCrmProposalReference(proposalMessages(originalQuote,'Consegue fazer por R$ 90,00?'),'conv1')===null,'counteroffer not an acceptance');
  const unsent=proposalMessages();unsent[0].delivery_status='failed';
  assert(getAcceptedCrmProposalReference(unsent,'conv1')===null,'failed outbound is not accepted proposal evidence');
  assert(getAcceptedCrmProposalReference(proposalMessages(originalQuote.replace('97,50','98,50')),'conv1')?.lines.length===0,'inconsistent total remains literal reference only');
  assert(getAcceptedCrmProposalReference(proposalMessages(originalQuote.replace('62,50','63,50')),'conv1')?.lines.length===0,'inconsistent line total cannot import');
  assert(getAcceptedCrmProposalReference(proposalMessages(originalQuote.replace('Trufa 30g','Trufa')),'conv1')?.lines.length===0,'ambiguous product cannot import');
  assert(getAcceptedCrmProposalReference(proposalMessages(originalQuote.replace('Total dos produtos','Frete R$ 10,00; Total')),'conv1')?.lines.length===0,'mixed freight and terms retained for manual review');
  assert(getAcceptedCrmProposalReference(proposalMessages(originalQuote.replace('50 unidades','50 caixas')),'conv1')?.lines.length===0,'no box conversion inferred');
  const product={id:'trufa',name:'TRUFA ARTESANAL 30G',unit:'un',variation_mode:'variacoes_fisicas'};
  const variant={id:'brg',product_id:'trufa',unit:'un'};
  const item={product_id:'trufa',variant_id:'brg',commercial_quantity:1,commercial_presentation:null};
  const applied=acceptedProposalSalePatch(reference!.lines[0],product,variant,item);
  assert(applied?.commercial_quantity===50&&applied.unit_price===1.25,'reuse negotiated price even if different from official table');
  assert(acceptedProposalSalePatch(reference!.lines[0],product,undefined,{...item,variant_id:null})===null,'physical variant must be selected first');
  assert(acceptedProposalSalePatch(reference!.lines[0],{...product,name:'TRUFA ARTESANAL 40G'},variant,item)===null,'different physical family not substituted');
  assert(acceptedProposalSalePatch(reference!.lines[0],product,{...variant,unit:'kg'},item)===null,'physical unit must match');
  const alfProduct={id:'alfajor',name:'ALFAJOR ARTESANAL 60G DOCE DE LEITE',unit:'un',variation_mode:'variacoes_fisicas'};
  const alfItem={product_id:'alfajor',variant_id:null,commercial_quantity:1,commercial_presentation:{product_id:'alfajor',variant_id:null,is_active:true,commercial_unit_label:'bandeja',conversion_factor:18,composition_mode:'composite'}};
  assert(acceptedProposalSalePatch(reference!.lines[1],alfProduct,undefined,alfItem)?.unit_price===35,'registered compatible composite bandeja retains price per presentation');
  assert(acceptedProposalSalePatch(reference!.lines[1],alfProduct,undefined,{...alfItem,commercial_presentation:{...alfItem.commercial_presentation,conversion_factor:12}})===null,'presentation factor cannot be inferred');
  assert(acceptedProposalSalePatch(reference!.lines[1],alfProduct,undefined,{...alfItem,commercial_presentation:{...alfItem.commercial_presentation,is_active:false}})===null,'inactive presentation excluded');

  // CRM19: literal natural-language quotes, without a rigid layout.
  const naturalText='Posso fazer 50 trufas de 30g por R$ 1,25 cada e uma bandeja de alfajor por R$ 35. Fica tudo R$ 97,50.';
  const natural=getAcceptedCrmProposalReference(proposalMessages(naturalText),'conv1');
  assert(natural?.lines.length===2&&natural.lines[0].quantity===50&&natural.lines[0].unitCents===125&&natural.lines[1].quantity===1&&natural.terms?.totalCents===9750,'natural wording preserves quantities, presentation and agreed prices');
  const withTerms='Posso fazer 50 trufas de 30g sabor Brigadeiro por R$ 1,25 cada; Frete cobrado R$ 10,00; Desconto acordado R$ 5,00; Pagamento via Pix; Total R$ 67,50.';
  const termsRef=getAcceptedCrmProposalReference(proposalMessages(withTerms),'conv1');
  assert(termsRef?.lines.length===1&&termsRef.lines[0].variantLabel==='brigadeiro'&&termsRef.terms?.shippingCents===1000&&termsRef.terms.discountCents===500&&termsRef.terms.paymentMethod==='pix','explicit terms reconcile and remain references');
  assert(acceptedProposalSalePatch(termsRef!.lines[0],product,{...variant,variant_name:'Brigadeiro'},item)?.unit_price===1.25,'named flavor requires exact variant match');
  assert(acceptedProposalSalePatch(termsRef!.lines[0],product,{...variant,variant_name:'Morango'},item)===null,'do not substitute a negotiated flavor');
  assert(acceptedProposalSalePatch(termsRef!.lines[0],product,variant,item)===null,'unverified flavor cannot be applied');
  const observedPattern='Para 200 trufas de 40 g, a tabela do WhatsApp fica em R$ 1,50 por unidade, total de R$ 300,00 em produtos.';
  const goodsRef=getAcceptedCrmProposalReference(proposalMessages(observedPattern),'conv1');
  assert(goodsRef?.lines[0].quantity===200&&goodsRef.terms?.productsOnly===true&&goodsRef.terms.totalCents===30000,'explicit per-unit quote and product total wording');
  assert(getAcceptedCrmProposalReference(proposalMessages(observedPattern+' O frete e o prazo ainda precisam ser confirmados.'),'conv1')?.lines.length===0,'incomplete quote stays reference-only');
  assert(getAcceptedCrmProposalReference(proposalMessages(naturalText.replace('1,25 cada','1,25')),'conv1')?.lines.length===0,'ambiguous price per multiple units cannot be imported');
  assert(getAcceptedCrmProposalReference(proposalMessages(naturalText.replace('97,50','98,50')),'conv1')?.lines.length===0,'natural quote arithmetic must reconcile');
  assert(getAcceptedCrmProposalReference(proposalMessages(naturalText.replace('trufas de 30g','trufas')),'conv1')?.lines.length===0,'trufa weight cannot be inferred');
  assert(getAcceptedCrmProposalReference(proposalMessages(withTerms.replace('67,50','68,50')),'conv1')?.lines.length===0,'financial conditions and total must reconcile');
  assert(getAcceptedCrmProposalReference(proposalMessages(withTerms.replace('Total R$ 67,50','Total dos produtos R$ 67,50')),'conv1')?.lines.length===0,'product subtotal is not silently treated as grand total');
  assert(getAcceptedCrmProposalReference(proposalMessages(naturalText,'Pode fechar se tiver desconto'),'conv1')===null,'conditional acceptance stays outside direct reuse');
  assert(getAcceptedCrmProposalReference(proposalMessages(withTerms.replace('Pagamento via Pix','Pagamento confirmado')),'conv1')===null,'confirmed payment is not proposal evidence');
  assert(getAcceptedCrmProposalReference(proposalMessages(naturalText.replace(' e uma bandeja',' ou uma bandeja')),'conv1')===null,'alternative products are not a single accepted composition');

  // CRM19: integrated application to the existing editable form, no sale write.
  const catalog=[product,alfProduct],flavors=[{...variant,variant_name:'Brigadeiro'}];
  const pendingConditions={discount:0,shipping:0,paymentMethod:'',paymentStatus:'pendente'};
  const prepared=prepareAcceptedProposalItems(termsRef!,catalog,flavors);
  assert(prepared?.length===1&&prepared[0].variant_id==='brg'&&prepared[0].commercial_quantity===50&&prepared[0].unit_price===1.25,'empty draft uses exact named flavor and negotiated price');
  const integrated=buildAcceptedProposalDraftPatch(termsRef!,prepared!,catalog,flavors,pendingConditions);
  assert(integrated.ok&&integrated.discount===5&&integrated.shipping===10&&integrated.paymentMethod==='pix'&&integrated.negotiatedTotal==='67.50'&&integrated.totalCents===6750,'all explicit negotiated fields transferred together');
  assert(integrated.ok&&!('paymentStatus' in integrated)&&!('accountId' in integrated)&&!('logisticsCost' in integrated),'no receipt, account or freight-cost inference');
  const edited={...prepared![0],commercial_quantity:2,unit_price:9,_unit_price_text:'9,00'};
  const replaced=buildAcceptedProposalDraftPatch(termsRef!,[edited],catalog,flavors,{...pendingConditions,shipping:99,discount:7,paymentMethod:'dinheiro'});
  assert(replaced.ok&&replaced.items[0].commercial_quantity===50&&replaced.items[0].unit_price===1.25&&replaced.items[0]._unit_price_text===undefined&&replaced.shipping===10&&replaced.discount===5,'explicit application replaces only negotiated fields');
  assert(edited.unit_price===9,'preview is pure, does not mutate draft');
  const unresolved=prepareAcceptedProposalItems(natural!,catalog,flavors);
  assert(unresolved?.length===2&&unresolved.every(i=>!i.variant_id&&!i.commercial_presentation&&i.unit_price===0),'do not guess flavor or bandeja presentation');
  assert(!buildAcceptedProposalDraftPatch(natural!,unresolved!,catalog,flavors,pendingConditions).ok,'unresolved identities require selection');
  const selected=[{...item,quantity:1,unit_price:0},{...alfItem,quantity:1,unit_price:0}];
  const twoLines=buildAcceptedProposalDraftPatch(natural!,selected,catalog,flavors,pendingConditions);
  assert(twoLines.ok&&twoLines.items[0].commercial_quantity===50&&twoLines.items[1].unit_price===35&&twoLines.totalCents===9750,'apply multiple selected identities together');
  assert(twoLines.ok&&!('shipping' in twoLines)&&!('discount' in twoLines)&&!('paymentMethod' in twoLines),'missing conditions not replaced with invented zeros');
  assert(!buildAcceptedProposalDraftPatch(natural!,selected,catalog,flavors,{...pendingConditions,shipping:10}).ok,'grand total conflicts with an unspecified existing charge');
  const productOnly=buildAcceptedProposalDraftPatch(goodsRef!,[{...item,product_id:'trufa40',variant_id:'brg40',quantity:1,unit_price:0}], [{id:'trufa40',name:'TRUFA ARTESANAL 40G',unit:'un',variation_mode:'variacoes_fisicas'}],[{id:'brg40',product_id:'trufa40',unit:'un'}],{...pendingConditions,shipping:10,paymentMethod:'dinheiro'});
  assert(productOnly.ok&&productOnly.subtotalCents===30000&&productOnly.totalCents===31000&&!('shipping' in productOnly)&&!('negotiatedTotal' in productOnly)&&!('paymentMethod' in productOnly),'product subtotal does not erase separately entered freight or method');
  assert(!buildAcceptedProposalDraftPatch(termsRef!,prepared!,catalog,flavors,{...pendingConditions,paymentStatus:'pago',paymentMethod:'dinheiro'}).ok,'do not contradict an explicitly recorded receipt method');
  assert(!buildAcceptedProposalDraftPatch(natural!,[selected[0],selected[0]],catalog,flavors,pendingConditions).ok,'duplicate item cannot consume another family');
  assert(!buildAcceptedProposalDraftPatch(termsRef!,[...prepared!,selected[1]],catalog,flavors,pendingConditions).ok,'extra draft lines are not removed by application');
  assert(prepareAcceptedProposalItems(termsRef!,catalog,[{...variant,variant_name:'Morango'}])===null,'declared flavor must exist');
  assert(prepareAcceptedProposalItems(termsRef!,[...catalog,product],flavors)===null,'duplicate catalog family not selected');

  // CRM19: current form comparison, never a second save gate.
  const reviewConditions={discount:5,shipping:10,paymentMethod:'pix',paymentStatus:'pendente'};
  const draft=prepared![0];
  const exactReview=reviewAcceptedProposalDraft(termsRef!,[draft],catalog,flavors,reviewConditions);
  assert(exactReview.differences===0&&exactReview.unverified===0,'fully stated and matching proposal has no discrepancy');
  const changedReview=reviewAcceptedProposalDraft(termsRef!,[draft],catalog,flavors,{...reviewConditions,discount:7});
  assert(changedReview.differences===2&&changedReview.rows.some(r=>r.label==='Desconto'&&r.expected==='R$ 5,00'&&r.actual==='R$ 7,00'&&r.status==='difference')&&changedReview.rows.some(r=>r.label==='Total da venda'&&r.actual==='R$ 65,50'),'changed discount and total both highlighted');
  const quantityReview=reviewAcceptedProposalDraft(termsRef!,[{...draft,commercial_quantity:60}],catalog,flavors,reviewConditions);
  assert(quantityReview.rows.some(r=>r.label.includes('quantidade')&&r.status==='difference'&&r.actual==='60'),'current quantity compared rather than proposed patch');
  const priceReview=reviewAcceptedProposalDraft(termsRef!,[{...draft,_unit_price_text:'1,30'}],catalog,flavors,reviewConditions);
  assert(priceReview.rows.some(r=>r.label.includes('preço unitário')&&r.actual==='R$ 1,30'&&r.status==='difference'),'same typed price used by save');
  const invalidReview=reviewAcceptedProposalDraft(termsRef!,[{...draft,_unit_price_text:''}],catalog,flavors,reviewConditions);
  assert(invalidReview.rows.some(r=>r.actual==='Inválido'&&r.status==='difference')&&invalidReview.rows.some(r=>r.label==='Total da venda'&&r.status==='unverified'),'invalid price never reported as matched total');
  const flavorReview=reviewAcceptedProposalDraft(termsRef!,[{...draft,variant_id:'mor'}],catalog,[...flavors,{id:'mor',product_id:'trufa',unit:'un',variant_name:'Morango'}],reviewConditions);
  assert(flavorReview.rows.some(r=>r.label.includes('identidade')&&r.status==='difference'),'named flavor mismatch even if amount matches');
  const missingReview=reviewAcceptedProposalDraft(termsRef!,[],catalog,flavors,reviewConditions);
  assert(missingReview.rows.some(r=>r.actual==='Ausente'&&r.status==='difference'),'missing product shown');
  const extraReview=reviewAcceptedProposalDraft(termsRef!,[draft,{...alfItem,quantity:1,unit_price:35}],catalog,flavors,reviewConditions);
  assert(extraReview.rows.some(r=>r.expected==='Não consta na proposta'&&r.status==='difference'),'additional product shown rather than removed');
  const unknownReview=reviewAcceptedProposalDraft(natural!,[{...draft},{...alfItem,quantity:1,unit_price:35}],catalog,flavors,{...pendingConditions});
  assert(unknownReview.differences===0&&unknownReview.rows.some(r=>r.label==='Frete cobrado'&&r.status==='unverified'&&r.expected==='Não informado'),'unmentioned freight is unknown, not negotiated zero');
  const splitReview=reviewAcceptedProposalDraft(natural!,[{...draft,commercial_quantity:25},{...draft,commercial_quantity:25,variant_id:'mor'},{...alfItem,quantity:1,unit_price:35}],catalog,[...flavors,{id:'mor',product_id:'trufa',unit:'un',variant_name:'Morango'}],pendingConditions);
  assert(splitReview.differences===0,'legitimate split across unspecified flavors is aggregated');
  const subtotalOnlyReview=reviewAcceptedProposalDraft(goodsRef!,[{...draft,product_id:'trufa40',variant_id:'brg40',commercial_quantity:200,unit_price:1.50}],[{id:'trufa40',name:'TRUFA ARTESANAL 40G',unit:'un',variation_mode:'variacoes_fisicas'}],[{id:'brg40',product_id:'trufa40',unit:'un'}],{...pendingConditions,shipping:10});
  assert(subtotalOnlyReview.differences===0&&subtotalOnlyReview.rows.some(r=>r.label==='Total da venda'&&r.actual==='R$ 310,00'&&r.status==='unverified'),'product subtotal not treated as grand total');
  const textOnlyReview=reviewAcceptedProposalDraft({...termsRef!,lines:[],terms:undefined},[draft],catalog,flavors,reviewConditions);
  assert(textOnlyReview.differences===0&&textOnlyReview.rows.some(r=>r.label==='Composição'&&r.status==='unverified'),'free text not portrayed as complete comparison');
  assert(reviewAcceptedProposalDraft(termsRef!,[draft],catalog,flavors,{...reviewConditions,paymentMethod:'dinheiro'}).rows.some(r=>r.label==='Forma de pagamento'&&r.status==='difference'),'payment method compared without touching payment status');
  assert(draft.unit_price===1.25&&reviewConditions.discount===5,'review never mutates draft or terms');
  // CRM20 — consultation with no model, including the abstention path.
  const localOptions={...options,localOnly:true,knowledgeFetcher:async()=>[]};
  const localPrice=await suggestCrmReplyFromContext(context([incoming('Quanto custa 100 trufas 30g?')]),localOptions);
  assert(localPrice.reply?.includes('R$ 1,30 por unidade'),'local consultation uses canonical tier');
  const localBudget=await suggestCrmReplyFromContext(context([incoming(budgetQuestion)]),{...localOptions,budgetLookup:async(message:string)=>getOfficialWhatsappBudgetAlternatives(rows,message,'2026-12-11')});
  assert(localBudget.reply===null&&localBudget.reason.includes('76 unidades'),'budget remains operator-only reference');
  const localUnknown=await suggestCrmReplyFromContext(context([incoming('Bom dia, tudo bem?')]),localOptions);
  assert(localUnknown.reply===null&&localUnknown.reason.includes('consulta local não encontrou'),'unknown intent abstains before model');
  const localMissing=await suggestCrmReplyFromContext(context([incoming('Quanto custa 100 trufas 30g?')]),{...localOptions,priceLookup:async()=>null});
  assert(localMissing.reply===null,'no guessed price on missing source');
  const localMixed=await suggestCrmReplyFromContext(context([incoming('Quanto custa 100 trufas 30g?'),incoming('Qual o frete?')]),localOptions);
  assert(localMixed.reply===null,'mixed live sources not replaced by isolated price');
  const active=context([incoming('Quanto custa 100 trufas 30g?')]);
  const blockedContexts:CrmAiContext[]=[
    {...active,contact:{...active.contact,optOut:true}},
    {...active,contact:{...active.contact,relationshipType:'fornecedor'}},
    {...active,conversation:{...active.conversation!,status:'closed'}},
    {...active,conversation:{...active.conversation!,needsReply:false}},
    {...active,conversation:null},
    {...active,messages:[{...active.messages[0],contentAvailability:'audio_untranscribed'}]},
    {...active,messages:[...active.messages,{...active.messages[0],direction:'outbound'}]},
  ];
  let blockedReads=0;
  for(const blockedContext of blockedContexts){
    const result=await suggestCrmReplyFromContext(blockedContext,{...localOptions,priceLookup:async()=>{blockedReads++;return 'não deve ler';}});
    assert(result.reply===null&&result.reason.includes('indisponível neste contexto'),'blocked consultation never generates reply');
  }
  assert(blockedReads===0,'blocked scope never reads price');
  // CRM20 real operational evidence, anonymized: greeting + short availability.
  for(const question of ['Tem alfajor','Tem alfajor?','Bom dia\nTem alfajor','Vocês têm trufas?','Tem trufa 30g?','Tem pé de moça?']){
    assert(route(question)?.kind==='current_stock','short availability recognized: '+question);
  }
  for(const statement of ['Não tem alfajor','Tem alfajor no pedido anterior','Tem alfajor mas não quero','Tem alfajor e preciso de nota fiscal','Tem cliente']){
    assert(route(statement)?.kind!=='current_stock','do not infer standalone availability: '+statement);
  }
  assert(route('Tem alfajor?\nQual o frete?')?.kind==='current_freight','mixed freight preserves precedence');
  let shortAvailabilityReads=0;
  const shortQuestion=await suggestCrmReplyFromContext(context([incoming('Bom dia'),incoming('Tem alfajor')]),{
    ...localOptions,availabilityLookup:async(question:string)=>{
      shortAvailabilityReads++;
      assert(question==='Bom dia Tem alfajor','full pending block reaches official reader');
      return {reply:null,reason:'Confira a variante e quantidade; catálogo não comprova disponibilidade.'};
    }
  });
  assert(shortAvailabilityReads===1&&shortQuestion.reply===null&&shortQuestion.reason.includes('Confira a variante'),'short question uses existing reader and preserves abstention');
  assert(gatewayCalls===0,'zero external calls');
  console.log('commercialQuestionRouting.test: OK');
}
run();
