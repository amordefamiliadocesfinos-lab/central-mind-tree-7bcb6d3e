import {singleShopeeOfferKey,resolveShopeeOfferPresentation,partitionEconomicOffers,summarizeOfferB2,type CanonicalPresentation} from './channelOfferPresentation.ts';
import {separationEconomicKitId,separationEconomicScope} from './separationScope.ts';
import {preferredPresentationConfiguration} from './presentationDefaults.ts';
import {cubageFromPackages,OPE_ENVELOPE_ID} from './b4Hybrid.ts';

function assert(v:unknown,m:string):asserts v {if(!v)throw Error(m);}
function equal(a:unknown,b:unknown,m:string){assert(Object.is(a,b),m+': '+String(a)+' vs '+String(b));}
const id='11111111-2222-4333-8444-555555555555';
const note=(factor:number,position:number,q=1, mapping=id)=>'Shopee Open Platform | mapping_id='+mapping+' | commercial_quantity='+q+' | physical_multiplier='+factor+' | composition_position='+position;
const item=(variant:string,quantity:number,factor:number,pos:number)=>({
 id:'i'+pos,product_id:'alfajor',variant_id:variant,quantity,
 notes:note(factor,pos),product:{name:'Alfajor',unit:'un'},variant:{variant_name:variant,unit:'un'},
});
const original=[item('branco',36,36,0),item('preto',36,36,1)];
const mapping={id,marketplace:'shopee',product_id:'alfajor',variant_id:'branco',
 physical_multiplier:36,components:[
  {product_id:'alfajor',variant_id:'branco',physical_multiplier:36,position:0},
  {product_id:'alfajor',variant_id:'preto',physical_multiplier:36,position:1},
 ]};
const cp:CanonicalPresentation={id:'66666666-7777-4888-8999-aaaaaaaaaaaa',product_id:'alfajor',variant_id:null,
 name:'Alfajor 60 g misto 72',commercial_unit_label:'kit',conversion_factor:72,
 is_active:true,composition_mode:'composite',
 components:[{product_id:'alfajor',variant_id:'preto',quantity:36},{product_id:'alfajor',variant_id:'branco',quantity:36}]};
equal(singleShopeeOfferKey(original)?.mappingId,id,'origem ofertada canônica');
const result=resolveShopeeOfferPresentation(original,mapping,[cp]);
assert(result.status==='matched','kit misto deve corresponder por composição exata');
equal(result.items[0].commercial_presentation_id,cp.id,'snapshot consultivo');
equal(result.items[1].commercial_presentation_id,cp.id,'ambas linhas mesmo kit');
equal(result.items[0].commercial_conversion_factor,36,'quantidade por variante');
equal(result.items[1].commercial_quantity,1,'oferta única, não dobrar kit');
equal(separationEconomicKitId(result.items),cp.id,'kit para escopo econômico canônico');
const ready=separationEconomicScope(result.items,{...cp,components:cp.components.map(c=>({...c,quantity:c.quantity}))});
assert(ready.ready===true,'projeção da separação reconhece kit inteiro sem gravação');
equal(ready.kind,'kit','kit não vira linhas simples');
equal(original[0].commercial_presentation_id,undefined,'origem física imutável');

const unit=[{id:'one',product_id:'p',variant_id:'v',quantity:1000,
 notes:note(1000,0),product:{name:'Pó',unit:'g'},variant:{variant_name:'Coco',unit:'g'}}];
const m1={id,marketplace:'shopee',product_id:'p',variant_id:'v',physical_multiplier:1000,components:[]};
const p1:CanonicalPresentation={id:'99999999-aaaa-4bbb-8ccc-dddddddddddd',product_id:'p',variant_id:'v',
 name:'1KG|COCO',commercial_unit_label:'configuração',conversion_factor:1000,is_active:true,composition_mode:'single',components:[]};
const single=resolveShopeeOfferPresentation(unit,m1,[p1]);
assert(single.status==='matched','único simples válido');
equal(single.items[0].commercial_conversion_factor,1000,'fator físico preservado');
assert(separationEconomicScope(single.items).ready,'escopo simples comprovado');
const duplicate=resolveShopeeOfferPresentation(unit,m1,[p1,{...p1,id:'aaaaaaaa-1111-4222-8333-444444444444'}]);
equal(duplicate.status,'pending','nunca escolher duas apresentações equivalentes');
equal(resolveShopeeOfferPresentation(unit,m1,[]).status,'pending','sem cadastro é pendência');
equal(resolveShopeeOfferPresentation([{...unit[0],quantity:900}],m1,[p1]).status,'pending','quantidade divergente');
equal(resolveShopeeOfferPresentation(unit,{...m1,components:[{product_id:'p',variant_id:'errada',physical_multiplier:1000,position:0}]},[p1]).status,'pending','mapping diverge da linha');
equal(resolveShopeeOfferPresentation(original,mapping,[{...cp,components:[{product_id:'alfajor',variant_id:'branco',quantity:72}]}]).status,'pending','não inferir mistura por peso total');
const two=[unit[0],{...unit[0],id:'second',notes:note(1000,0,1,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')}];
equal(singleShopeeOfferKey(two),null,'pedido com várias ofertas não é um kit');
console.log('channelOfferPresentation.test: OK');

// Same real-world presentation pattern as 2 kg mixed powder, in two 1000 g variants.
const massOrigin=[{...unit[0],id:'m0',variant_id:'strawberry',notes:note(1000,0),variant:{variant_name:'Morango',unit:'g'}},
 {...unit[0],id:'m1',variant_id:'lime',notes:note(1000,1),variant:{variant_name:'Limão',unit:'g'}}];
const massMapping={...m1,variant_id:'strawberry',components:[
 {product_id:'p',variant_id:'strawberry',physical_multiplier:1000,position:0},
 {product_id:'p',variant_id:'lime',physical_multiplier:1000,position:1},
]};
const massPresentation:CanonicalPresentation={...p1,variant_id:null,name:'2KG|MORANGO+LIMÃO',commercial_unit_label:'configuração',conversion_factor:2000,composition_mode:'composite',components:[
 {product_id:'p',variant_id:'strawberry',quantity:1000}, {product_id:'p',variant_id:'lime',quantity:1000},
]};
const massResult=resolveShopeeOfferPresentation(massOrigin,massMapping,[massPresentation]);
assert(massResult.status==='matched','mapping de duas variantes em g reconhecido');
const massScope=separationEconomicScope(massResult.items,massPresentation);
assert(massScope.ready&&massScope.kind==='kit','kit de massa entra na prévia existente');
equal(massScope.commercialQuantity,1,'uma apresentação, não dois sabores');
equal(massScope.physicalQuantity,2000,'massa total em gramas');
equal(massScope.physicalUnit,'g','unidade original');
equal(massOrigin[0].commercial_presentation_id,undefined,'nenhuma alteração no pedido');


// Natural multi-offer shape: one mixed kit + one independent mass offer.
const otherId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const multi=[...massOrigin,{...unit[0],id:'independent',notes:note(1000,0,1,otherId)}];
const groups=partitionEconomicOffers(multi,'shopee');
assert(groups?.length===2,'two mappings are two independent offers');
equal(groups[0].items.length,2,'mixed offer keeps its two components together');
equal(groups[1].items.length,1,'independent offer stays separate');
const a=resolveShopeeOfferPresentation(groups[0].items,massMapping,[massPresentation]);
const b=resolveShopeeOfferPresentation(groups[1].items,{...m1,id:otherId},[p1]);
assert(a.status==='matched'&&b.status==='matched','each group resolves independently');
const aScope=separationEconomicScope(a.items,massPresentation),bScope=separationEconomicScope(b.items);
assert(aScope.ready&&bScope.ready,'both groups verified independently');
equal(aScope.commercialQuantity,1,'one mixed presentation');
equal(bScope.commercialQuantity,1,'one independent presentation');
equal(aScope.physicalQuantity,2000,'mixed mass is not applied to other mapping');
equal(bScope.physicalQuantity,1000,'independent physical quantity');
equal(partitionEconomicOffers(multi,'mercado_livre'),null,'Shopee metadata not reinterpreted in another channel');
equal(partitionEconomicOffers([...multi,{...multi[0]}],'shopee'),null,'duplicate line ID rejects partition');
equal(partitionEconomicOffers([...multi,{...multi[0],id:'bad',notes:'malformed'}],'shopee'),null,'malformed origin rejects partition');
const repeated=partitionEconomicOffers([...multi,{...multi[0],id:'repeat'}],'shopee');
assert(repeated?.length===2,'same mapping remains one group; never creates fictitious extra offers');
equal(resolveShopeeOfferPresentation(repeated[0].items,massMapping,[massPresentation]).status,'pending','repeated position cannot become multiple kits');
const missing=resolveShopeeOfferPresentation(groups[1].items,{...m1,id:otherId},[]);
equal(missing.status,'pending','missing CP stays pending without invalidating other matching group');

// Persisted commercial snapshots can be partitioned for any channel,
// but mixed snapshot/unproven origin is never combined.
const persisted=[...a.items,...b.items];
const persistedGroups=partitionEconomicOffers(persisted,'mercado_livre');
assert(persistedGroups?.length===2,'persisted kit and separate line remain independent');
equal(persistedGroups[0].items.length,2,'kit preserves explicit group id');
equal(partitionEconomicOffers([...persisted,unit[0]],'shopee'),null,'mixed provenance remains pending');

// B2 is summed by distinct verified offer: including repeated configuration
// references across offers, no physical total and no B3 occurrence multiplier.
equal(summarizeOfferB2([{amount:2,known:2},{amount:2,known:2}]).amount,4,'same configuration across two distinct offers counts twice');
const partial=summarizeOfferB2([{amount:2,known:2},{amount:null,known:1},null]);
equal(partial.amount,null,'unknown offer prevents final B2 total');
equal(partial.known,3,'known costs remain partial');
equal(summarizeOfferB2([null,{amount:null,known:null}]).known,null,'unknown costs never appear as zero');
equal(summarizeOfferB2([{amount:0,known:0}]).amount,0,'explicit proven zero survives');
equal(summarizeOfferB2([]).amount,null,'empty scope is not zero');

// Confirmed sale-unit bundles: one commercial offer, with explicit number of inner presentations.
const gdMapping={id:'6b03462f-f0c3-486e-b278-55a47d77ce76',marketplace:'shopee',product_id:'glucodry',variant_id:null,physical_multiplier:3000,components:[]};
const gdOrder=[{id:'gd',product_id:'glucodry',variant_id:null,quantity:3000,notes:note(3000,0,1,gdMapping.id),product:{name:'Glucodry',unit:'g'}}];
const gdBase:CanonicalPresentation={id:'kg',product_id:'glucodry',variant_id:null,name:'kg',commercial_unit_label:'kg',conversion_factor:1000,is_active:true,composition_mode:'single',components:[]};
const gdBundle:CanonicalPresentation={...gdBase,id:'d29c40bf-f93a-4d35-9788-1a24d1e73f54',name:'Kit 3 pacotes de 1 kg',commercial_unit_label:'kit',conversion_factor:3000};
equal(resolveShopeeOfferPresentation(gdOrder,gdMapping,[gdBase]).status,'pending','no inference of packaging from 3000 grams alone');
const gdMatched=resolveShopeeOfferPresentation(gdOrder,gdMapping,[gdBase,gdBundle]);
assert(gdMatched.status==='matched','confirmed three-package presentation exact match');
const gdScope=separationEconomicScope(gdMatched.items);
assert(gdScope.ready&&gdScope.commercialQuantity===1&&gdScope.physicalQuantity===3000,'one offer equals 3 kg; no quantity rewriting');
const alfMapping={...mapping,id:'726eb5c6-2e12-45fa-a9ec-a0fff1338882',physical_multiplier:54,components:mapping.components.map(c=>({...c,physical_multiplier:54}))};
const alfOrder=original.map((i,j)=>({...i,quantity:54,notes:note(54,j,1,alfMapping.id)}));
const alfBundle:CanonicalPresentation={...cp,id:'b46b3f52-1fac-4fad-b12a-b8b798d6ff98',name:'Alfajor 60g — Kit 6 apresentações de 18 (9 Branco + 9 Meio Amargo)',conversion_factor:108,components:cp.components.map(c=>({...c,quantity:54}))};
const alfMatched=resolveShopeeOfferPresentation(alfOrder,alfMapping,[cp,alfBundle]);
assert(alfMatched.status==='matched','confirmed six 18-unit presentations match one marketplace offer');
const alfScope=separationEconomicScope(alfMatched.items,alfBundle);
assert(alfScope.ready&&alfScope.commercialQuantity===1&&alfScope.physicalQuantity===108,'one offer, 54+54; B2 config stores six labels, not 108');

// E08-R6: PED-00642 has one physical row with two identical sealed 1kg
// variants. The original mapping has one component, quantity two; the CP is
// composite. A single row must not force a single-presentation identity.
const portoProduct='6e757550-a9b6-4644-8164-8c802760e373',portoUnit='ae7c8013-de6c-4806-9450-abcab2202aa9';
const portoMappingId='d759e99e-81a9-4ea1-9487-f2f29a850689';
const portoItems=[{id:'porto',product_id:portoProduct,variant_id:portoUnit,quantity:2,
 notes:note(2,0,1,portoMappingId),product:{name:'Porto Gel',unit:'g'},variant:{variant_name:'1 kg fechada',unit:'un'}}];
const portoMapping={id:portoMappingId,marketplace:'shopee',product_id:portoProduct,variant_id:portoUnit,physical_multiplier:2,components:[
 {product_id:portoProduct,variant_id:portoUnit,physical_multiplier:2,position:0}]};
const portoCP:CanonicalPresentation={id:'908ee0d8-c603-4e71-afb2-133994e89e7a',product_id:portoProduct,variant_id:null,name:'Composição 2kg (2x1kg)',
 commercial_unit_label:'kit',conversion_factor:2,is_active:true,composition_mode:'composite',
 components:[{product_id:portoProduct,variant_id:portoUnit,quantity:2}]};
const oneCP:CanonicalPresentation={...portoCP,id:'c53b2af6-a106-4e71-8b2e-d51810b50ac8',variant_id:portoUnit,name:'1 kg fechada',commercial_unit_label:'embalagem',conversion_factor:1,composition_mode:'single',components:[]};
const portoMatch=resolveShopeeOfferPresentation(portoItems,portoMapping,[oneCP,portoCP]);
assert(portoMatch.status==='matched','one source row with complete composite vector resolves');
equal(portoMatch.presentation.id,portoCP.id,'never collapse two closed packs into one 1 kg presentation');
equal(portoMatch.items[0].commercial_group_id,'shopee-mapping:'+portoMappingId,'one physical row retains the composite group');
equal(separationEconomicKitId(portoMatch.items),portoCP.id,'one grouped item exposes the canonical kit');
const portoScope=separationEconomicScope(portoMatch.items,portoCP);
assert(portoScope.ready&&portoScope.kind==='kit','scope validates one complete component with two packs');
equal(portoScope.physicalQuantity,2,'two physical packs, no conversion to loose grams');
equal(portoScope.physicalUnit,'un','physical unit stays un');
equal(portoScope.commercialQuantity,1,'one bought offer');
equal(portoItems[0].commercial_presentation_id,undefined,'source order unchanged');
const choice={id:'G07',code:'B3-MATRIZ-V11-G07',block:'B3' as const,commercialPresentationId:null,isZeroConfirmed:false};
equal(preferredPresentationConfiguration([choice],'B3',portoScope.presentationId,portoScope.commercialQuantity,{channel:'shopee',destination:null},{productId:portoScope.productId,physicalPerPresentation:portoScope.physicalQuantity/portoScope.commercialQuantity}),'G07','B4 uses the existing exact 2kg shipping profile');
const cubage=cubageFromPackages([{productId:OPE_ENVELOPE_ID,variantId:null,quantity:1}],[{productId:OPE_ENVELOPE_ID,variantId:null,kind:'envelope',widthCm:null,heightCm:null,lengthCm:null}],{fixedPct:30,envelopeDepthCm:5,fallbackOrderLiters:null},'matrix_estimate');
equal(cubage.liters,3,'approved G07 envelope gives estimated cubage, not actual consumption');
equal(cubage.source,'envelope_estimate','envelope thickness remains estimated');
equal(resolveShopeeOfferPresentation(portoItems,portoMapping,[oneCP]).status,'pending','never infer two 1kg offers from one source offer');
equal(resolveShopeeOfferPresentation(portoItems,portoMapping,[{...portoCP,components:[{...portoCP.components[0],quantity:1}]}]).status,'pending','incomplete component');
equal(resolveShopeeOfferPresentation(portoItems,portoMapping,[{...portoCP,components:[{...portoCP.components[0],variant_id:'wrong'}]}]).status,'pending','different sealed variant');
equal(resolveShopeeOfferPresentation(portoItems,portoMapping,[portoCP,{...oneCP,conversion_factor:2}]).status,'pending','same fingerprint two active presentations ambiguous');
equal(resolveShopeeOfferPresentation(portoItems,portoMapping,[{...portoCP,is_active:false}]).status,'pending','inactive kit');
equal(separationEconomicScope(portoMatch.items,{...portoCP,components:[...portoCP.components,{product_id:portoProduct,variant_id:'three-kg',quantity:1}]}).ready,false,'one-row kit cannot stand for missing component');
equal(separationEconomicScope(portoMatch.items,{...portoCP,composition_mode:'single'}).ready,false,'group cannot use simple presentation');
console.log('PASS E08-R6: one-row composite Porto Gel 2kg -> G07, envelope cubage, no stock or commercial writes');
