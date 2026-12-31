import {selectDispatchEconomicExpenses,type DispatchEconomicEntry,allocateHybridPool,buildHybridReport,cubageFromPackages,cubageForPhysicalRule,estimateFamilyCubage,estimatePhysicalRuleCubage,parseDispatchPhysicalRules,scopedLooseDispatchProfile,type FamilyProfile,type HybridOrder,type DispatchPolicy,type PackageDimension} from './b4Hybrid';
const eq=(a:unknown,b:unknown,msg:string)=>{if(JSON.stringify(a)!==JSON.stringify(b))throw Error(msg+': '+JSON.stringify(a));};
const policy:DispatchPolicy={fixedPct:30,envelopeDepthCm:5,fallbackOrderLiters:null};
const order=(id:string,liters:number|null,eligibility:HybridOrder['eligibility']='eligible'):HybridOrder=>({id,reference:id,channel:'shopee',account:'a',date:'2026-12-28',eligibility,cubage:{liters,source:liters===null?'unknown':'matrix_estimate'}});
const a=order('a',1),b=order('b',6),pickup=order('pickup',5,'excluded');
let r=allocateHybridPool(10000,[a,b,pickup],policy);
eq(r.rows.map(x=>x.amountCents),[2500,7500],'exemplo aprovado');eq(r.pendingCents,0,'conservação');eq(r.rows.length,2,'retirada excluída');
r=allocateHybridPool(101,[a,b],policy);eq(r.allocatedCents,101,'centavos exatos');
r=allocateHybridPool(10000,[a,order('missing',null)],policy);eq([r.allocatedCents,r.pendingCents],[3000,7000],'cubagem desconhecida não equivale a zero e preserva 70%');
r=allocateHybridPool(10000,[a,order('missing',null)],{...policy,fallbackOrderLiters:2});eq(r.allocatedCents,10000,'estimativa gerencial explicitamente configurada');
r=allocateHybridPool(10000,[a,order('uncertain',1,'uncertain')],policy);eq([r.allocatedCents,r.pendingCents],[3000,7000],'denominador incerto deixa parte variável pendente');
r=allocateHybridPool(0,[a,b],policy);eq(r.rows.map(x=>x.amountCents),[null,null],'sem despesa não é custo zero');
r=allocateHybridPool(10000,[],policy);eq(r.pendingCents,10000,'sem pedidos não apura');
const catalog:PackageDimension[]=[{productId:'box',variantId:'24',kind:'box',widthCm:16,heightCm:8,lengthCm:24},{productId:'b865c95d-9a36-4580-bbb4-2e483019acc8',variantId:null,kind:'envelope',widthCm:null,heightCm:null,lengthCm:null}];
eq(cubageFromPackages([{productId:'box',variantId:'24',quantity:2}],catalog,policy,'observed_packaging',2),{liters:6.144,source:'observed_packaging'},'duas caixas reais');
eq(cubageFromPackages([{productId:'box',variantId:'24',quantity:2}],catalog,policy,'observed_packaging',1).liters,null,'divergência volume não presume');
eq(cubageFromPackages([{productId:'b865c95d-9a36-4580-bbb4-2e483019acc8',variantId:null,quantity:1}],catalog,policy,'matrix_estimate'),{liters:3,source:'envelope_estimate'},'espessura estimada rotulada');
const familyProfiles=[{productId:'trufa',unit:'un',physical:120,liters:18},{productId:'po',unit:'g',physical:1000,liters:3}];
eq(estimateFamilyCubage([{productId:'trufa',unit:'un',quantity:480}],familyProfiles),{liters:72,source:'family_estimate'},'pedido grande estimado pela mesma família, não mesmo peso de pedido pequeno');
eq(estimateFamilyCubage([{productId:'trufa',unit:'un',quantity:120},{productId:'po',unit:'g',quantity:1000}],familyProfiles),{liters:21,source:'family_estimate'},'combina proxies em litros, não unidades');
eq(estimateFamilyCubage([{productId:'trufa',unit:'g',quantity:480}],familyProfiles).liters,null,'não cruza unidade');
let report=buildHybridReport([{id:'m1',entryId:'e1',cents:10000,routeId:null,directlyLinked:false},{id:'m2',entryId:'e2',cents:5000,routeId:'route',directlyLinked:false},{id:'m3',entryId:'e3',cents:2000,routeId:'route',directlyLinked:true}], [a,b],new Map([['route',[a,b]]]),policy);
eq([report.totalCents,report.allocatedCents,report.explicitlyAssociatedCents,report.pendingCents],[17000,15000,2000,0],'pool mensal e rota disjuntos e vínculo direto preservado');
// E08-R5: use the actual matrix shape (B01 22 loose biscuits; G11 1kg,
// 24x16x8 outer box). Values here are fixtures, not hard-coded production defaults.
const pieceLiters=cubageFromPackages([{productId:'box',variantId:'24',quantity:1}],catalog,policy,'matrix_estimate').liters!;
const biscuit=(variant_id:string)=>({product_id:'bis',variant_id,commercial_unit_label:'pacote',conversion_factor:22,composition_mode:'single',is_active:true});
const gldr={product_id:'gldr',variant_id:null,commercial_unit_label:'kg',conversion_factor:1000,composition_mode:'single',is_active:true};
const traditional=scopedLooseDispatchProfile('B01',biscuit('traditional'),'un',pieceLiters);
const chocolate=scopedLooseDispatchProfile('B01',biscuit('chocolate'),'un',pieceLiters);
const loose=scopedLooseDispatchProfile('G11',gldr,'g',pieceLiters,25000);
if(!traditional||!chocolate||!loose)throw Error('Perfis ativos do recorte devem existir');
const scopedProfiles:FamilyProfile[]=[...familyProfiles,traditional,chocolate,loose,{productId:'alfajor',unit:'un',physical:36,liters:6.144}];
const bis=(quantity:number,variantId='traditional')=>({productId:'bis',variantId,unit:'un',catalogUnit:'un',quantity});
const gl=(quantity:number)=>({productId:'gldr',variantId:null,unit:'g',catalogUnit:'g',quantity});
const pendingCases=[
 [bis(66)],[bis(66),bis(66,'chocolate')],[bis(66),bis(66,'chocolate')],
 [bis(132)],[bis(66,'chocolate')],[bis(110)],[bis(176)],
 [bis(22),bis(22,'chocolate')],[bis(176,'chocolate')],[bis(132,'chocolate')],[bis(176)],
 [gl(2000)],[gl(4000)],[gl(2000)],[gl(2000)],[gl(4000)],[gl(3000)],
 [{productId:'alfajor',variantId:'white',unit:'un',quantity:18},{productId:'alfajor',variantId:'dark',unit:'un',quantity:18},bis(22)],
];
eq(pendingCases.length,18,'18 format shapes in the current B4 gap');
eq(pendingCases.map(load=>estimateFamilyCubage(load,scopedProfiles).liters),[
 9.216,18.432,18.432,18.432,9.216,15.36,24.576,6.144,24.576,18.432,24.576,
 6.144,12.288,6.144,6.144,12.288,9.216,9.216
],'physical volume references scale known units; preserve mixed offers without B3 material writes');
eq(estimateFamilyCubage([bis(66)],scopedProfiles).source,'family_estimate','not observed packaging');
eq(estimateFamilyCubage([bis(22,'unmapped')],scopedProfiles).liters,null,'unknown physical variant cannot borrow loose profile');
eq(estimateFamilyCubage([{...bis(22),catalogUnit:'cx'}],scopedProfiles).liters,null,'declared loose unit cannot override sealed catalog unit');
eq(estimateFamilyCubage([{...bis(22),incompatiblePresentation:true}],scopedProfiles).liters,null,'explicit sealed or mismatched biscuit presentation fails closed');
eq(estimateFamilyCubage([bis(23)],scopedProfiles).liters,null,'unsupported partial pack remains pending');
eq(estimateFamilyCubage([gl(1)],scopedProfiles).liters,null,'one physical stock unit not interpreted as a full kg');
eq(estimateFamilyCubage([gl(25000)],scopedProfiles).liters,null,'whole original sack never inferred from loose profile');
eq(estimateFamilyCubage([{...gl(1000),incompatiblePresentation:true}],scopedProfiles).liters,null,'explicit sack not substituted even if quantity looks plausible');
eq(estimateFamilyCubage([{...gl(1000),variantId:'other'}],scopedProfiles).liters,null,'Glucodry identity requires its exact null variant');
eq(estimateFamilyCubage([bis(22),{productId:'unknown',unit:'un',quantity:1}],scopedProfiles).liters,null,'incomplete mixed order remains pending');
eq(estimateFamilyCubage([bis(22)],[...scopedProfiles,{...traditional,liters:99}]).liters,null,'conflicting scoped reference does not silently select either');
eq(scopedLooseDispatchProfile('B02',{...biscuit('sealed'),commercial_unit_label:'caixa',conversion_factor:1},'cx',36),null,'closed carton does not establish loose reference');
eq(scopedLooseDispatchProfile('G12',{...gldr,commercial_unit_label:'saco',conversion_factor:25000},'g',36,25000),null,'whole sack not a loose profile');
eq(scopedLooseDispatchProfile('G11',gldr,'g',pieceLiters,null),null,'unverified original-sack boundary does not expand loose estimates');
eq(scopedLooseDispatchProfile('G11',{...gldr,is_active:false},'g',pieceLiters,25000),null,'inactive CP ignored');
eq(estimateFamilyCubage([{productId:'trufa',variantId:'a',unit:'un',quantity:240},{productId:'trufa',variantId:'b',unit:'un',quantity:240}],scopedProfiles).liters,72,'existing A/T/P groups retain previous product-level behavior');
console.log('b4Hybrid.test: rateio e cubagem comprovados');

const period={start:'2026-12-01',end:'2027-01-01'};
const expense=(id:string,value:number|string,patch:Partial<DispatchEconomicEntry>={}):DispatchEconomicEntry=>({id,value,order_id:null,description:null,competence_date:null,import_transaction_date:null,issue_date:null,import_source:null,...patch});
const realShape=[
 ...Array.from({length:5},(_,i)=>expense('competence'+i,'40.00',{competence_date:'2026-12-11',import_transaction_date:'2026-12-10',import_source:'extrato_cartao'})),
 ...Array.from({length:10},(_,i)=>expense('import'+i,'40',{import_transaction_date:'2026-12-22',import_source:'FIN04_OFX_REVIEW'})),
 expense('import-last','111.85',{import_transaction_date:'2026-12-26',import_source:'FIN04_OFX_REVIEW'}),
];
const pool=selectDispatchEconomicExpenses(realShape,period);
eq([pool.totalCents,pool.selected.length,pool.sourceCounts],[71185,16,{competence:5,import_transaction:11,issue:0}],'December documented fuel purchases by economic date, including unpaid card charges');
eq(selectDispatchEconomicExpenses(realShape,{start:'2027-01-01',end:'2027-02-01'}).totalCents,0,'invoice due next month does not repeat cost');
const afterPayment=realShape.map(e=>({...e,value_paid:e.value,payment_date:'2027-01-17',due_date:'2027-01-17'}));
eq(selectDispatchEconomicExpenses(afterPayment,period).totalCents,71185,'later financial payment never changes economic cost or date');
eq(selectDispatchEconomicExpenses(afterPayment,{start:'2027-01-01',end:'2027-02-01'}).totalCents,0,'no duplicate after settlement');
const undatedFuture={...expense('undated',10),due_date:'2026-12-31',payment_date:'2026-12-31'};
const check=selectDispatchEconomicExpenses([
 expense('competence-wins',40,{competence_date:'2026-12-30',import_transaction_date:'2027-01-02',import_source:'card'}),
 expense('issue',30,{issue_date:'2026-12-31'}),
 expense('not-imported',20,{import_transaction_date:'2026-12-22'}),
 undatedFuture,
 expense('invalid',-3,{competence_date:'2026-12-01'}),
 expense('bad-date',1,{competence_date:'2026-12-32',issue_date:'2026-12-01'}),
],period);
eq([check.totalCents,check.sourceCounts,check.undatedCount,check.undatedCents,check.invalidCount],[7000,{competence:1,import_transaction:0,issue:1},3,3100,1],'missing/invalid dates remain unallocated and explicit competence prevails');
let rejected=false;try{selectDispatchEconomicExpenses([realShape[0],realShape[0]],period)}catch{rejected=true}eq(rejected,true,'duplicate expense ID blocked');
const byExpense=pool.selected.map(e=>({id:e.id,entryId:e.id,cents:e.cents,routeId:null,directlyLinked:false}));
report=buildHybridReport(byExpense,[a,order('unknown',null),pickup],new Map(),policy);
eq([report.totalCents,report.allocatedCents,report.pendingCents],[71185,21356,49829],'same 30/70 allocator leaves unsupported cubage pending');
console.log('PASS: E08 B4, separate economic date and payment, unallocated dates and exact centavo conservation.');

 // E08-R7: twelve confirmed patterns from actual December physical rows;
 // original buckets have unknown dimensions until a manager enters them.
 const confirmedRules=parseDispatchPhysicalRules({"rules":[{"parts":[{"productId":"c70dd4b4-bc59-4d88-81ef-1a8c47315560","variantIds":["1a3d59a6-4712-4afd-811a-5a72aad76fa9","f6588f52-6e28-4ce9-b492-a95c847d5c0c"],"unit":"g","quantity":400}],"packageProfileCode":"B3-MATRIZ-V11-G11"},{"parts":[{"productId":"c70dd4b4-bc59-4d88-81ef-1a8c47315560","variantIds":["1a3d59a6-4712-4afd-811a-5a72aad76fa9","f6588f52-6e28-4ce9-b492-a95c847d5c0c"],"unit":"g","quantity":1000}],"packageProfileCode":"B3-MATRIZ-V11-G11"},{"parts":[{"productId":"c177f332-a1c7-4276-9cef-7b81af920174","variantIds":[null],"unit":"g","quantity":1000}],"packageProfileCode":"B3-MATRIZ-V11-G11"},{"parts":[{"productId":"78fd74e2-1dc8-4c10-94a3-e661de6f8ba8","variantIds":[null],"unit":"g","quantity":3000}],"packages":[{"productId":"fe46fcd4-7e2a-484e-a60c-eab4e9a9fa86","variantId":"e30eb4a6-6a1e-4e09-8930-c075b45c80a6","quantity":1}]},{"parts":[{"productId":"62cf9f63-be04-4261-ad11-569028dd1125","variantIds":["d89e1dba-ca80-4136-b9f3-225fb80b6dfb","e4d756c8-f324-4ac0-b9ff-6adae24f5310"],"unit":"un","quantity":8},{"productId":"e090a32c-a214-40aa-a409-e57c8ea9273c","variantIds":[null],"unit":"un","quantity":1}],"packageProfileCode":"B3-MATRIZ-V11-A02"},{"parts":[{"productId":"4cf3d108-455e-4369-9175-c4539d513e55","variantIds":["a76edf1d-be1f-4ae5-96a5-38523512b7db"],"unit":"un","quantity":4}],"packages":[{"productId":"fe46fcd4-7e2a-484e-a60c-eab4e9a9fa86","variantId":"e30eb4a6-6a1e-4e09-8930-c075b45c80a6","quantity":1}]},{"parts":[{"productId":"6e757550-a9b6-4644-8164-8c802760e373","variantIds":["5d4602ba-0db4-4095-8866-6e702fa192c5"],"unit":"un","quantity":1}],"packages":[{"productId":"6e757550-a9b6-4644-8164-8c802760e373","variantId":"5d4602ba-0db4-4095-8866-6e702fa192c5","quantity":1}]},{"parts":[{"productId":"6e757550-a9b6-4644-8164-8c802760e373","variantIds":["9173505d-7720-40b6-8040-84d68a3c2334"],"unit":"un","quantity":1}],"packages":[{"productId":"6e757550-a9b6-4644-8164-8c802760e373","variantId":"9173505d-7720-40b6-8040-84d68a3c2334","quantity":1}]}]});
 eq(confirmedRules.length,8,'versioned rule structure');
 const remainingRows={"PED-00513":[{"productId":"6e757550-a9b6-4644-8164-8c802760e373","variantId":"5d4602ba-0db4-4095-8866-6e702fa192c5","unit":"un","catalogUnit":"un","quantity":1}],"PED-00517":[{"productId":"62cf9f63-be04-4261-ad11-569028dd1125","variantId":"d89e1dba-ca80-4136-b9f3-225fb80b6dfb","unit":"un","catalogUnit":"un","quantity":4},{"productId":"62cf9f63-be04-4261-ad11-569028dd1125","variantId":"e4d756c8-f324-4ac0-b9ff-6adae24f5310","unit":"un","catalogUnit":"un","quantity":4},{"productId":"e090a32c-a214-40aa-a409-e57c8ea9273c","variantId":null,"unit":"un","catalogUnit":"un","quantity":1}],"PED-00522":[{"productId":"78fd74e2-1dc8-4c10-94a3-e661de6f8ba8","variantId":null,"unit":"g","catalogUnit":"g","quantity":3000}],"PED-00563":[{"productId":"c70dd4b4-bc59-4d88-81ef-1a8c47315560","variantId":"1a3d59a6-4712-4afd-811a-5a72aad76fa9","unit":"g","catalogUnit":"g","quantity":400}],"PED-00572":[{"productId":"62cf9f63-be04-4261-ad11-569028dd1125","variantId":"d89e1dba-ca80-4136-b9f3-225fb80b6dfb","unit":"un","catalogUnit":"un","quantity":4},{"productId":"62cf9f63-be04-4261-ad11-569028dd1125","variantId":"e4d756c8-f324-4ac0-b9ff-6adae24f5310","unit":"un","catalogUnit":"un","quantity":4},{"productId":"e090a32c-a214-40aa-a409-e57c8ea9273c","variantId":null,"unit":"un","catalogUnit":"un","quantity":1}],"PED-00573":[{"productId":"62cf9f63-be04-4261-ad11-569028dd1125","variantId":"d89e1dba-ca80-4136-b9f3-225fb80b6dfb","unit":"un","catalogUnit":"un","quantity":8},{"productId":"e090a32c-a214-40aa-a409-e57c8ea9273c","variantId":null,"unit":"un","catalogUnit":"un","quantity":1}],"PED-00583":[{"productId":"c177f332-a1c7-4276-9cef-7b81af920174","variantId":null,"unit":"g","catalogUnit":"g","quantity":1000},{"productId":"4cf3d108-455e-4369-9175-c4539d513e55","variantId":"a76edf1d-be1f-4ae5-96a5-38523512b7db","unit":"un","catalogUnit":"un","quantity":4}],"PED-00598":[{"productId":"c70dd4b4-bc59-4d88-81ef-1a8c47315560","variantId":"1a3d59a6-4712-4afd-811a-5a72aad76fa9","unit":"g","catalogUnit":"g","quantity":400}],"PED-00616":[{"productId":"62cf9f63-be04-4261-ad11-569028dd1125","variantId":"e4d756c8-f324-4ac0-b9ff-6adae24f5310","unit":"un","catalogUnit":"un","quantity":3},{"productId":"62cf9f63-be04-4261-ad11-569028dd1125","variantId":"d89e1dba-ca80-4136-b9f3-225fb80b6dfb","unit":"un","catalogUnit":"un","quantity":3},{"productId":"c177f332-a1c7-4276-9cef-7b81af920174","variantId":null,"unit":"g","catalogUnit":"g","quantity":1000}],"PED-00617":[{"productId":"6e757550-a9b6-4644-8164-8c802760e373","variantId":"9173505d-7720-40b6-8040-84d68a3c2334","unit":"un","catalogUnit":"un","quantity":1}],"PED-00623":[{"productId":"62cf9f63-be04-4261-ad11-569028dd1125","variantId":"d89e1dba-ca80-4136-b9f3-225fb80b6dfb","unit":"un","catalogUnit":"un","quantity":4},{"productId":"62cf9f63-be04-4261-ad11-569028dd1125","variantId":"e4d756c8-f324-4ac0-b9ff-6adae24f5310","unit":"un","catalogUnit":"un","quantity":4},{"productId":"e090a32c-a214-40aa-a409-e57c8ea9273c","variantId":null,"unit":"un","catalogUnit":"un","quantity":1}],"PED-00656":[{"productId":"c70dd4b4-bc59-4d88-81ef-1a8c47315560","variantId":"1a3d59a6-4712-4afd-811a-5a72aad76fa9","unit":"g","catalogUnit":"g","quantity":400}],"PED-00667":[{"productId":"6e757550-a9b6-4644-8164-8c802760e373","variantId":"9173505d-7720-40b6-8040-84d68a3c2334","unit":"un","catalogUnit":"un","quantity":1}],"PED-00709":[{"productId":"6e757550-a9b6-4644-8164-8c802760e373","variantId":"9173505d-7720-40b6-8040-84d68a3c2334","unit":"un","catalogUnit":"un","quantity":1}],"PED-00710":[{"productId":"6e757550-a9b6-4644-8164-8c802760e373","variantId":"9173505d-7720-40b6-8040-84d68a3c2334","unit":"un","catalogUnit":"un","quantity":1}],"PED-00716":[{"productId":"6e757550-a9b6-4644-8164-8c802760e373","variantId":"9173505d-7720-40b6-8040-84d68a3c2334","unit":"un","catalogUnit":"un","quantity":1}],"PED-00747":[{"productId":"c70dd4b4-bc59-4d88-81ef-1a8c47315560","variantId":"1a3d59a6-4712-4afd-811a-5a72aad76fa9","unit":"g","catalogUnit":"g","quantity":1000}],"PED-00757":[{"productId":"6e757550-a9b6-4644-8164-8c802760e373","variantId":"5d4602ba-0db4-4095-8866-6e702fa192c5","unit":"un","catalogUnit":"un","quantity":1}],"PED-00758":[{"productId":"62cf9f63-be04-4261-ad11-569028dd1125","variantId":"e4d756c8-f324-4ac0-b9ff-6adae24f5310","unit":"un","catalogUnit":"un","quantity":6},{"productId":"c70dd4b4-bc59-4d88-81ef-1a8c47315560","variantId":"1a3d59a6-4712-4afd-811a-5a72aad76fa9","unit":"g","catalogUnit":"g","quantity":400},{"productId":"141908ce-a550-47c6-b19a-095cd3ee18e7","variantId":"4395896e-833a-494c-a4ce-9784f3f2aa22","unit":"un","catalogUnit":"un","quantity":5},{"productId":"141908ce-a550-47c6-b19a-095cd3ee18e7","variantId":"576e93dc-0076-44e2-8570-7e9bca4bdde8","unit":"un","catalogUnit":"un","quantity":5},{"productId":"141908ce-a550-47c6-b19a-095cd3ee18e7","variantId":"efeadaea-134f-4e4b-af53-7bfa1a7136f4","unit":"un","catalogUnit":"un","quantity":5},{"productId":"141908ce-a550-47c6-b19a-095cd3ee18e7","variantId":"9318d443-28ac-4a5e-af15-6ea3928d7216","unit":"un","catalogUnit":"un","quantity":5},{"productId":"141908ce-a550-47c6-b19a-095cd3ee18e7","variantId":"962731b8-d5b8-4fcb-acd9-981965d6bcc4","unit":"un","catalogUnit":"un","quantity":5},{"productId":"141908ce-a550-47c6-b19a-095cd3ee18e7","variantId":"38b34351-1ca3-4920-9e1a-acfa936c3328","unit":"un","catalogUnit":"un","quantity":5}]};
 const dimensionsR7:PackageDimension[]=[
 {productId:'fe46fcd4-7e2a-484e-a60c-eab4e9a9fa86',variantId:'e30eb4a6-6a1e-4e09-8930-c075b45c80a6',kind:'box',widthCm:25,lengthCm:25,heightCm:16},
 ];
 const r7Profiles:FamilyProfile[]=[
 {productId:'62cf9f63-be04-4261-ad11-569028dd1125',unit:'un',physical:6,liters:3.072},
 {productId:'62cf9f63-be04-4261-ad11-569028dd1125',unit:'un',physical:18,liters:3.072},
 {productId:'141908ce-a550-47c6-b19a-095cd3ee18e7',unit:'un',physical:30,liters:6.144},
 ];
 const ruleVolume=(r:typeof confirmedRules[number])=>r.packageProfileCode?{liters:3.072,source:'matrix_estimate' as const}:cubageFromPackages(r.packages??[],dimensionsR7,policy,'matrix_estimate');
 const estimateR7=(rows:typeof remainingRows['PED-00513'])=>estimatePhysicalRuleCubage(rows,confirmedRules,ruleVolume,r7Profiles);
 const result=Object.entries(remainingRows).map(([id,rows])=>[id,estimatePhysicalRuleCubage(rows,confirmedRules,ruleVolume,r7Profiles)?.liters??null]);
 eq(result.filter(([,liters])=>liters!==null).length,12,'12 of 19 physical order forms receive references');
 eq(result.filter(([,liters])=>liters===null).length,7,'seven original bucket shapes remain without actual dimensions');
 eq(result.find(([id])=>id==='PED-00522')?.[1],10,'3kg maltodextrina uses 25x25x16 box');
 eq(result.find(([id])=>id==='PED-00517')?.[1],3.072,'heart and eight alfajores are one reference, no double cubage');
 eq(result.find(([id])=>id==='PED-00583')?.[1],13.072,'peanut plus four eggs; proxy not physical package count');
 eq(result.find(([id])=>id==='PED-00758')?.[1],12.288,'chocolate plus two known product families');
 const sourceR7=remainingRows['PED-00563'];
 eq(estimatePhysicalRuleCubage(sourceR7,[...confirmedRules,confirmedRules[0]],ruleVolume,r7Profiles)?.liters,null,'overlap fails closed');
 eq(estimatePhysicalRuleCubage(sourceR7.map(l=>({...l,catalogUnit:'un'})),confirmedRules,ruleVolume,r7Profiles),null,'no grams inference from closed stock');
 eq(estimatePhysicalRuleCubage(sourceR7.map(l=>({...l,quantity:401})),confirmedRules,ruleVolume,r7Profiles),null,'no unsupported amount');
 eq(estimatePhysicalRuleCubage([...sourceR7,{...sourceR7[0],productId:'unknown'}],confirmedRules,ruleVolume,r7Profiles)?.liters,null,'mixed unknown keeps order unresolved');
 eq(parseDispatchPhysicalRules({rules:[{parts:[],packages:[]}]}),[],'malformed policy not applied');
 eq(estimatePhysicalRuleCubage(sourceR7,[],ruleVolume,r7Profiles),null,'missing policy does not modify previous reader');
 dimensionsR7.push({productId:'6e757550-a9b6-4644-8164-8c802760e373',variantId:'5d4602ba-0db4-4095-8866-6e702fa192c5',kind:'box',widthCm:20,lengthCm:20,heightCm:20});
 eq(estimateR7(remainingRows['PED-00513'])?.liters,8,'illustrative dimension edit enables original bucket without B3 material');
 console.log('PASS E08-R7: 12 confirmed physical order shapes; 7 buckets await dimensions; no fictitious B3 consumption.');

 const withAnalogue=parseDispatchPhysicalRules({"rules":[{"parts":[{"productId":"c70dd4b4-bc59-4d88-81ef-1a8c47315560","variantIds":["1a3d59a6-4712-4afd-811a-5a72aad76fa9","f6588f52-6e28-4ce9-b492-a95c847d5c0c"],"unit":"g","quantity":400}],"packageProfileCode":"B3-MATRIZ-V11-G11"},{"parts":[{"productId":"c70dd4b4-bc59-4d88-81ef-1a8c47315560","variantIds":["1a3d59a6-4712-4afd-811a-5a72aad76fa9","f6588f52-6e28-4ce9-b492-a95c847d5c0c"],"unit":"g","quantity":1000}],"packageProfileCode":"B3-MATRIZ-V11-G11"},{"parts":[{"productId":"c177f332-a1c7-4276-9cef-7b81af920174","variantIds":[null],"unit":"g","quantity":1000}],"packageProfileCode":"B3-MATRIZ-V11-G11"},{"parts":[{"productId":"78fd74e2-1dc8-4c10-94a3-e661de6f8ba8","variantIds":[null],"unit":"g","quantity":3000}],"packages":[{"productId":"fe46fcd4-7e2a-484e-a60c-eab4e9a9fa86","variantId":"e30eb4a6-6a1e-4e09-8930-c075b45c80a6","quantity":1}]},{"parts":[{"productId":"62cf9f63-be04-4261-ad11-569028dd1125","variantIds":["d89e1dba-ca80-4136-b9f3-225fb80b6dfb","e4d756c8-f324-4ac0-b9ff-6adae24f5310"],"unit":"un","quantity":8},{"productId":"e090a32c-a214-40aa-a409-e57c8ea9273c","variantIds":[null],"unit":"un","quantity":1}],"packageProfileCode":"B3-MATRIZ-V11-A02"},{"parts":[{"productId":"4cf3d108-455e-4369-9175-c4539d513e55","variantIds":["a76edf1d-be1f-4ae5-96a5-38523512b7db"],"unit":"un","quantity":4}],"packages":[{"productId":"fe46fcd4-7e2a-484e-a60c-eab4e9a9fa86","variantId":"e30eb4a6-6a1e-4e09-8930-c075b45c80a6","quantity":1}]},{"parts":[{"productId":"6e757550-a9b6-4644-8164-8c802760e373","variantIds":["5d4602ba-0db4-4095-8866-6e702fa192c5"],"unit":"un","quantity":1}],"packages":[{"productId":"6e757550-a9b6-4644-8164-8c802760e373","variantId":"5d4602ba-0db4-4095-8866-6e702fa192c5","quantity":1}],"estimatedDimensions":{"widthCm":17.7,"lengthCm":17.7,"heightCm":17,"sourceUrl":"https://alphaplast.com.br/baldes.php"}},{"parts":[{"productId":"6e757550-a9b6-4644-8164-8c802760e373","variantIds":["9173505d-7720-40b6-8040-84d68a3c2334"],"unit":"un","quantity":1}],"packages":[{"productId":"6e757550-a9b6-4644-8164-8c802760e373","variantId":"9173505d-7720-40b6-8040-84d68a3c2334","quantity":1}],"estimatedDimensions":{"widthCm":25.85,"lengthCm":25.85,"heightCm":25.15,"sourceUrl":"https://pcembalagensindustriais.com.br/balde-plastico-10-litros/"}}]});
 const missingBucketDimensions:PackageDimension[]=[
 ...dimensionsR7.filter(d=>d.productId!=='6e757550-a9b6-4644-8164-8c802760e373'),
 {productId:'6e757550-a9b6-4644-8164-8c802760e373',variantId:'5d4602ba-0db4-4095-8866-6e702fa192c5',kind:'box',widthCm:null,heightCm:null,lengthCm:null},
 {productId:'6e757550-a9b6-4644-8164-8c802760e373',variantId:'9173505d-7720-40b6-8040-84d68a3c2334',kind:'box',widthCm:null,heightCm:null,lengthCm:null}
 ];
 const proxyVolume=(r:typeof confirmedRules[number])=>r.packageProfileCode?ruleVolume(r):cubageForPhysicalRule(r,missingBucketDimensions,policy);
 const fullResult=Object.entries(remainingRows).map(([id,rows])=>[id,estimatePhysicalRuleCubage(rows,withAnalogue,proxyVolume,r7Profiles)?.liters??null]);
 eq(fullResult.filter(([,v])=>v!==null).length,19,'all 19 remaining patterns with two separately labelled bucket analogues');
 eq(fullResult.find(([id])=>id==='PED-00513')?.[1],5.32593,'3kg original bucket analogue');
 eq(fullResult.find(([id])=>id==='PED-00617')?.[1],16.805796,'10kg original bucket analogue');
 eq(cubageForPhysicalRule(withAnalogue[6],dimensionsR7,policy).liters,8,'actual complete dimensions override web analogue');
 eq(cubageForPhysicalRule(withAnalogue[6],missingBucketDimensions.map(d=>d.variantId===withAnalogue[6].packages![0].variantId?{...d,heightCm:18}:d),policy).liters,null,'partial measurement does not mix with analogue');
 eq(cubageForPhysicalRule(withAnalogue[6],[],policy).liters,null,'analogue cannot resurrect missing variant');
 eq(allocateHybridPool(71185,[order('prior',3),order('jadlog',19.8),...fullResult.map(([id,liters])=>order(String(id),Number(liters)))],policy).pendingCents,0,'complete reference pool conserves all cents once mode confirmed');
 console.log('PASS: analogues used only for original variants without any dimensions; all remaining reference forms.');
eq(estimatePhysicalRuleCubage(remainingRows['PED-00513'],withAnalogue,proxyVolume,r7Profiles)?.source,'policy_estimate','web analogue visibly remains managerial estimate');

 // Balde de Glucose de Milho 10 kg confirmado pelo proprietário em 31/12.
 const glucoseRule = parseDispatchPhysicalRules({rules:[{"parts":[{"productId":"788f7d5a-276c-49c8-8171-cccf7621e2fe","variantIds":["beb66a4e-ce39-4c8b-b85c-22308f8dc6d2"],"unit":"un","quantity":1}],"packages":[{"productId":"788f7d5a-276c-49c8-8171-cccf7621e2fe","variantId":"beb66a4e-ce39-4c8b-b85c-22308f8dc6d2","quantity":1}],"estimatedDimensions":{"widthCm":25.85,"lengthCm":25.85,"heightCm":25.15,"sourceUrl":"https://pcembalagensindustriais.com.br/balde-plastico-10-litros/"}}]});
 eq(glucoseRule.length,1,'padrão de balde de glucose válido');
 const glucoseLoad=[{productId:'788f7d5a-276c-49c8-8171-cccf7621e2fe',variantId:'beb66a4e-ce39-4c8b-b85c-22308f8dc6d2',unit:'un',catalogUnit:'un',quantity:1}];
 const glucoseDims:PackageDimension[]=[{productId:glucoseLoad[0].productId,variantId:glucoseLoad[0].variantId,kind:'box',widthCm:null,lengthCm:null,heightCm:null}];
 const glucoseReference=estimatePhysicalRuleCubage(glucoseLoad,glucoseRule,r=>cubageForPhysicalRule(r,glucoseDims,policy),[]);
 eq(glucoseReference,{liters:16.805796,source:'policy_estimate'},'balde original 10 kg permanece estimativa B4');
 eq(estimatePhysicalRuleCubage(glucoseLoad.map(i=>({...i,variantId:'other'})),glucoseRule,r=>cubageForPhysicalRule(r,glucoseDims,policy),[]),null,'não aplicar a outra apresentação');
 eq(estimatePhysicalRuleCubage(glucoseLoad.map(i=>({...i,quantity:2})),glucoseRule,r=>cubageForPhysicalRule(r,glucoseDims,policy),[]),null,'não presumir consolidação de dois baldes');
 eq(cubageForPhysicalRule(glucoseRule[0],glucoseDims.map(d=>({...d,widthCm:30,lengthCm:30,heightCm:20})),policy).liters,18,'medidas cadastradas têm prioridade');
 eq(cubageForPhysicalRule(glucoseRule[0],glucoseDims.map(d=>({...d,widthCm:30})),policy).liters,null,'medição parcial não mistura estimativas');
 eq(allocateHybridPool(71185,[order('known',3),{...order('PED-00771',glucoseReference!.liters),cubage:glucoseReference!}],policy).pendingCents,0,'parcela variável desbloqueada apenas com referência elegível');
 console.log('PASS: balde original de glucose 10 kg restrito à identidade confirmada; nenhuma embalagem B3 criada.');
