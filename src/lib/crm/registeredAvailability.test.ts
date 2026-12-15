import { prepareRegisteredAvailability, prepareRegisteredPresentationAvailability, parseRegisteredPresentationStockQuestion, parseRegisteredPresentationProductionQuestion, parseRegisteredPresentationPriceQuestion, parseRegisteredPresentationBudgetQuestion, parseRegisteredPresentationMixQuestion, parseRegisteredPresentationProposalQuestion, parseNaturalAlfajorPresentationQuestion, prepareRegisteredPresentationMix, describePresentationBudgetReference, describePresentationPriceReference, prepareRegisteredBiscuitOptions, prepareRegisteredCommercialCatalog, describeRegisteredComposite, describeCatalogDefaultPrice, parseCrmCatalogPriceDiscovery, parseCrmCatalogDiscovery, resolveAvailabilityProduct, type AvailabilityReader } from './registeredAvailability';
import { projectRegisteredAvailability, type AvailabilityProduct, type AvailabilityVariant, type AvailabilitySnapshot } from '@/lib/operations/registeredAvailability';
import { isPendingOperationalDemand } from '@/lib/operations/operationalDemand';
import { suggestCrmReplyFromContext } from './aiReplySuggestion';
import type { CrmAiContext } from './aiContext';
function assert(x:unknown,m:string):asserts x{if(!x)throw Error('CRM18 canonical availability: '+m)}
const product:AvailabilityProduct={id:'p',name:'TRUFA ARTESANAL 30G',sku:'TRF-ART-030-M',unit:'un',variation_mode:'variacoes_fisicas',is_active:true,deleted_at:null,category:'Doces',is_manufactured:true,is_intermediate:false};
const other:AvailabilityProduct={...product,id:'de',name:'TRUFA DOCE ESSÊNCIA 30G',sku:'TRF-DE-030-M'};
const variant:AvailabilityVariant={id:'v',product_id:'p',variant_name:'Brigadeiro',sku:'TRF-030-BRG',unit:'un',is_active:true};
let catalog=[product,other];
let variants=[variant,{...variant,id:'b',variant_name:'Beijinho',sku:'TRF-030-BEJ'},{...variant,id:'inactive',variant_name:'Morango',sku:'TRF-030-MOR',is_active:false}];
let snapshot:AvailabilitySnapshot={balances:[{id:'i',product_id:'p',variant_id:'v',quantity:150,updated_at:'2026-12-11T12:00:00Z'},{id:'i2',product_id:'p',variant_id:'b',quantity:900,updated_at:null}],demand:[{id:'d',product_id:'p',variant_id:'v',quantity:20,order:{status:'pendente',operational_status:'todo',deleted_at:null}},{id:'closed',product_id:'p',variant_id:'v',quantity:800,order:{status:'pendente',operational_status:'finalized',deleted_at:null}}],incidents:[],readAt:'2026-12-11T12:01:00Z'};
let reads=0;
const reader:AvailabilityReader={catalog:async()=>catalog,variants:async()=>variants,snapshot:async()=>{reads++;return snapshot}};
const question='Tem 100 trufas artesanais 30g de Brigadeiro disponíveis?';
const context=(text:string)=>({generatedAt:'2026-12-11T12:00:00Z',contact:{id:'c',name:'Synthetic',relationshipType:'cliente',optOut:false},conversation:{id:'conv',state:'em_atendimento',status:'open',needsReply:true,platformId:null},messages:[{direction:'inbound',sender:'customer',content:text,createdAt:'2026-12-11T12:00:00Z'}],history:[],lastResult:null,lastResultAt:null,nextAction:null,tasks:[],purchases:{paidOrdersCount:0,lifetimeValue:null,lastOrders:[]},tags:[],campaign:null,catalogs:{results:[],nextActions:[]},limits:{messages:15,historyEvents:8,tasks:3,orders:3}} as unknown as CrmAiContext);
async function run(){
 assert(!isPendingOperationalDemand({status:'pendente',operational_status:'finalized'}),'finished excluded even when financial status pending');
 assert(resolveAvailabilityProduct(catalog,'Tem trufa 30g?').length===2,'30g lines not interchangeable');
 assert(resolveAvailabilityProduct(catalog,'Tem trufa doce essência 30g?')[0]?.id==='de','line explicit');
 assert(resolveAvailabilityProduct([...catalog,{...product,id:'a',name:'ALFAJOR ARTESANAL 60G',sku:'ALF-060-M'}],'Tem TRUFA ARTESANAL 30G e alfajor?').length>1,'multiple families cannot silently collapse');
 const options={availabilityLookup:(q:string)=>prepareRegisteredAvailability(q,reader),knowledgeFetcher:async()=>{throw Error('no FAQ for live fact')},invoke:async()=>{throw Error('no model for live fact')}};
 let result=await suggestCrmReplyFromContext(context(question),options);
 assert(result.reply?.includes('comporta as 100 unidades')&&result.reason.includes('saldo após demanda 130')&&Number(reads)===1,'actual source + pending demand, variant-specific');
 snapshot={...snapshot,balances:[{...snapshot.balances[0],quantity:80},snapshot.balances[1]],readAt:'2026-12-11T12:02:00Z'};
 result=await suggestCrmReplyFromContext(context(question),options);
 assert(result.reply?.includes('conferir a reposição')&&result.reason.includes('saldo após demanda 60')&&Number(reads)===2,'new live balance changes response, no cache');
 snapshot={...snapshot,incidents:[{id:'incident',product_id:'p',variant_id:'v'}]};
 result=await suggestCrmReplyFromContext(context(question),options);
 assert(result.reply===null&&result.reason.includes('ocorrências abertas'),'unresolved shortage not concealed');
 snapshot={...snapshot,incidents:[],balances:[snapshot.balances[1]]};
 result=await suggestCrmReplyFromContext(context(question),options);
 assert(result.reply===null&&result.reason.includes('Sem registro de saldo'),'missing differs from zero, other flavor not substituted');
 snapshot={...snapshot,balances:[{id:'zero',product_id:'p',variant_id:'v',quantity:0,updated_at:null}],demand:[]};
 const zero=projectRegisteredAvailability(product,variant,snapshot);
 assert(zero.kind==='observed'&&zero.planningBalance===0,'explicit zero is observed');
 const noDemand=projectRegisteredAvailability(product,variant,{...snapshot,balances:[{...snapshot.balances[0],quantity:12}]});
 assert(noDemand.kind==='observed'&&noDemand.committed===0&&noDemand.planningBalance===12,'identities without demand included');
 const invalid=projectRegisteredAvailability(product,variant,{...snapshot,balances:[{...snapshot.balances[0],quantity:null}]});
 assert(invalid.kind==='unknown','invalid row does not become zero');
 assert((await prepareRegisteredAvailability('Tem 3 caixas de trufa artesanal 30g Brigadeiro disponíveis?',reader))?.reply===null,'packages not converted');
 assert((await prepareRegisteredAvailability('Tem trufa artesanal 30g de morango disponível?',reader))?.reason.includes('Confira a variante'),'inactive flavor not substituted');
 assert((await prepareRegisteredAvailability('Tem 100 trufas artesanais 30g Brigadeiro e Morango disponíveis?',reader))?.reply===null,'mixed active/inactive flavor not substituted');
 assert((await prepareRegisteredAvailability('Tem trufa 30g disponível?',reader))?.reason.includes('não identificado de forma única'),'ambiguous product not substituted');
 const failed=await prepareRegisteredAvailability(question,{...reader,snapshot:async()=>{throw Error('read failure')}});
 assert(failed?.reply===null&&failed.reason.includes('Não foi possível'),'read failure distinguished');
 const catalogFirst=await prepareRegisteredAvailability('Quais sabores de trufa artesanal 30g estão disponíveis?',reader);
 assert(catalogFirst?.reply?.includes('Brigadeiro')&&catalogFirst.reply.includes('Beijinho')&&!catalogFirst.reply.includes('Morango')&&catalogFirst.reply.includes('Preciso conferir'),'active catalog not FAQ, no promise');
 variants=variants.map(v=>v.id==='b'?{...v,is_active:false}:v);
 const catalogSecond=await prepareRegisteredAvailability('Quais sabores de trufa artesanal 30g estão disponíveis?',reader);
 assert(catalogSecond?.reply?.includes('Brigadeiro')&&!catalogSecond.reply.includes('Beijinho'),'catalog update reflected without cache');
 const before=reads;
 assert((await suggestCrmReplyFromContext(context(question+' Qual o preço?'),options)).reply===null&&reads===before,'mixed price/stock not silently answered');
 assert((await suggestCrmReplyFromContext(context(question),{...options,decision:{shouldReply:false,reason:'Sem resposta'} as any})).reply===null&&reads===before,'operator decision preserved');
 catalog=[{...product,is_active:false},other];variants=[];
 assert(resolveAvailabilityProduct(catalog,'Tem trufa artesanal 30g?').length===0,'inactive product excluded');
 // CRM20: real question shape, synthetic balances; no model or commercial writer.
 const alfajor:AvailabilityProduct={...product,id:'a',name:'ALFAJOR ARTESANAL 60G DOCE DE LEITE',sku:'ALF-060-M'};
 const white:AvailabilityVariant={...variant,id:'aw',product_id:'a',variant_name:'Chocolate Branco',sku:'ALF-BR'};
 const dark:AvailabilityVariant={...white,id:'ad',variant_name:'Chocolate Meio Amargo',sku:'ALF-MA'};
 const unavailable:AvailabilityVariant={...white,id:'ax',variant_name:'Outra opção',is_active:false};
 const alfSnapshot:AvailabilitySnapshot={
  balances:[{id:'aw-bal',product_id:'a',variant_id:'aw',quantity:100,updated_at:null}],
  demand:[{id:'aw-demand',product_id:'a',variant_id:'aw',quantity:20,order:{status:'pendente',operational_status:'todo',deleted_at:null}}],
  incidents:[{id:'aw-incident',product_id:'a',variant_id:'aw'}],readAt:'2026-12-14T15:00:00Z'
 };
 let alfReads=0;
 const alfReader:AvailabilityReader={catalog:async()=>[alfajor],variants:async()=>[white,dark,unavailable],snapshot:async()=>{alfReads++;return alfSnapshot}};
 const short=await suggestCrmReplyFromContext(context('Bom dia\nTem alfajor'),{...options,localOnly:true,availabilityLookup:q=>prepareRegisteredAvailability(q,alfReader)});
 assert(short.reply?.includes('Chocolate Branco')&&short.reply.includes('Chocolate Meio Amargo')&&short.reply.includes('Qual quantidade')&&short.reply.includes('Vou conferir')&&!short.reply.includes('Outra opção'),'clarification uses active options without claiming availability');
 assert(short.reason.includes('saldo após demanda 80')&&short.reason.includes('ocorrência de falta')&&short.reason.includes('Chocolate Meio Amargo: saldo não confirmado')&&alfReads===1,'separate canonical variant observations; missing balance never becomes zero');
 assert(!short.reply.includes('80')&&!short.reply.includes('100'),'internal balance stays out of customer draft');
 const blocked=await prepareRegisteredAvailability('Tem alfajor?',{...alfReader,variants:async()=>[white,{...dark,variant_name:white.variant_name}]});
 assert(blocked?.reply===null&&alfReads===1,'ambiguous names do not prompt or query stock');
 const failure=await prepareRegisteredAvailability('Tem alfajor?',{...alfReader,snapshot:async()=>{throw Error('read failure')}});
 assert(failure?.reply===null&&failure.reason.includes('Não foi possível'),'source failure no invented availability');
 // CRM20: distinguish the traded biscuit from the finished sweet.
 const biscuit:AvailabilityProduct={...alfajor,id:'bis',name:'BISCOITO PARA ALFAJOR',category:'MATÉRIA PRIMA',is_manufactured:false};
 const traditional:AvailabilityVariant={...white,id:'bt',product_id:'bis',variant_name:'Tradicional'};
 const chocolate:AvailabilityVariant={...white,id:'bc',product_id:'bis',variant_name:'Chocolate'};
 const presentation={id:'p1',product_id:'bis',variant_id:'bt',name:'Pacote 22 un',commercial_unit_label:'pacote',conversion_factor:22,composition_mode:'single',is_active:true};
 const biscuitReader={catalog:async()=>[biscuit,alfajor],variants:async()=>[traditional,chocolate],presentations:async()=>[presentation,{...presentation,id:'p2',variant_id:'bc'}]};
 const biscuitResult=await prepareRegisteredBiscuitOptions(biscuitReader);
 assert(biscuitResult.reply?.includes('Tradicional — Pacote 22 un')&&biscuitResult.reply.includes('Chocolate — Pacote 22 un')&&biscuitResult.reply.includes('conferir a disponibilidade')&&!biscuitResult.reply.includes('60G'),'catalog options are distinct from finished sweet');
 assert((await prepareRegisteredBiscuitOptions({...biscuitReader,presentations:async()=>[{...presentation,variant_id:'missing'}]})).reply===null,'unlinked presentation blocked');
 assert((await prepareRegisteredBiscuitOptions({...biscuitReader,catalog:async()=>[alfajor]})).reply===null,'finished alfajor never substituted');
 let biscuitReads=0,finishedReads=0;
 const biscuitOptions={...options,localOnly:true,commercialCatalogLookup:async()=>null,biscuitLookup:async()=>{biscuitReads++;return biscuitResult;},priceLookup:async()=>{finishedReads++;return null;},availabilityLookup:async()=>{finishedReads++;return null;}};
 const realShape=context('Olá boa tarde\nConsegui o contato de vocês\nGostaria de saber se tem bolacha pra alfajor\nSou aqui de cachoeirinha');
 const recognized=await suggestCrmReplyFromContext(realShape,biscuitOptions);
 assert(recognized.reply===biscuitResult.reply&&biscuitReads===1&&finishedReads===0,'natural request resolves traded input without model or finished-stock reader');
 for(const query of ['Quanto custa bolacha pra alfajor?','Tem bolacha pra alfajor?\nQual o frete?','Não quero bolacha pra alfajor','Tem bolacha pra alfajor e alfajor pronto?']){
   const blocked=await suggestCrmReplyFromContext(context(query),biscuitOptions);
   assert(blocked.reply===null&&biscuitReads===1&&finishedReads===0,'mixed or unsupported request must not quote finished sweet');
 }
 // Generic catalogue route uses current identities, not an exhaustive hardcoded family list.
 const glucose:AvailabilityProduct={...biscuit,id:'788f7d5a-276c-49c8-8171-cccf7621e2fe',name:'GLUCOSE DE MILHO',sku:'GLU-M',unit:'un'};
 const g1:AvailabilityVariant={...traditional,product_id:glucose.id,id:'g1',variant_name:'1 kg',sku:'GLU1'};
 const productionOnly:AvailabilityVariant={...g1,id:'222c4ec7-45da-4a1c-961e-d61ac2a914d4',variant_name:'75 kg',sku:'GLU75'};
 const packaging:AvailabilityProduct={...biscuit,id:'packaging',name:'CAIXA DE PAPELÃO',sku:'CX-1',category:'Embalagens',variation_mode:'sem_variacao'};
 const internal:AvailabilityProduct={...glucose,id:'internal',name:'GLUCOSE INTERMEDIARIA',is_intermediate:true};
 const dehydrated:AvailabilityProduct={...glucose,id:'dry',name:'GLUCOSE DE MILHO DESIDRATADA',sku:'DRY',variation_mode:'sem_variacao'};
 const catalogReader={
   catalog:async()=>[glucose,packaging,internal,{...dehydrated,is_active:false}],
   variants:async()=>[g1,productionOnly,{...g1,id:'inactive-g',variant_name:'5 kg',is_active:false}],
   presentations:async()=>[{...presentation,product_id:glucose.id,variant_id:g1.id,name:'Pote de 1 kg',commercial_unit_label:'pote',conversion_factor:1},{...presentation,id:'restricted',product_id:glucose.id,variant_id:productionOnly.id,name:'75 kg'},{...presentation,id:'composite',product_id:glucose.id,variant_id:null,composition_mode:'composite'}]
 };
 const discovery=await prepareRegisteredCommercialCatalog('glucose',catalogReader);
 assert(discovery?.reply===null&&discovery.reason.includes('GLUCOSE DE MILHO')&&discovery.reason.includes('Pote de 1 kg')&&!discovery.reason.includes('75 kg')&&!discovery.reason.includes('5 kg')&&discovery.reason.includes('não reconciliadas: 2'),'generic catalogue preserves sale restriction, physical identity and composite limitation');
 const ambiguousCatalog=await prepareRegisteredCommercialCatalog('glucose',{...catalogReader,catalog:async()=>[glucose,dehydrated,internal]});
 assert(ambiguousCatalog?.reply===null&&ambiguousCatalog.reason.includes('2 candidatos')&&!ambiguousCatalog.reason.includes('INTERMEDIARIA'),'ambiguous families remain candidates');
 assert((await prepareRegisteredCommercialCatalog('glucose 75 kg',catalogReader))===null,'production-only variant cannot identify an offer');
 assert((await prepareRegisteredCommercialCatalog('papelão',{...catalogReader,presentations:async()=>[]}))?.reason.includes('confirme oferta'),'internal product never offered automatically');
 for(const bad of [['Tem glucose e açúcar?'],['Não tem glucose'],['Tem glucose?','Qual o frete?'],['Tem glucose?','Tem chocolate?']])assert(parseCrmCatalogDiscovery(bad)===null,'mixed intent not a generic lookup');
 assert(parseCrmCatalogDiscovery(['Olá boa tarde','Consegui o contato de vocês','Gostaria de saber se tem glucose','Sou aqui de cachoeirinha'])==='glucose','complete pending block recognizes catalogue query');
 let genericReads=0;
 const generic=await suggestCrmReplyFromContext(context('Vocês vendem glucose?'),{...options,localOnly:true,knowledgeFetcher:async()=>[],commercialCatalogLookup:async q=>{genericReads++;return prepareRegisteredCommercialCatalog(q,catalogReader);}});
 assert(generic.reply===null&&generic.reason.includes('GLUCOSE DE MILHO')&&genericReads===1,'local fallback uses catalogue without external model');
 // A04: canonical composition explanation, no quote or commercial writer.
 const mix={...presentation,id:'mix',product_id:alfajor.id,variant_id:null,name:'Bandeja mista',commercial_unit_label:'bandeja',conversion_factor:18,composition_mode:'composite'};
 const mixParts=[{id:'m1',presentation_id:mix.id,product_id:alfajor.id,variant_id:white.id,quantity:9},{id:'m2',presentation_id:mix.id,product_id:alfajor.id,variant_id:dark.id,quantity:9}];
 const describe=(parts=mixParts,shape=mix,ps=[alfajor],vs=[white,dark])=>describeRegisteredComposite(alfajor,shape,parts,ps,vs);
 const mixDescription=describe();
 assert(mixDescription?.includes('9 un Chocolate Branco')&&mixDescription.includes('9 un Chocolate Meio Amargo'),'canonical mixed presentation composition');
 assert(describe(mixParts,{...mix,conversion_factor:19})===null,'incorrect total rejected');
 assert(describe([mixParts[0],{...mixParts[1],variant_id:white.id}])===null,'duplicate physical component rejected');
 assert(describe(mixParts,mix,[alfajor],[white,{...dark,is_active:false}])===null,'inactive component rejected');
 assert(describe(mixParts,mix,[{...alfajor,is_intermediate:true}])===null,'internal intermediate not offered');
 assert(describe([{...mixParts[0],quantity:0},mixParts[1]])===null,'invalid component quantity rejected');
 assert(describeRegisteredComposite(glucose,{...mix,product_id:glucose.id,conversion_factor:1},[{...mixParts[0],product_id:glucose.id,variant_id:productionOnly.id,quantity:1}],[glucose],[productionOnly])===null,'restricted production variant rejected');
 let mixReads=0;
 const mixedCatalog=await prepareRegisteredCommercialCatalog('alfajor',{
   catalog:async()=>[alfajor],variants:async()=>[white,dark],presentations:async()=>[mix],
   components:async ids=>{mixReads++;assert(ids.length===1&&ids[0]===mix.id,'component query bounded by presentation');return mixParts;}
 });
 assert(mixedCatalog?.reply===null&&mixedCatalog.reason.includes('Apresentações compostas reconciliadas (1)')&&mixedCatalog.reason.includes('9 un Chocolate Branco')&&mixedCatalog.reason.includes('confirme oferta')&&mixReads===1,'composition evidence for operator only');
 const missingMix=await prepareRegisteredCommercialCatalog('alfajor',{catalog:async()=>[alfajor],variants:async()=>[white,dark],presentations:async()=>[mix],components:async()=>[]});
 assert(missingMix?.reply===null&&missingMix.reason.includes('Apresentações compostas reconciliadas (0)')&&missingMix.reason.includes('não reconciliadas: 1'),'missing component evidence does not become a valid composition');
 // A05: source absence and source failure do not become a commercial price.
 const noPrice=await prepareRegisteredCommercialCatalog('glucose',{...catalogReader,priceRows:async()=>[{id:glucose.id,name:glucose.name,is_active:true,attributes:null}]});
 assert(noPrice?.reply===null&&noPrice.reason.includes('sem tabela específica registrada')&&!noPrice.reason.includes('R$'),'catalogue discovery cannot quote unapproved price');
 const priceUnavailable=await prepareRegisteredCommercialCatalog('glucose',{...catalogReader,priceRows:async()=>{throw Error('source unavailable')}});
 assert(priceUnavailable?.reply===null&&priceUnavailable.reason.includes('GLUCOSE DE MILHO')&&priceUnavailable.reason.includes('leitura da fonte indisponível'),'price failure preserves catalogue evidence');
 // A05.2: reuse the sale form default without promoting it to an approved quote.
 const pricedBiscuit={...biscuit,price:null};
 const pricedTrad={...traditional,price_override:0.25};
 const packageRef=describeCatalogDefaultPrice(pricedBiscuit,pricedTrad,presentation);
 assert(packageRef?.includes('5,50')&&packageRef.includes('Tradicional')&&packageRef.includes('Pacote 22 un')&&packageRef.includes('não preço aprovado'),'physical override multiplied by canonical sale factor');
 assert(describeCatalogDefaultPrice(pricedBiscuit,pricedTrad,null)?.includes('0,25'),'physical unit explicitly labeled');
 assert(describeCatalogDefaultPrice(pricedBiscuit,{...pricedTrad,price_override:0},presentation)===null,'zero override is not replaced');
 assert(describeCatalogDefaultPrice(pricedBiscuit,pricedTrad,{...presentation,variant_id:chocolate.id})===null,'presentation belonging to another variant rejected');
 assert(describeCatalogDefaultPrice(pricedBiscuit,pricedTrad,{...presentation,composition_mode:'composite'})===null,'no composite price inference');
 assert(describeCatalogDefaultPrice(glucose,productionOnly,null)===null,'production-only identity stays blocked');
 const gd={...glucose,id:'92088a70-8cc0-40ef-a39d-564603df6866',variation_mode:'sem_variacao' as const,price:0.01999};
 const gdPresentation={...presentation,id:'8dd3b126-36bd-4bb2-a695-bdbfefdc8507',product_id:gd.id,variant_id:null,conversion_factor:1,name:'GD2',commercial_unit_label:'saco'};
 assert(describeCatalogDefaultPrice(gd,null,gdPresentation)?.includes('449,00')&&describeCatalogDefaultPrice(gd,null,gdPresentation)?.includes('laboratório'),'GD2 canonical lab reference explicitly identified');
 const am={...gd,id:'c177f332-a1c7-4276-9cef-7b81af920174'};
 const amPresentation={...gdPresentation,id:'a3400000-0000-4000-8000-000000002400',product_id:am.id};
 const negotiated=describeCatalogDefaultPrice(am,null,amPresentation);
 assert(negotiated?.includes('negociado')&&!negotiated.includes('R$'),'AM3 requires negotiated price, no physical price applied');
 const direct={...glucose,variation_mode:'sem_variacao' as const,price:0.01999};
 assert(describeCatalogDefaultPrice(direct,null,null)?.includes('0,01999'),'physical precision retained');
 const priceReader={catalog:async()=>[pricedBiscuit,alfajor],variants:async()=>[pricedTrad,chocolate],presentations:async()=>[presentation],priceRows:async()=>[{id:biscuit.id,name:biscuit.name,is_active:true,attributes:null}]};
 const priceEvidence=await prepareRegisteredCommercialCatalog('biscoito para alfajor',priceReader);
 assert(priceEvidence?.reply===null&&priceEvidence.reason.includes('5,50')&&priceEvidence.reason.includes('Não são cotação vigente'),'default price kept as internal reference');
 const unknownPrice=await prepareRegisteredCommercialCatalog('biscoito para alfajor',{...priceReader,priceRows:async()=>[]});
 assert(unknownPrice?.reply===null&&!unknownPrice.reason.includes('5,50'),'unreconciled official source never authorizes default display');
 assert(parseCrmCatalogPriceDiscovery(['Quanto custa bolacha pra alfajor?'])==='biscoito para alfajor','explicit input alias not finished sweet');
 assert(parseCrmCatalogPriceDiscovery(['Bom dia','Qual o preço da glucose?'])==='glucose','simple price question with greeting');
 for(const bad of [['Quanto custa 100 trufas?'],['Qual o preço da glucose?','Qual o frete?'],['Qual o preço de atacado da glucose?'],['Qual o mesmo preço da glucose?']])assert(parseCrmCatalogPriceDiscovery(bad)===null,'mixed, quantity or negotiated price route preserved');
 let priceDiscoveryReads=0;
 const localBiscuitPrice=await suggestCrmReplyFromContext(context('Quanto custa bolacha pra alfajor?'),{...biscuitOptions,commercialCatalogLookup:async q=>{priceDiscoveryReads++;return prepareRegisteredCommercialCatalog(q,priceReader);}});
 assert(localBiscuitPrice.reply===null&&localBiscuitPrice.reason.includes('5,50')&&priceDiscoveryReads===1&&finishedReads===0,'input price evidence does not cross into finished-sweet quote');
 const directReader={catalog:async()=>[direct],variants:async()=>[],presentations:async()=>[],priceRows:async()=>[{id:direct.id,name:direct.name,is_active:true,attributes:null}]};
 let genericPriceReads=0;
 const localGenericPrice=await suggestCrmReplyFromContext(context('Qual o preço da glucose?'),{...options,localOnly:true,priceLookup:async()=>null,commercialCatalogLookup:async q=>{genericPriceReads++;return prepareRegisteredCommercialCatalog(q,directReader);}});
 assert(localGenericPrice.reply===null&&localGenericPrice.reason.includes('0,01999')&&genericPriceReads===1,'generic price question reaches internal evidence, no model');
 const cb={...pricedBiscuit,id:'c70dd4b4-bc59-4d88-81ef-1a8c47315560'};
 const cbVariant={...pricedTrad,product_id:cb.id,id:'f6588f52-6e28-4ce9-b492-a95c847d5c0c'};
 const cbPresentation={...gdPresentation,id:'c8b30000-0000-4000-8000-000000000001',product_id:cb.id,variant_id:cbVariant.id};
 assert(describeCatalogDefaultPrice(cb,cbVariant,cbPresentation)?.includes('preço negociado'),'CB3 uses negotiated price rather than gram reference');
 // B01: exact commercial identity, physical projection and limiting component.
 const b01Snapshot:AvailabilitySnapshot={
   balances:[{id:'bw',product_id:alfajor.id,variant_id:white.id,quantity:920,updated_at:'2026-12-11T10:00:00Z'},{id:'bd',product_id:alfajor.id,variant_id:dark.id,quantity:650,updated_at:'2026-12-11T10:00:00Z'}],
   demand:[{id:'dw',product_id:alfajor.id,variant_id:white.id,quantity:20,order:{status:'pendente',operational_status:'todo',deleted_at:null}},{id:'dd',product_id:alfajor.id,variant_id:dark.id,quantity:20,order:{status:'pendente',operational_status:'todo',deleted_at:null}}],
   incidents:[],readAt:'2026-12-11T12:00:00Z'
 };
 const simple={...mix,id:'single',name:'Bandeja branca 18',variant_id:white.id,composition_mode:'single'};
 let stockReads=0;
 const b01Reader:AvailabilityReader={catalog:async()=>[alfajor],variants:async()=>[white,dark],presentations:async()=>[mix,simple],components:async id=>{assert(id===mix.id,'components read by exact presentation');return mixParts;},snapshot:async()=>{stockReads++;return b01Snapshot;}};
 const b01Query='Estoque da apresentação Bandeja mista';
 const projection=await suggestCrmReplyFromContext(context(b01Query),{...options,localOnly:true,availabilityLookup:q=>prepareRegisteredAvailability(q,b01Reader)});
 assert(projection.reply===null&&projection.reason.includes('70 apresentações completas')&&projection.reason.includes('saldo após demanda 900')&&projection.reason.includes('saldo após demanda 630')&&stockReads===1,'canonical mixed projection uses limiting component and one product snapshot, no outbound draft');
 const insufficient=await prepareRegisteredAvailability('Disponibilidade de 71 da apresentação Bandeja mista',b01Reader);
 assert(insufficient?.reply===null&&insufficient.reason.includes('faltam 1 apresentações completas'),'requested commercial quantity compared without reservation');
 const sufficient=await prepareRegisteredAvailability('Disponibilidade de 70 da apresentação Bandeja mista',b01Reader);
 assert(sufficient?.reason.includes('comporta a quantidade informada'),'exact boundary');
 const singleProjection=await prepareRegisteredAvailability('Estoque da apresentação Bandeja branca 18',b01Reader);
 assert(singleProjection?.reason.includes('50 apresentações completas'),'simple presentation factor and correct variant');
 const missingComponent=await prepareRegisteredAvailability(b01Query,{...b01Reader,snapshot:async()=>({...b01Snapshot,balances:[b01Snapshot.balances[0]]})});
 assert(missingComponent?.reply===null&&missingComponent.reason.includes('Capacidade completa não confirmada')&&!missingComponent.reason.includes('Capacidade teórica'),'missing stock never becomes zero');
 const zeroComponent=await prepareRegisteredAvailability(b01Query,{...b01Reader,snapshot:async()=>({...b01Snapshot,balances:[b01Snapshot.balances[0],{...b01Snapshot.balances[1],quantity:0}]})});
 assert(zeroComponent?.reason.includes('0 apresentações completas'),'negative planning balance clamps to zero capacity');
 const incident=await prepareRegisteredAvailability(b01Query,{...b01Reader,snapshot:async()=>({...b01Snapshot,incidents:[{id:'incident',product_id:alfajor.id,variant_id:dark.id}]})});
 assert(incident?.reason.includes('Capacidade completa não confirmada')&&!incident.reason.includes('Capacidade teórica'),'incident prevents complete projection');
 const previousReads=stockReads;
 const duplicate=await prepareRegisteredAvailability(b01Query,{...b01Reader,presentations:async()=>[mix,{...mix,id:'duplicate'}]});
 assert(duplicate?.reason.includes('ambíguo')&&stockReads===previousReads,'duplicate name does not select or read stock');
 const mismatch=await prepareRegisteredAvailability(b01Query,{...b01Reader,components:async()=>[{...mixParts[0],quantity:8},mixParts[1]]});
 assert(mismatch?.reason.includes('Nenhuma capacidade foi presumida')&&stockReads===previousReads,'invalid physical composition rejected before stock');
 const inactive=await prepareRegisteredAvailability(b01Query,{...b01Reader,variants:async()=>[white,{...dark,is_active:false}]});
 assert(inactive?.reason.includes('Nenhuma capacidade foi presumida')&&stockReads===previousReads,'inactive component not projected');
 const inputOnly=await prepareRegisteredPresentationAvailability({name:'Pacote 22 un',quantity:null},{...b01Reader,catalog:async()=>[biscuit],presentations:async()=>[presentation]});
 assert(inputOnly.reason.includes('não localizada')&&stockReads===previousReads,'finished product scope excludes inputs');
 const readFailure=await prepareRegisteredAvailability(b01Query,{...b01Reader,snapshot:async()=>{throw Error('offline')}});
 assert(readFailure?.reason.includes('Nenhuma capacidade foi presumida'),'failed source does not return capacity');
 assert(parseRegisteredPresentationStockQuestion('Disponibilidade de 0 da apresentação Bandeja mista')===null,'invalid quantity not inferred');
 assert((await suggestCrmReplyFromContext(context(b01Query+'? Qual o preço?'),{...options,localOnly:true,availabilityLookup:q=>prepareRegisteredAvailability(q,b01Reader)})).reply===null&&stockReads===previousReads,'mixed live-data request not simplified');
 // B02: exact sale unit, official tier and stock evidence remain independent.
 const tiers=[{min_qty:1,max_qty:1,price_brl:35},{min_qty:2,max_qty:10,price_brl:32},{min_qty:11,max_qty:25,price_brl:31},{min_qty:26,max_qty:50,price_brl:30},{min_qty:51,max_qty:100,price_brl:29},{min_qty:101,max_qty:null,price_brl:27.5}].map((t,i)=>({...t,level:i?'atacado_'+i:'varejo'}));
 const approvedTable={version:1,channel:'whatsapp_direto',approved_on:'2026-11-04',valid_from:'2026-11-04',valid_until:null,unit:'bandeja' as const,prices:tiers};
 const approvedRow={id:alfajor.id,name:alfajor.name,is_active:true,deleted_at:null,attributes:{crm_direct_whatsapp_price_table:approvedTable}};
 let pricingReads=0;
 const b02Reader:AvailabilityReader={...b01Reader,priceRows:async()=>{pricingReads++;return [approvedRow];}};
 const combinedQuestion='Estoque e preço de 11 da apresentação Bandeja mista';
 const b02Options={...options,localOnly:true,availabilityLookup:(q:string)=>prepareRegisteredAvailability(q,b02Reader)};
 const combined=await suggestCrmReplyFromContext(context(combinedQuestion),b02Options);
 assert(combined.reply===null&&combined.reason.includes('70 apresentações completas')&&combined.reason.includes('11 bandeja(s) a R$ 31,00')&&combined.reason.includes('R$ 341,00')&&combined.reason.includes('Frete e demais condições não incluídos')&&pricingReads===1,'stock and exact approved tier combined in internal evidence');
 const insufficientPrice=await prepareRegisteredAvailability('Disponibilidade e preço de 80 da apresentação Bandeja mista',b02Reader);
 assert(insufficientPrice?.reply===null&&insufficientPrice.reason.includes('faltam 10 apresentações completas')&&insufficientPrice.reason.includes('R$ 2320,00')&&insufficientPrice.reason.includes('não apresentar como oferta disponível'),'insufficient stock is explicit, price not a feasible offer');
 const wrongUnit=describePresentationPriceReference([approvedRow],alfajor,{...mix,commercial_unit_label:'caixa'},11,[alfajor.id],'2026-12-14');
 assert(!wrongUnit.includes('R$'),'same factor but different unit is not a price equivalence');
 assert(!describePresentationPriceReference([approvedRow],alfajor,{...mix,conversion_factor:36},11,[alfajor.id],'2026-12-14').includes('R$'),'different factor never converted');
 assert(!describePresentationPriceReference([approvedRow],alfajor,mix,11,[alfajor.id,other.id],'2026-12-14').includes('R$'),'cross-product composition not priced by master table');
 assert(!describePresentationPriceReference([approvedRow,approvedRow],alfajor,mix,11,[alfajor.id],'2026-12-14').includes('R$'),'duplicate price source blocked');
 assert(!describePresentationPriceReference([{...approvedRow,id:'different'}],alfajor,mix,11,[alfajor.id],'2026-12-14').includes('R$'),'wrong price identity blocked');
 assert(!describePresentationPriceReference([approvedRow],alfajor,mix,11,[alfajor.id],'2026-11-03').includes('R$'),'future table excluded');
 const expired={...approvedRow,attributes:{crm_direct_whatsapp_price_table:{...approvedTable,valid_until:'2026-11-30'}}};
 assert(!describePresentationPriceReference([expired],alfajor,mix,11,[alfajor.id],'2026-12-14').includes('R$'),'expired table excluded');
 const unavailablePrice=await prepareRegisteredAvailability(combinedQuestion,{...b02Reader,priceRows:async()=>{throw Error('offline')}});
 assert(unavailablePrice?.reason.includes('70 apresentações completas')&&unavailablePrice.reason.includes('nenhum total calculado'),'stock evidence retained if price read fails');
 const beforePricing=pricingReads;
 const missingStock=await prepareRegisteredAvailability(combinedQuestion,{...b02Reader,snapshot:async()=>({...b01Snapshot,balances:[b01Snapshot.balances[0]]})});
 assert(missingStock?.reason.includes('Capacidade completa não confirmada')&&pricingReads===beforePricing,'unresolved stock does not generate a joint calculation');
 for(const q of ['Estoque e preço de 0 da apresentação Bandeja mista','Estoque e preço de 2,5 da apresentação Bandeja mista','Estoque e preço de 11 da apresentação Bandeja mista com frete','Estoque e preço de 11 da apresentação Bandeja mista? Qual o desconto?'])assert(parseRegisteredPresentationPriceQuestion(q)===null,'mixed or invalid joint inquiry rejected');
 const priorContext=context(combinedQuestion);
 const negotiatedContext={...priorContext,messages:[{...priorContext.messages[0],direction:'outbound' as const,sender:'agent' as const,content:'Valor combinado: R$ 300,00'},...priorContext.messages]};
 const negotiatedProjection=await suggestCrmReplyFromContext(negotiatedContext,b02Options);
 assert(negotiatedProjection.reply===null&&negotiatedProjection.reason.includes('referência comercial anterior')&&pricingReads===beforePricing,'previous commercial terms protected');
 const deniedProjection=await suggestCrmReplyFromContext(context(combinedQuestion),{...b02Options,decision:{shouldReply:false,reason:'Sem resposta'} as any});
 assert(deniedProjection.reply===null&&pricingReads===beforePricing,'operator decision respected');
 // B03: reuse the tier optimizer without exceeding the physical capacity.
 const budgetQuestion='Orçamento de R$ 500 para a apresentação Bandeja mista';
 const budgetReadsBefore=pricingReads;
 const budgetProjection=await suggestCrmReplyFromContext(context(budgetQuestion),b02Options);
 assert(budgetProjection.reply===null&&budgetProjection.reason.includes('16 apresentações completas a R$ 31,00')&&budgetProjection.reason.includes('subtotal R$ 496,00')&&budgetProjection.reason.includes('saldo do orçamento R$ 4,00')&&budgetProjection.reason.includes('70 apresentações completas')&&pricingReads===budgetReadsBefore+1,'budget and physical stock intersect, operator-only evidence');
 const stockLimited=await prepareRegisteredAvailability('Orçamento de R$ 3000 para a apresentação Bandeja mista',b02Reader);
 assert(stockLimited?.reason.includes('70 apresentações completas a R$ 29,00')&&stockLimited.reason.includes('subtotal R$ 2030,00')&&stockLimited.reason.includes('saldo do orçamento R$ 970,00'),'quantity bounded by the limiting component, applicable tier repriced');
 const smallBudget=await prepareRegisteredAvailability('Orçamento de R$ 34,99 para a apresentação Bandeja mista',b02Reader);
 assert(smallBudget?.reason.includes('Nenhuma apresentação completa cabe simultaneamente'),'insufficient budget does not become an offer');
 const zeroBudgetStock=await prepareRegisteredAvailability(budgetQuestion,{...b02Reader,snapshot:async()=>({...b01Snapshot,balances:[b01Snapshot.balances[0],{...b01Snapshot.balances[1],quantity:0}]})});
 assert(zeroBudgetStock?.reason.includes('Nenhuma apresentação completa cabe simultaneamente')&&zeroBudgetStock.reason.includes('0 apresentações completas'),'confirmed zero stock distinct from missing stock');
 const budgetBeforeMissing=pricingReads;
 const unknownBudgetStock=await prepareRegisteredAvailability(budgetQuestion,{...b02Reader,snapshot:async()=>({...b01Snapshot,balances:[b01Snapshot.balances[0]]})});
 assert(unknownBudgetStock?.reason.includes('Capacidade completa não confirmada')&&pricingReads===budgetBeforeMissing,'missing component never produces budget alternatives');
 const offlineBudgetPrice=await prepareRegisteredAvailability(budgetQuestion,{...b02Reader,priceRows:async()=>{throw Error('offline')}});
 assert(offlineBudgetPrice?.reason.includes('70 apresentações completas')&&offlineBudgetPrice.reason.includes('nenhuma alternativa de orçamento calculada'),'price read failure preserves verified stock evidence');
 assert(describePresentationBudgetReference([approvedRow],alfajor,{...mix,commercial_unit_label:'caixa'},50000,70,[alfajor.id],'2026-12-14').includes('nenhuma alternativa calculada'),'same factor does not authorize another commercial unit');
 assert(describePresentationBudgetReference([expired],alfajor,mix,50000,70,[alfajor.id],'2026-12-14').includes('nenhuma alternativa calculada'),'expired table not used for budget');
 assert(describePresentationBudgetReference([approvedRow,approvedRow],alfajor,mix,50000,70,[alfajor.id],'2026-12-14').includes('nenhuma alternativa calculada'),'duplicate source not used');
 assert(describePresentationBudgetReference([approvedRow],alfajor,mix,50000,70,[alfajor.id,other.id],'2026-12-14').includes('nenhuma alternativa calculada'),'cross-product composition not priced as master');
 assert(parseRegisteredPresentationBudgetQuestion('Orçamento de R$ 500,50 para a apresentação Bandeja mista')?.budgetCents===50050,'exact cents parsed');
 for(const q of ['Orçamento de R$ 0 para a apresentação Bandeja mista','Orçamento de R$ 1.000 para a apresentação Bandeja mista','Orçamento de R$ 500 para a apresentação Bandeja mista com frete','Orçamento de R$ 500 para a apresentação Bandeja mista? E o desconto?'])assert(parseRegisteredPresentationBudgetQuestion(q)===null,'unsupported or mixed budget not simplified');
 const priorBudget=context(budgetQuestion);
 const budgetWithTerms={...priorBudget,messages:[{...priorBudget.messages[0],direction:'outbound' as const,sender:'agent' as const,content:'Valor combinado: R$ 300,00'},...priorBudget.messages]};
 const negotiatedBudget=await suggestCrmReplyFromContext(budgetWithTerms,b02Options);
 assert(negotiatedBudget.reply===null&&negotiatedBudget.reason.includes('referência comercial anterior')&&pricingReads===budgetBeforeMissing,'negotiated reference preserved without another price read');
 const deniedBudget=await suggestCrmReplyFromContext(context(budgetQuestion),{...b02Options,decision:{shouldReply:false,reason:'Sem resposta'} as any});
 assert(deniedBudget.reply===null&&pricingReads===budgetBeforeMissing,'no-action decision preserved');
 // B03.2: two explicit presentations consume the same physical stock once.
 const mixQuestion='Orçamento de R$ 3000 para as apresentações Bandeja mista; Bandeja branca 18';
 let sharedStockReads=0,sharedVariantReads=0;
 const sharedReader:AvailabilityReader={...b02Reader,snapshot:async()=>{sharedStockReads++;return b01Snapshot;},variants:async()=>{sharedVariantReads++;return [white,dark];}};
 const sharedOptions={...options,localOnly:true,availabilityLookup:(q:string)=>prepareRegisteredAvailability(q,sharedReader)};
 const shared=await suggestCrmReplyFromContext(context(mixQuestion),sharedOptions);
 assert(shared.reply===null&&shared.reason.includes('Bandeja mista — 70 a R$ 29,00')&&shared.reason.includes('Bandeja branca 18 — 15 a R$ 29,00')&&shared.reason.includes('Total dos produtos R$ 2465,00')&&shared.reason.includes('saldo do orçamento R$ 535,00')&&shared.reason.includes('consumo 900 de 900')&&shared.reason.includes('consumo 630 de 630')&&shared.reason.includes('quantidade comercial conjunta')&&sharedStockReads===1&&sharedVariantReads===1,'shared physical inventory and combined family tier, no duplicate reads');
 const balanced=await prepareRegisteredAvailability('Orçamento de R$ 500 para as apresentações Bandeja mista; Bandeja branca 18',sharedReader);
 assert(balanced?.reason.includes('Bandeja mista — 8 a R$ 31,00')&&balanced.reason.includes('Bandeja branca 18 — 8 a R$ 31,00')&&balanced.reason.includes('Total dos produtos R$ 496,00')&&balanced.reason.includes('consumo 216 de 900'),'balanced tie, same-product aggregated tier');
 const unitPresentation={...simple,id:'trufa-un',product_id:product.id,variant_id:variant.id,name:'Trufa brigadeiro avulsa',commercial_unit_label:'un',conversion_factor:1};
 const unitPrices=[140,130,125,120,115,110];
 const qtyTiers=[[1,20],[21,200],[201,500],[501,1000],[1001,2000],[2001,null]] as const;
 const trufaTable={...approvedTable,unit:'unit' as const,prices:qtyTiers.map(([min_qty,max_qty],i)=>({min_qty,max_qty,price_brl:unitPrices[i]/100,level:i?'atacado_'+i:'varejo'}))};
 const trufaRow={...approvedRow,id:product.id,name:product.name,attributes:{crm_direct_whatsapp_price_table:trufaTable}};
 const trufaStock:AvailabilitySnapshot={balances:[{id:'trufabal',product_id:product.id,variant_id:variant.id,quantity:150,updated_at:'2026-12-11T10:00:00Z'}],demand:[],incidents:[],readAt:'2026-12-11T12:00:00Z'};
 const distinctReader:AvailabilityReader={...sharedReader,catalog:async()=>[alfajor,product],variants:async id=>id===alfajor.id?[white,dark]:[variant],presentations:async()=>[simple,unitPresentation],snapshot:async id=>id===alfajor.id?b01Snapshot:trufaStock,priceRows:async()=>[approvedRow,trufaRow]};
 const distinct=await prepareRegisteredAvailability('Orçamento de R$ 100 para as apresentações Bandeja branca 18; Trufa brigadeiro avulsa',distinctReader);
 assert(distinct?.reason.includes('Bandeja branca 18 — 1 a R$ 35,00')&&distinct.reason.includes('Trufa brigadeiro avulsa — 50 a R$ 1,30')&&distinct.reason.includes('Total dos produtos R$ 100,00')&&distinct.reason.includes('Faixas calculadas separadamente'),'distinct product tables respected');
 const noMix=await prepareRegisteredAvailability('Orçamento de R$ 30 para as apresentações Bandeja mista; Bandeja branca 18',sharedReader);
 assert(noMix?.reason.includes('Nenhuma composição com pelo menos uma de cada'),'cannot drop an explicitly requested presentation');
 const missingShared=await prepareRegisteredAvailability(mixQuestion,{...sharedReader,snapshot:async()=>({...b01Snapshot,balances:[b01Snapshot.balances[0]]})});
 assert(missingShared?.reason.includes('Capacidade conjunta não confirmada'),'unknown component prevents shared projection');
 const incidentShared=await prepareRegisteredAvailability(mixQuestion,{...sharedReader,snapshot:async()=>({...b01Snapshot,incidents:[{id:'mix-inc',product_id:alfajor.id,variant_id:dark.id}]})});
 assert(incidentShared?.reason.includes('Capacidade conjunta não confirmada'),'incident prevents projection');
 const expiredMix=await prepareRegisteredAvailability(mixQuestion,{...sharedReader,priceRows:async()=>[expired]});
 assert(expiredMix?.reason.includes('nenhuma composição calculada'),'expired table excluded');
 const ambiguousMix=await prepareRegisteredAvailability(mixQuestion,{...sharedReader,presentations:async()=>[mix,simple,{...simple,id:'duplicate'}]});
 assert(ambiguousMix?.reason.includes('não localizada de forma única'),'duplicate presentation name not chosen');
 const zeroMix=await prepareRegisteredAvailability(mixQuestion,{...sharedReader,snapshot:async()=>({...b01Snapshot,balances:[b01Snapshot.balances[0],{...b01Snapshot.balances[1],quantity:0}]})});
 assert(zeroMix?.reason.includes('Nenhuma composição com pelo menos uma de cada'),'confirmed zero differs from unknown');
 const budgetMixInput=parseRegisteredPresentationMixQuestion('Orçamento de R$ 500,50 para as apresentações Bandeja mista; Bandeja branca 18');
 assert(budgetMixInput?.budgetCents===50050&&budgetMixInput.names.length===2,'explicit exact mix parsed');
 for(const q of ['Orçamento de R$ 0 para as apresentações Bandeja mista; Bandeja branca 18','Orçamento de R$ 500 para as apresentações Bandeja mista; Bandeja mista','Orçamento de R$ 500 para as apresentações Bandeja mista; Bandeja branca 18; Outra','Orçamento de R$ 500 para as apresentações Bandeja mista; Bandeja branca 18 com frete'])assert(parseRegisteredPresentationMixQuestion(q)===null,'invalid, ambiguous or mixed request not simplified');
 const beforeMixNegotiated=sharedStockReads;
 const mixContext=context(mixQuestion);
 const negotiatedMix=await suggestCrmReplyFromContext({...mixContext,messages:[{...mixContext.messages[0],direction:'outbound' as const,sender:'agent' as const,content:'Valor combinado: R$ 300,00'},...mixContext.messages]},sharedOptions);
 assert(negotiatedMix.reply===null&&negotiatedMix.reason.includes('referência comercial anterior')&&sharedStockReads===beforeMixNegotiated,'previous negotiated terms preserved');
 const deniedMix=await suggestCrmReplyFromContext(mixContext,{...sharedOptions,decision:{shouldReply:false,reason:'Sem resposta'} as any});
 assert(deniedMix.reply===null&&sharedStockReads===beforeMixNegotiated,'operator decision preserved');
 assert((await prepareRegisteredPresentationMix({names:['Bandeja mista','Bandeja mista'],budgetCents:50000},sharedReader)).reason.includes('nenhuma composição calculada'),'duplicate direct request rejected');
 // B04: existing OP schedule is not current stock or a delivery promise.
 const plannedItem=(variant_id:string,planned_quantity:number)=>({product_id:alfajor.id,variant_id,planned_quantity});
 const b04Orders=[
   {id:'scheduled-op',product_id:alfajor.id,variant_id:white.id,target_quantity:380,status:'producao',physical_flow_mode:'production_facts',scheduled_date:'2099-12-31',items:[plannedItem(white.id,200),plannedItem(dark.id,180)],facts:[{product_id:alfajor.id,variant_id:white.id,quantity:20,status:'confirmed'},{product_id:alfajor.id,variant_id:dark.id,quantity:10,status:'reversed'}]},
   {id:'overdue-op',product_id:alfajor.id,variant_id:dark.id,target_quantity:900,status:'aberto',physical_flow_mode:'production_facts',scheduled_date:'2000-01-01',items:[plannedItem(dark.id,900)],facts:[]},
   {id:'undated-op',product_id:alfajor.id,variant_id:dark.id,target_quantity:450,status:'aberto',physical_flow_mode:'production_facts',scheduled_date:null,items:[plannedItem(dark.id,450)],facts:[]}
 ];
 const b04Plan={orders:b04Orders,componentCount:2,readAt:'2026-12-11T12:00:00Z'};
 let b04ProductionReads=0;
 const b04Reader:AvailabilityReader={...b01Reader,production:async()=>{b04ProductionReads++;return b04Plan;}};
 const b04Question='Produção programada de 100 da apresentação Bandeja mista';
 const b04Options={...options,localOnly:true,availabilityLookup:(q:string)=>prepareRegisteredAvailability(q,b04Reader)};
 const planned=await suggestCrmReplyFromContext(context(b04Question),b04Options);
 assert(planned.reply===null&&planned.reason.includes('Capacidade atual: 70 apresentações completas')&&planned.reason.includes('Capacidade teórica com produção de data vigente: 90 apresentações completas')&&planned.reason.includes('Ainda faltariam 10 apresentações completas')&&planned.reason.includes('vencida 900 un.')&&planned.reason.includes('sem data 450 un.')&&planned.reason.includes('produção restante com data vigente 180 un.')&&planned.reason.includes('Programação não é estoque')&&b04ProductionReads===2,'canonical remainder only, limiting component, current vs projected stock, no outbound draft');
 const covered=await prepareRegisteredAvailability('Produção programada de 90 da apresentação Bandeja mista',b04Reader);
 assert(covered?.reason.includes('O cenário programado comportaria a solicitação')&&covered.reason.includes('prazo de entrega'),'projection remains hypothetical at exact boundary');
 const noScheduled=await prepareRegisteredAvailability(b04Question,{...b04Reader,production:async()=>({...b04Plan,orders:[]})});
 assert(noScheduled?.reason.includes('Capacidade teórica com produção de data vigente: 70 apresentações completas')&&noScheduled.reason.includes('Ainda faltariam 30'),'observed empty plan distinct from unavailable plan');
 const negativeStock=await prepareRegisteredAvailability(b04Question,{...b04Reader,snapshot:async()=>({...b01Snapshot,balances:[{...b01Snapshot.balances[0],quantity:0},b01Snapshot.balances[1]]})});
 assert(negativeStock?.reason.includes('saldo projetado após demanda 160 un.')&&negativeStock.reason.includes('Capacidade teórica com produção de data vigente: 17 apresentações completas'),'negative planning balance must be offset before future supply');
 const unknownPlan=await prepareRegisteredAvailability(b04Question,{...b04Reader,production:async(_p,v)=>v===dark.id?{...b04Plan,orders:[{...b04Orders[0],physical_flow_mode:'legacy'}]}:b04Plan});
 assert(unknownPlan?.reason.includes('Capacidade futura não confirmada')&&!unknownPlan.reason.includes('Capacidade teórica com produção de data vigente:'),'unreconciled relevant OP blocks joint projection');
 const failedPlan=await prepareRegisteredAvailability(b04Question,{...b04Reader,production:async()=>{throw Error('offline')}});
 assert(failedPlan?.reason.includes('Capacidade futura não confirmada')&&failedPlan.reason.includes('70 apresentações completas'),'stock evidence survives production reader failure');
 const absentPlan=await prepareRegisteredAvailability(b04Question,b01Reader);
 assert(absentPlan?.reason.includes('Programação oficial indisponível'),'missing plan reader is not zero production');
 const beforeB04Unknown=b04ProductionReads;
 const unknownB04Stock=await prepareRegisteredAvailability(b04Question,{...b04Reader,snapshot:async()=>({...b01Snapshot,balances:[b01Snapshot.balances[0]]})});
 assert(unknownB04Stock?.reason.includes('Capacidade completa não confirmada')&&b04ProductionReads===beforeB04Unknown,'unknown stock prevents future projection');
 const incidentB04=await prepareRegisteredAvailability(b04Question,{...b04Reader,snapshot:async()=>({...b01Snapshot,incidents:[{id:'b04-incident',product_id:alfajor.id,variant_id:dark.id}]})});
 assert(incidentB04?.reason.includes('Capacidade completa não confirmada')&&b04ProductionReads===beforeB04Unknown,'open shortage incident prevents future projection');
 assert(parseRegisteredPresentationProductionQuestion(b04Question)?.quantity===100,'explicit presentation and integer quantity parsed');
 for(const q of ['Produção programada de 0 da apresentação Bandeja mista','Produção programada de 2,5 da apresentação Bandeja mista','Produção programada de 100 da apresentação Bandeja mista até amanhã','Produção programada de 100 da apresentação Bandeja mista? Qual o preço?'])assert(parseRegisteredPresentationProductionQuestion(q)===null,'mixed or invalid request not simplified');
 const invalidB04=await prepareRegisteredAvailability('Produção programada de 0 da apresentação Bandeja mista',b04Reader);
 assert(invalidB04?.reason.includes('Nenhuma projeção presumida')&&b04ProductionReads===beforeB04Unknown,'invalid presentation quantity no unit fallback');
 const deniedB04=await suggestCrmReplyFromContext(context(b04Question),{...b04Options,decision:{shouldReply:false,reason:'Sem resposta'} as any});
 assert(deniedB04.reply===null&&b04ProductionReads===beforeB04Unknown,'decision not to reply remains sovereign');
 // B04.2: same optimizer, two independent scenarios, one production read per physical identity.
 const futureMixQuestion='Orçamento com produção programada de R$ 3000 para as apresentações Bandeja mista; Bandeja branca 18';
 let futureMixReads=0;
 const futureMixReader:AvailabilityReader={...sharedReader,production:async()=>{futureMixReads++;return b04Plan;}};
 const futureMixOptions={...options,localOnly:true,availabilityLookup:(q:string)=>prepareRegisteredAvailability(q,futureMixReader)};
 const projectedMix=await suggestCrmReplyFromContext(context(futureMixQuestion),futureMixOptions);
 const [actualMix,programmedMix]=projectedMix.reason.split(' | Cenário futuro (produção programada, sem garantia): ');
 assert(projectedMix.reply===null&&actualMix.includes('Cenário atual')&&actualMix.includes('Total dos produtos R$ 2465,00')&&programmedMix?.includes('Bandeja mista — 90 a R$ 27,50')&&programmedMix.includes('Bandeja branca 18 — 15 a R$ 27,50')&&programmedMix.includes('Total dos produtos R$ 2887,50')&&programmedMix.includes('saldo do orçamento R$ 112,50')&&programmedMix.includes('consumo 1080 de 1080')&&programmedMix.includes('consumo 810 de 810')&&futureMixReads===2,'current and projected scenarios, shared production counted once and combined tier recalculated');
 assert(actualMix.includes('vencida 900 un.')&&actualMix.includes('sem data 450 un.')&&programmedMix.includes('preços vigentes na leitura de hoje'),'overdue and undated separated; no future price guarantee');
 const emptyFuture=await prepareRegisteredAvailability(futureMixQuestion,{...futureMixReader,production:async()=>({...b04Plan,orders:[]})});
 assert(emptyFuture?.reason.split('Total dos produtos R$ 2465,00').length===3,'empty observed plan preserves current composition');
 const noFuture=await prepareRegisteredAvailability(futureMixQuestion,sharedReader);
 assert(noFuture?.reason.includes('Total dos produtos R$ 2465,00')&&noFuture.reason.includes('Programação oficial indisponível')&&!noFuture.reason.includes('Cenário futuro (produção programada, sem garantia):'),'unavailable plan distinct from observed empty plan');
 const unknownFuture=await prepareRegisteredAvailability(futureMixQuestion,{...futureMixReader,production:async(_p,v)=>{if(v===dark.id)throw Error('offline');return b04Plan;}});
 assert(unknownFuture?.reason.includes('Total dos produtos R$ 2465,00')&&unknownFuture.reason.includes('Cenário futuro não calculado')&&!unknownFuture.reason.includes('R$ 2887,50'),'partial production read preserves current scenario without future projection');
 const deficitFuture=await prepareRegisteredAvailability(futureMixQuestion,{...futureMixReader,snapshot:async()=>({...b01Snapshot,balances:[{...b01Snapshot.balances[0],quantity:0},b01Snapshot.balances[1]]})});
 assert(deficitFuture?.reason.includes('Nenhuma composição com pelo menos uma de cada')&&deficitFuture.reason.includes('saldo projetado 160 un.')&&deficitFuture.reason.includes('Bandeja mista — 15 a R$ 31,00')&&deficitFuture.reason.includes('Bandeja branca 18 — 1 a R$ 31,00'),'future supply first covers existing negative balance');
 const beforeFutureGuard=futureMixReads;
 const unknownFutureStock=await prepareRegisteredAvailability(futureMixQuestion,{...futureMixReader,snapshot:async()=>({...b01Snapshot,balances:[b01Snapshot.balances[0]]})});
 assert(unknownFutureStock?.reason.includes('Capacidade conjunta não confirmada')&&futureMixReads===beforeFutureGuard,'unknown current stock blocks both scenarios');
 const invalidFutureMix=await prepareRegisteredAvailability('Orçamento com produção programada de R$ 0 para as apresentações Bandeja mista; Bandeja branca 18',futureMixReader);
 assert(invalidFutureMix?.reason.includes('nenhuma projeção presumida')&&futureMixReads===beforeFutureGuard,'invalid explicit mix never falls back to unit availability');
 assert(parseRegisteredPresentationMixQuestion(futureMixQuestion)?.includeProduction===true&&!parseRegisteredPresentationMixQuestion(mixQuestion)?.includeProduction,'production must be explicitly requested');
 for(const q of [futureMixQuestion+' com frete',futureMixQuestion+'; Outra','Orçamento com produção programada de R$ 3000 para as apresentações Bandeja mista; Bandeja mista'])assert(parseRegisteredPresentationMixQuestion(q)===null,'mixed or invalid request not simplified');
 const futureMixContext=context(futureMixQuestion);
 const priorFutureMix=await suggestCrmReplyFromContext({...futureMixContext,messages:[{...futureMixContext.messages[0],direction:'outbound' as const,sender:'agent' as const,content:'Valor combinado: R$ 300,00'},...futureMixContext.messages]},futureMixOptions);
 assert(priorFutureMix.reply===null&&priorFutureMix.reason.includes('referência comercial anterior')&&futureMixReads===beforeFutureGuard,'previous negotiated terms preserved');
 const deniedFutureMix=await suggestCrmReplyFromContext(futureMixContext,{...futureMixOptions,decision:{shouldReply:false,reason:'Sem resposta'} as any});
 assert(deniedFutureMix.reply===null&&futureMixReads===beforeFutureGuard,'operator decision preserved');
 const distinctFuture=await prepareRegisteredAvailability('Orçamento com produção programada de R$ 100 para as apresentações Bandeja branca 18; Trufa brigadeiro avulsa',{
   ...distinctReader,
   snapshot:async id=>id===alfajor.id?b01Snapshot:{...trufaStock,balances:[{...trufaStock.balances[0],quantity:20}]},
   production:async id=>id===alfajor.id?{...b04Plan,orders:[]}:{...b04Plan,orders:[{id:'trufa-future',product_id:product.id,variant_id:variant.id,target_quantity:30,status:'aberto',physical_flow_mode:'production_facts',scheduled_date:'2099-12-31',items:[{product_id:product.id,variant_id:variant.id,planned_quantity:30}],facts:[]}]}
 });
 const distinctFutureText=distinctFuture?.reason.split(' | Cenário futuro (produção programada, sem garantia): ')[1];
 assert(distinctFutureText?.includes('Bandeja branca 18 — 1 a R$ 35,00')&&distinctFutureText.includes('Trufa brigadeiro avulsa — 50 a R$ 1,30')&&distinctFutureText.includes('Total dos produtos R$ 100,00')&&distinctFutureText.includes('Faixas calculadas separadamente'),'future mix of distinct families retains independent pricing tables');
 const ordinaryMix=await prepareRegisteredAvailability(mixQuestion,futureMixReader);
 assert(ordinaryMix?.reason.includes('Total dos produtos R$ 2465,00')&&!ordinaryMix.reason.includes('Cenário futuro')&&futureMixReads===beforeFutureGuard,'ordinary budget does not read production');
 // B05.1: organized internal draft only when current stock and official unit price reconcile.
 const draftQuestion='Proposta de 11 da apresentação Bandeja mista';
 let proposalPriceReads=0,proposalProductionReads=0;
 const proposalReader:AvailabilityReader={...b02Reader,priceRows:async()=>{proposalPriceReads++;return [approvedRow];},production:async()=>{proposalProductionReads++;return b04Plan;}};
 const proposalOptions={...options,localOnly:true,availabilityLookup:(q:string)=>prepareRegisteredAvailability(q,proposalReader)};
 const draft=await suggestCrmReplyFromContext(context(draftQuestion),proposalOptions);
 assert(draft.reply===null&&draft.reason.startsWith('RASCUNHO DE PROPOSTA — REVISÃO DO OPERADOR')&&draft.reason.includes('Quantidade comercial: 11')&&draft.reason.includes('Preço por apresentação: R$ 31,00')&&draft.reason.includes('Subtotal dos produtos: R$ 341,00')&&draft.reason.includes('Chocolate Branco: 99 un.')&&draft.reason.includes('Chocolate Meio Amargo: 99 un.')&&draft.reason.includes('total final não calculado')&&draft.reason.includes('CONFERÊNCIA INTERNA')&&proposalPriceReads===1&&proposalProductionReads===0,'draft from current reconciled evidence, no send or future stock');
 const insufficientDraft=await prepareRegisteredAvailability('Proposta de 80 da apresentação Bandeja mista',proposalReader);
 assert(insufficientDraft?.reason.includes('Saldo registrado insuficiente')&&!insufficientDraft.reason.includes('RASCUNHO DE PROPOSTA')&&proposalPriceReads===1,'stock insufficiency blocks proposal');
 const missingDraft=await prepareRegisteredAvailability(draftQuestion,{...proposalReader,snapshot:async()=>({...b01Snapshot,balances:[b01Snapshot.balances[0]]})});
 assert(missingDraft?.reason.includes('Capacidade completa não confirmada')&&!missingDraft.reason.includes('RASCUNHO DE PROPOSTA')&&proposalPriceReads===1,'unknown component blocks draft');
 const expiredDraft=await prepareRegisteredAvailability(draftQuestion,{...proposalReader,priceRows:async()=>[expired]});
 assert(expiredDraft?.reason.includes('Tabela vigente ou unidade comercial não reconciliada')&&!expiredDraft.reason.includes('RASCUNHO DE PROPOSTA'),'expired price blocks draft');
 const offlineDraft=await prepareRegisteredAvailability(draftQuestion,{...proposalReader,priceRows:async()=>{throw Error('offline')}});
 assert(offlineDraft?.reason.includes('nenhum rascunho de proposta preparado')&&!offlineDraft.reason.includes('RASCUNHO DE PROPOSTA'),'failed price blocks draft');
 const ambiguousDraft=await prepareRegisteredAvailability(draftQuestion,{...proposalReader,presentations:async()=>[mix,{...mix,id:'duplicate'}]});
 assert(ambiguousDraft?.reason.includes('ambíguo')&&proposalPriceReads===1,'ambiguous presentation blocks draft');
 const previousDraft=context(draftQuestion);
 const negotiatedDraft=await suggestCrmReplyFromContext({...previousDraft,messages:[{...previousDraft.messages[0],direction:'outbound' as const,sender:'agent' as const,content:'Valor combinado: R$ 300,00'},...previousDraft.messages]},proposalOptions);
 assert(negotiatedDraft.reply===null&&negotiatedDraft.reason.includes('referência comercial anterior')&&proposalPriceReads===1,'previous negotiated terms preserved');
 const deniedDraft=await suggestCrmReplyFromContext(context(draftQuestion),{...proposalOptions,decision:{shouldReply:false,reason:'Sem resposta'} as any});
 assert(deniedDraft.reply===null&&proposalPriceReads===1,'decision preserved');
 assert(parseRegisteredPresentationProposalQuestion(draftQuestion)?.quantity===11,'explicit quantity and presentation');
 for(const q of ['Proposta de 0 da apresentação Bandeja mista','Proposta de 2,5 da apresentação Bandeja mista',draftQuestion+' com frete',draftQuestion+' para entrega amanhã'])assert(parseRegisteredPresentationProposalQuestion(q)===null,'invalid or mixed proposal request rejected');
 // B05.2: proposal uses current-stock optimized quantities, never future production.
 const composedDraftQuestion='Proposta com orçamento de R$ 3000 para as apresentações Bandeja mista; Bandeja branca 18';
 let composedDraftStockReads=0,composedDraftProductionReads=0;
 const composedDraftReader:AvailabilityReader={...sharedReader,snapshot:async()=>{composedDraftStockReads++;return b01Snapshot;},production:async()=>{composedDraftProductionReads++;return b04Plan;}};
 const composedDraftOptions={...options,localOnly:true,availabilityLookup:(q:string)=>prepareRegisteredAvailability(q,composedDraftReader)};
 const composedDraft=await suggestCrmReplyFromContext(context(composedDraftQuestion),composedDraftOptions);
 assert(composedDraft.reply===null&&composedDraft.reason.startsWith('RASCUNHO DE PROPOSTA COMPOSTA — REVISÃO DO OPERADOR')&&composedDraft.reason.includes('Quantidade comercial: 70')&&composedDraft.reason.includes('Quantidade comercial: 15')&&composedDraft.reason.includes('Subtotal da linha: R$ 2030,00')&&composedDraft.reason.includes('Subtotal da linha: R$ 435,00')&&composedDraft.reason.includes('Subtotal dos produtos: R$ 2465,00')&&composedDraft.reason.includes('Saldo do orçamento: R$ 535,00')&&composedDraft.reason.includes('consumo 900 de 900')&&composedDraft.reason.includes('consumo 630 de 630')&&composedDraft.reason.includes('total final não calculado')&&composedDraftStockReads===1&&composedDraftProductionReads===0,'internal draft retains exact optimization, shared stock, no production or send');
 const composedDistinct=await prepareRegisteredAvailability('Proposta com orçamento de R$ 100 para as apresentações Bandeja branca 18; Trufa brigadeiro avulsa',distinctReader);
 assert(composedDistinct?.reason.includes('RASCUNHO DE PROPOSTA COMPOSTA')&&composedDistinct.reason.includes('Subtotal da linha: R$ 35,00')&&composedDistinct.reason.includes('Subtotal da linha: R$ 65,00')&&composedDistinct.reason.includes('Subtotal dos produtos: R$ 100,00')&&composedDistinct.reason.includes('Faixas calculadas separadamente'),'distinct products preserve own official prices');
 const composedTooSmall=await prepareRegisteredAvailability('Proposta com orçamento de R$ 30 para as apresentações Bandeja mista; Bandeja branca 18',composedDraftReader);
 assert(composedTooSmall?.reason.includes('Nenhuma composição')&&!composedTooSmall.reason.includes('RASCUNHO DE PROPOSTA'),'cannot omit one requested item');
 const composedMissing=await prepareRegisteredAvailability(composedDraftQuestion,{...composedDraftReader,snapshot:async()=>({...b01Snapshot,balances:[b01Snapshot.balances[0]]})});
 assert(composedMissing?.reason.includes('Capacidade conjunta não confirmada')&&!composedMissing.reason.includes('RASCUNHO DE PROPOSTA'),'unknown stock blocks draft');
 const composedExpired=await prepareRegisteredAvailability(composedDraftQuestion,{...composedDraftReader,priceRows:async()=>[expired]});
 assert(composedExpired?.reason.includes('nenhuma composição calculada')&&!composedExpired.reason.includes('RASCUNHO DE PROPOSTA'),'expired table blocks proposal');
 const composedOffline=await prepareRegisteredAvailability(composedDraftQuestion,{...composedDraftReader,priceRows:async()=>{throw Error('offline')}});
 assert(composedOffline?.reason.includes('nenhuma composição calculada')&&!composedOffline.reason.includes('RASCUNHO DE PROPOSTA'),'failed source blocks proposal');
 const composedAmbiguous=await prepareRegisteredAvailability(composedDraftQuestion,{...composedDraftReader,presentations:async()=>[mix,simple,{...simple,id:'duplicate'}]});
 assert(composedAmbiguous?.reason.includes('não localizada de forma única'),'ambiguous identity blocks proposal');
 const composedNoFuture=await prepareRegisteredAvailability(composedDraftQuestion,{...composedDraftReader,snapshot:async()=>({...b01Snapshot,balances:[b01Snapshot.balances[0],{...b01Snapshot.balances[1],quantity:0}]})});
 assert(composedNoFuture?.reason.includes('Nenhuma composição')&&!composedNoFuture.reason.includes('RASCUNHO DE PROPOSTA')&&composedDraftProductionReads===0,'future production cannot rescue a current draft');
 const beforeComposedGuard=composedDraftStockReads;
 const composedContext=context(composedDraftQuestion);
 const composedNegotiated=await suggestCrmReplyFromContext({...composedContext,messages:[{...composedContext.messages[0],direction:'outbound' as const,sender:'agent' as const,content:'Valor combinado: R$ 300,00'},...composedContext.messages]},composedDraftOptions);
 assert(composedNegotiated.reply===null&&composedNegotiated.reason.includes('referência comercial anterior')&&composedDraftStockReads===beforeComposedGuard,'negotiated terms not overwritten');
 const composedDenied=await suggestCrmReplyFromContext(composedContext,{...composedDraftOptions,decision:{shouldReply:false,reason:'Sem resposta'} as any});
 assert(composedDenied.reply===null&&composedDraftStockReads===beforeComposedGuard,'operator decision preserved');
 assert(parseRegisteredPresentationMixQuestion(composedDraftQuestion)?.prepareProposal===true&&!parseRegisteredPresentationMixQuestion(mixQuestion)?.prepareProposal,'draft explicitly requested');
 for(const q of [composedDraftQuestion+' com frete',composedDraftQuestion+' com produção programada',composedDraftQuestion+'; Outra','Proposta com orçamento de R$ 0 para as apresentações Bandeja mista; Bandeja branca 18'])assert(parseRegisteredPresentationMixQuestion(q)===null,'invalid or mixed request not simplified');
 assert(!(await prepareRegisteredPresentationMix({names:['Bandeja mista','Bandeja branca 18'],budgetCents:300000,prepareProposal:true,includeProduction:true},composedDraftReader)).reason.includes('RASCUNHO DE PROPOSTA'),'mutually exclusive future and draft modes');
 // B06: independent exhaustive oracle for the same-product mix and its draft.
 // No use of the production optimizer or its candidate helper to compute expectations.
 const oraclePrice=(n:number)=>n===1?3500:n<=10?3200:n<=25?3100:n<=50?3000:n<=100?2900:2750;
 const oracleMoney=(c:number)=>'R$ '+(c/100).toFixed(2).replace('.',',');
 const scenarios=[
   [0,630,300000],[900,0,300000],[27,9,6399],[27,9,6400],
   [36,18,9600],[90,45,15999],[90,45,16000],[180,180,31999],
   [270,180,34100],[450,270,50000],[900,630,246499],[900,630,246500],
   [900,630,300000],[1080,810,288750],[1800,1800,277750],
 ] as const;
 for(const [w,d,budget] of scenarios){
   let oracle:{a:number;b:number;p:number;total:number}|null=null;
   for(let a=1;a<=Math.floor(Math.min(w,d)/9);a++){
     for(let b=1;b<=Math.floor(w/18);b++){
       if(a*9+b*18>w||a*9>d)continue;
       const p=oraclePrice(a+b),total=(a+b)*p;
       if(total>budget)continue;
       if(!oracle||a+b>oracle.a+oracle.b||a+b===oracle.a+oracle.b&&(Math.min(a,b)>Math.min(oracle.a,oracle.b)||Math.min(a,b)===Math.min(oracle.a,oracle.b)&&total>oracle.total))oracle={a,b,p,total};
     }
   }
   let stockReadsB06=0,productionReadsB06=0;
   const r:AvailabilityReader={...sharedReader,
     snapshot:async()=>{stockReadsB06++;return {...b01Snapshot,balances:[{...b01Snapshot.balances[0],quantity:w+20},{...b01Snapshot.balances[1],quantity:d+20}]};},
     production:async()=>{productionReadsB06++;throw Error('not allowed in current scenario');}
   };
   const request={names:['Bandeja mista','Bandeja branca 18'] as [string,string],budgetCents:budget};
   const calculation=await prepareRegisteredPresentationMix(request,r);
   const draftCheck=await prepareRegisteredPresentationMix({...request,prepareProposal:true},r);
   const label='B06 independent oracle '+w+'/'+d+'/'+budget;
   assert(calculation.reply===null&&draftCheck.reply===null&&stockReadsB06===2&&productionReadsB06===0,label+' internal-only, one snapshot per consultation, no future supply');
   if(!oracle){
     assert(calculation.reason.includes('Nenhuma composição')&&draftCheck.reason.includes('Nenhuma composição')&&!draftCheck.reason.includes('RASCUNHO DE PROPOSTA'),label+' no feasible mix');
     continue;
   }
   assert(calculation.reason.includes('Bandeja mista — '+oracle.a+' a '+oracleMoney(oracle.p))&&calculation.reason.includes('Bandeja branca 18 — '+oracle.b+' a '+oracleMoney(oracle.p))&&calculation.reason.includes('Total dos produtos '+oracleMoney(oracle.total)),label+' exact maximum with independent enumeration and tie criterion');
   assert(draftCheck.reason.startsWith('RASCUNHO DE PROPOSTA COMPOSTA')&&draftCheck.reason.includes('Quantidade comercial: '+oracle.a+'\n')&&draftCheck.reason.includes('Quantidade comercial: '+oracle.b+'\n')&&draftCheck.reason.includes('Subtotal dos produtos: '+oracleMoney(oracle.total))&&draftCheck.reason.includes('Saldo do orçamento: '+oracleMoney(budget-oracle.total))&&draftCheck.reason.includes('consumo '+(oracle.a*9+oracle.b*18)+' de '+w)&&draftCheck.reason.includes('consumo '+oracle.a*9+' de '+d),label+' proposal agrees with independent total and physical consumption');
 }
 // B06 coverage: actual catalogue duplicate-name shape, resolved by exact variant.
 const namedWhite={...simple,id:'named-w',name:'Bandeja com 18'};
 const namedDark={...simple,id:'named-d',name:'Bandeja com 18',variant_id:dark.id};
 let identityReads=0;
 const namedReader:AvailabilityReader={...b02Reader,presentations:async()=>[namedWhite,namedDark,mix],snapshot:async()=>{identityReads++;return b01Snapshot;}};
 const ambiguousName=await prepareRegisteredAvailability('Estoque da apresentação Bandeja com 18',namedReader);
 assert(ambiguousName?.reason.includes('ambíguo')&&ambiguousName.reason.includes('Bandeja com 18 — Chocolate Branco')&&ambiguousName.reason.includes('Bandeja com 18 — Chocolate Meio Amargo')&&identityReads===0,'show exact registered choices without guessing stock');
 const namedQuery='Estoque e preço de 11 da apresentação Bandeja com 18 — Chocolate Branco';
 const namedResult=await suggestCrmReplyFromContext(context(namedQuery),{...options,localOnly:true,availabilityLookup:q=>prepareRegisteredAvailability(q,namedReader)});
 assert(namedResult.reply===null&&namedResult.reason.includes('50 apresentações completas')&&namedResult.reason.includes('R$ 341,00')&&identityReads===1,'qualified actual catalogue shape reaches official table');
 const namedDarkResult=await prepareRegisteredAvailability('Proposta de 11 da apresentação Bandeja com 18 - Chocolate Meio Amargo',namedReader);
 assert(namedDarkResult?.reason.startsWith('RASCUNHO DE PROPOSTA')&&namedDarkResult.reason.includes('Subtotal dos produtos: R$ 341,00')&&namedDarkResult.reason.includes('Chocolate Meio Amargo: 198 un.')&&identityReads===2,'dark variant has independent physical quantity and official price');
 const namedMix=await prepareRegisteredAvailability('Proposta com orçamento de R$ 500 para as apresentações Bandeja com 18 — Chocolate Branco; Bandeja com 18 — Chocolate Meio Amargo',namedReader);
 assert(namedMix?.reason.startsWith('RASCUNHO DE PROPOSTA COMPOSTA')&&namedMix.reason.includes('Subtotal dos produtos: R$ 496,00')&&namedMix.reason.includes('consumo 144 de 900')&&namedMix.reason.includes('consumo 144 de 630')&&identityReads===3,'qualified names also resolve in shared-stock proposal');
 const namedUnknown=await prepareRegisteredAvailability('Estoque da apresentação Bandeja com 18 — Chocolate Rosado',namedReader);
 assert(namedUnknown?.reason.includes('não localizada')&&identityReads===3,'unknown qualifier never silently selects');
 const namedInactive=await prepareRegisteredAvailability('Estoque da apresentação Bandeja com 18 — Chocolate Meio Amargo',{...namedReader,variants:async()=>[white,{...dark,is_active:false}]});
 assert(namedInactive?.reason.includes('não localizada')&&identityReads===3,'inactive qualifier not offered');
 const namedCollision=await prepareRegisteredAvailability('Estoque da apresentação Bandeja com 18 — Chocolate Branco',{...namedReader,presentations:async()=>[namedWhite,namedDark,{...namedWhite,id:'collision',name:'Bandeja com 18 — Chocolate Branco'}]});
 assert(namedCollision?.reason.includes('ambíguo')&&identityReads===3,'literal name and qualified alias collision remain ambiguous');
 const namedSameId=await prepareRegisteredPresentationMix({names:['Bandeja com 18 — Chocolate Branco','Bandeja com 18 — '+alfajor.name+' — Chocolate Branco'],budgetCents:50000},namedReader);
 assert(namedSameId.reason.includes('nenhuma composição calculada')&&identityReads===3,'two labels for the same presentation cannot form a mix');
 const displayA={...simple,id:'display-a',name:'Display com 20',variant_id:null,commercial_unit_label:'display',conversion_factor:20};
 const displayProduct={...alfajor,id:'display-product',name:'Pé de Moça Artesanal 35g',variation_mode:'sem_variacao' as const};
 const displayB={...displayA,id:'display-b',product_id:displayProduct.id};
 const displayStock:AvailabilitySnapshot={balances:[{id:'display-stock',product_id:displayProduct.id,variant_id:null,quantity:100,updated_at:'2026-12-11T10:00:00Z'}],demand:[],incidents:[],readAt:'2026-12-11T12:00:00Z'};
 const displayReader:AvailabilityReader={...namedReader,catalog:async()=>[alfajor,displayProduct],variants:async id=>id===alfajor.id?[white,dark]:[],presentations:async()=>[displayA,displayB],snapshot:async id=>{assert(id===displayProduct.id,'qualified product selected');return displayStock;}};
 const namedDisplay=await prepareRegisteredAvailability('Estoque da apresentação Display com 20 — Pé de Moça Artesanal 35g',displayReader);
 assert(namedDisplay?.reason.includes('5 apresentações completas'),'duplicate presentation name can be qualified by exact product without price conversion');
 // Authorized commercial equivalents: preserve whole packs and base-tier counts.
 const kit36={...simple,id:'authorized-kit36',name:'Alfajor 60g — Branco 36',commercial_unit_label:'kit',conversion_factor:36};
 const equivalentReader:AvailabilityReader={...b02Reader,presentations:async()=>[kit36,mix]};
 const kitPrice=await prepareRegisteredAvailability('Estoque e preço de 6 da apresentação Alfajor 60g — Branco 36',equivalentReader);
 assert(kitPrice?.reason.includes('6 apresentação(ões) a R$ 62,00')&&kitPrice.reason.includes('12 bandejas equivalentes')&&kitPrice.reason.includes('R$ 372,00'),'kit price uses the 12-tray tier, not six packs');
 const kitBudget=await prepareRegisteredAvailability('Orçamento de R$ 372 para a apresentação Alfajor 60g — Branco 36',equivalentReader);
 assert(kitBudget?.reason.includes('6 apresentações completas a R$ 62,00')&&kitBudget.reason.includes('subtotal R$ 372,00'),'whole packs with base tier');
 const kitDraft=await prepareRegisteredAvailability('Proposta de 6 da apresentação Alfajor 60g — Branco 36',equivalentReader);
 assert(kitDraft?.reason.includes('Preço por apresentação: R$ 62,00')&&kitDraft.reason.includes('Subtotal dos produtos: R$ 372,00')&&kitDraft.reason.includes('Chocolate Branco: 216 un.'),'draft preserves physical and commercial quantity');
 const weightedMixQuestion='Proposta com orçamento de R$ 341 para as apresentações Alfajor 60g — Branco 36; Bandeja mista';
 const weightedMix=await prepareRegisteredAvailability(weightedMixQuestion,equivalentReader);
 assert(weightedMix?.reason.includes('Quantidade comercial: 1\n')&&weightedMix.reason.includes('Quantidade comercial: 9\n')&&weightedMix.reason.includes('Subtotal da linha: R$ 62,00')&&weightedMix.reason.includes('Subtotal da linha: R$ 279,00')&&weightedMix.reason.includes('Subtotal dos produtos: R$ 341,00')&&weightedMix.reason.includes('Quantidade equivalente para faixa item 1: 11; item 2: 11'),'same master mixed packs share weighted tier');
 const weightedBoundary=await prepareRegisteredAvailability(weightedMixQuestion.replace('341','340,99'),equivalentReader);
 assert(weightedBoundary?.reason.includes('Subtotal dos produtos: R$ 320,00')&&weightedBoundary.reason.includes('Quantidade comercial: 8\n'),'one cent below tier boundary');
 const kit30={...unitPresentation,id:'authorized-kit30',name:'Trufa brigadeiro kit 30',commercial_unit_label:'kit',conversion_factor:30};
 const equivalentTrufaReader:AvailabilityReader={...distinctReader,presentations:async()=>[kit36,kit30,unitPresentation]};
 const trufaKit=await prepareRegisteredAvailability('Proposta de 2 da apresentação Trufa brigadeiro kit 30',equivalentTrufaReader);
 assert(trufaKit?.reason.includes('Preço por apresentação: R$ 39,00')&&trufaKit.reason.includes('Subtotal dos produtos: R$ 78,00'),'unit table correctly applies to whole kit');
 const differentPackMix=await prepareRegisteredAvailability('Proposta com orçamento de R$ 150 para as apresentações Alfajor 60g — Branco 36; Trufa brigadeiro kit 30',equivalentTrufaReader);
 assert(differentPackMix?.reason.includes('Subtotal da linha: R$ 64,00')&&differentPackMix.reason.includes('Subtotal da linha: R$ 78,00')&&differentPackMix.reason.includes('Subtotal dos produtos: R$ 142,00'),'distinct families use independent weighted tiers');
 assert(!describePresentationPriceReference([approvedRow],alfajor,{...kit36,conversion_factor:6},1,[alfajor.id],'2026-12-14').includes('R$'),'non-equivalent tasting pack remains unpriced');
 assert(!describePresentationPriceReference([approvedRow],alfajor,kit36,1,[other.id],'2026-12-14').includes('R$'),'unapproved cross-master composition not priced');
 assert(!describePresentationPriceReference([expired],alfajor,kit36,1,[alfajor.id],'2026-12-14').includes('R$'),'expired table not revived by equivalence');
 // C01: natural phrasing resolves the actual product, pack and variant.
 const naturalReader:AvailabilityReader={...namedReader,presentations:async()=>[namedWhite,namedDark,mix,kit36]};
 let naturalReads=0;
 const naturalOptions={...options,localOnly:true,availabilityLookup:(q:string)=>{naturalReads++;return prepareRegisteredAvailability(q,naturalReader);}};
 const naturalStock=await suggestCrmReplyFromContext(context('Vocês têm 11 bandejas de alfajor branco?'),naturalOptions);
 assert(naturalStock.reply===null&&naturalStock.reason.includes('50 apresentações completas')&&naturalStock.reason.includes('comporta a quantidade informada')&&naturalReads===1,'natural stock resolves registered white tray');
 const naturalPrice=await suggestCrmReplyFromContext(context('Quanto fica 6 kits de 36 alfajores brancos?'),naturalOptions);
 assert(naturalPrice.reply===null&&naturalPrice.reason.includes('12 bandejas equivalentes')&&naturalPrice.reason.includes('R$ 372,00')&&naturalReads===2,'natural price uses equivalent tier');
 const naturalDark=await prepareRegisteredAvailability('Tem 11 bandejas de alfajor meio amargo?',naturalReader);
 assert(naturalDark?.reason.includes('35 apresentações completas'),'natural dark resolves separate stock');
 const ambiguousNatural=await prepareRegisteredAvailability('Tem 11 bandejas de alfajor?',naturalReader);
 assert(ambiguousNatural?.reason.includes('Qual cobertura ou composição')&&ambiguousNatural.reason.includes('Chocolate Branco')&&ambiguousNatural.reason.includes('Chocolate Meio Amargo'),'missing variant is not guessed');
 for(const q of ['Tem 0 bandejas de alfajor branco?','Tem 2,5 bandejas de alfajor branco?','Tem 6 kits de alfajor branco?','Tem 6 kits de 6 alfajores brancos?','Tem 6 bandejas de 36 alfajores brancos?','Tem 11 bandejas de alfajor branco com frete?','Quanto custa 6 kits de 36 alfajores brancos no pix?','Tem 11 bandejas de biscoito para alfajor?','Tem 11 bandejas de alfajor branco e trufa?'])assert(parseNaturalAlfajorPresentationQuestion(q)===null,'unsupported natural request not simplified');
 const priorNatural=context('Quanto fica 6 kits de 36 alfajores brancos?');
 const naturalNegotiated=await suggestCrmReplyFromContext({...priorNatural,messages:[{...priorNatural.messages[0],direction:'outbound' as const,sender:'agent' as const,content:'Valor combinado: R$ 300,00'},...priorNatural.messages]},naturalOptions);
 assert(naturalNegotiated.reply===null&&naturalNegotiated.reason.includes('referência comercial anterior')&&naturalReads===2,'negotiated reference preserved');
 const deniedNatural=await suggestCrmReplyFromContext(priorNatural,{...naturalOptions,decision:{shouldReply:false,reason:'Sem resposta'} as any});
 assert(deniedNatural.reply===null&&naturalReads===2,'operator decision respected');
 console.log('registeredAvailability.test: OK');
}
run();
