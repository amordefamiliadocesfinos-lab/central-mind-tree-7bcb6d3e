import {selectDispatchEconomicExpenses,type DispatchEconomicEntry,allocateHybridPool,buildHybridReport,cubageFromPackages,estimateFamilyCubage,type HybridOrder,type DispatchPolicy,type PackageDimension} from './b4Hybrid';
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
