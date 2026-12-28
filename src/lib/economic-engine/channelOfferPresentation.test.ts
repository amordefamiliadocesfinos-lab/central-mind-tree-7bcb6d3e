import {singleShopeeOfferKey,resolveShopeeOfferPresentation,type CanonicalPresentation} from './channelOfferPresentation.ts';
import {separationEconomicKitId,separationEconomicScope} from './separationScope.ts';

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
