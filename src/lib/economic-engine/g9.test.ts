import { buildB8Components } from './b8';
import { buildB9Components, calculateB9CapitalCost } from './b9';
import { composeEconomicResult } from './composer';

function eq(a: unknown,b: unknown,m:string){if(!Object.is(a,b))throw new Error(m+': '+String(a)+' != '+String(b));}

const b8Pending = buildB8Components({
  facts:[{
    id:'rent-1',
    category:'B8.1',
    name:'Aluguel',
    observedValue:1000,
    periodStart:'2026-10-01',
    periodEnd:'2026-10-31',
  }],
  allocation:{status:'pending'},
});
eq(b8Pending[0].costState,'METHODOLOGY_PENDING','B8 observado sem rateio deve ficar pendente');
eq(b8Pending[0].amount,null,'B8 não deve ratear automaticamente');

const b8Allocated = buildB8Components({
  facts:[{
    id:'rent-1',
    category:'B8.1',
    name:'Aluguel',
    observedValue:1000,
    periodStart:'2026-10-01',
    periodEnd:'2026-10-31',
  }],
  allocation:{
    status:'homologated',
    driver:'revenue',
    numerator:100,
    denominator:1000,
    ruleVersion:'test-v1',
  },
});
eq(b8Allocated[0].amount,100,'B8 homologado usa driver explícito');

const b9Pending = buildB9Components({
  capitalBaseValue:5000,
  method:{status:'pending'},
});
eq(b9Pending[0].costState,'METHODOLOGY_PENDING','B9 não inventa taxa de capital');
eq(b9Pending[0].amount,null,'B9 pendente não entra no resultado');

const expectedCapital = 5000 * 0.12 * (30/365);
eq(calculateB9CapitalCost({capitalBaseValue:5000,annualRatePct:12,days:30}),expectedCapital,'fórmula B9');
const b9Known = buildB9Components({
  capitalBaseValue:5000,
  method:{status:'homologated',annualRatePct:12,days:30,base:'inventory',ruleVersion:'capital-v1'},
});
eq(b9Known[0].amount,expectedCapital,'B9 homologado calcula custo de capital');

const structuralPending = composeEconomicResult({
  components:[
    {
      id:'b1',economicKey:'b1',block:'B1',itemName:'direto',amount:40,currency:'BRL',unit:'pedido',
      effect:'COST',numericNature:'SIMULATED',costState:'APPLICABLE_WITH_VALUE',knowledgeState:'KNOWN',
      incidence:'I-T',sourceDomain:'test'
    },
    ...b8Pending,
    ...b9Pending,
  ],
  revenue:{amount:100,currency:'BRL',numericNature:'SIMULATED',sourceDomain:'test'},
});
eq(structuralPending.contribution.amount,60,'N6 permanece disponível antes de B8/B9');
eq(structuralPending.structural.amount,null,'N7 não fecha sem metodologias B8/B9');
eq(structuralPending.structural.completeness,'PARTIAL','N7 declara pendência estrutural');



// A cost pool is one period, with each source counted once.
const rent = {id:'rent-1',category:'B8.1' as const,name:'Aluguel',observedValue:1000,periodStart:'2026-10-01',periodEnd:'2026-10-31',sourceEntity:'financial_entries',sourceId:'source-rent'};
const rule = {status:'homologated' as const,driver:'revenue' as const,numerator:100,denominator:1000,ruleVersion:'test-v1'};
for (const [label,facts] of [
  ['id repetido',[rent,rent]],
  ['origem repetida com id distinto',[rent,{...rent,id:'other'}]],
  ['períodos misturados',[rent,{...rent,id:'other',sourceId:'other',periodStart:'2026-11-01',periodEnd:'2026-11-30'}]],
  ['data impossível',[{...rent,periodStart:'2026-09-31'}]],
  ['valor inválido',[rent,{...rent,id:'other',sourceId:'other',observedValue:NaN}]],
  ['soma não finita',[{...rent,observedValue:Number.MAX_VALUE},{...rent,id:'other',sourceId:'other',observedValue:Number.MAX_VALUE}]],
] as const) {
  eq(buildB8Components({facts:[...facts],allocation:rule})[0].amount,null,`B8 deve manter pendente: ${label}`);
}
for (const patch of [{numerator:1001},{denominator:Infinity},{numerator:Infinity},{denominator:0},{ruleVersion:' '}]) {
  eq(buildB8Components({facts:[rent],allocation:{...rule,...patch}})[0].amount,null,'B8 não apropria base de rateio inválida');
}
eq(buildB8Components({facts:[rent],allocation:{...rule,numerator:0}})[0].amount,0,'B8 aceita zero explicitamente comprovado');
eq(buildB8Components({facts:[],allocation:rule})[0].amount,null,'B8 sem pool é desconhecido, não zero');

const capitalRule = {status:'homologated' as const,annualRatePct:12,days:30,base:'inventory' as const,ruleVersion:'capital-v1'};
eq(buildB9Components({capitalBaseValue:null,method:capitalRule})[0].amount,null,'B9 sem base não apurado');
eq(buildB9Components({capitalBaseValue:0,method:capitalRule})[0].amount,0,'B9 com base explicitamente zero');
eq(buildB9Components({capitalBaseValue:5000,method:{...capitalRule,ruleVersion:' '}})[0].amount,null,'B9 exige método versionado');
eq(calculateB9CapitalCost({capitalBaseValue:Number.MAX_VALUE,annualRatePct:200,days:365}),null,'B9 rejeita resultado não finito');
console.log('economic-engine/g9.test: OK');
