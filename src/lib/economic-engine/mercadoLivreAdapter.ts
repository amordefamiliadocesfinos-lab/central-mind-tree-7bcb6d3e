import type {ChannelAdapterResult} from './channelAdapter';
import type {EconomicComponent} from './domain';
export const ML_ESTIMATE_VERSION='ml-manual-estimate-v1';
export type MercadoLivreEstimateInput={
 orderId:string; channelAccountId:string|null;
 nominalOrderValue:boolean;
 feeBasis:string; commissionPct:string; fixedFeePerOrder:string;
 sourceNote:string;
};
const parse=(raw:string,max?:number):number|null=>{
 if(!/^\d+(?:\.\d+)?$/.test(raw.trim()))return null;
 const n=Number(raw);
 return Number.isFinite(n)&&n>=0&&n<=Number.MAX_SAFE_INTEGER/100&& (max===undefined||n<=max)?n:null;
};
const cents=(n:number|null)=>n===null||!Number.isSafeInteger(Math.round(n*100))?null:Math.round(n*100)/100;
export function calculateMercadoLivreAdapterScenario(input:MercadoLivreEstimateInput):ChannelAdapterResult<{
 feeBasis:number|null; commission:number|null; fixedFee:number|null; partialFeeSubtotal:number|null; nominalOrderValue:boolean;
}>{
 const valid=!!input.orderId&&!!input.channelAccountId&&!!input.sourceNote.trim();
 const basis=parse(input.feeBasis),pct=parse(input.commissionPct,100);
 const feeBasis=valid&&basis!==null&&basis>0?cents(basis):null;
 const commission=feeBasis!==null&&pct!==null?cents(feeBasis*pct/100):null;
 const fixedFee=valid?cents(parse(input.fixedFeePerOrder)):null;
 const key='b5:mercado_livre:'+input.orderId+':';
 const row=(id:string,name:string,amount:number|null,notes:string):EconomicComponent=>({
  id:key+id,economicKey:key+id,block:'B5',itemName:name,amount,currency:'BRL',unit:'pedido',incidence:'I-P',effect:'COST',
  numericNature:amount===null?'FUTURE_UNDEFINED':'ESTIMATED',
  costState:amount===null?'METHODOLOGY_PENDING':'APPLICABLE_WITH_VALUE',knowledgeState:amount===null?'UNKNOWN':'KNOWN',
  sourceDomain:'Precificação/Canal',sourceEntity:'manual_simulation',sourceId:input.orderId||null,
  scope:input.channelAccountId,ruleVersion:null,confidence:amount===null?'unknown':'low',notes:notes+(input.sourceNote.trim()?' Premissa manual: '+input.sourceNote.trim().slice(0,300):''),
 });
 const components=[
  row('commission','Tarifa de venda ML — estimativa',commission,'Base e percentual informados explicitamente; não são regra vigente comprovada.'),
  row('fixed','Tarifa fixa ML — estimativa total do pedido',fixedFee,'Valor total informado; não inferir faixa, quantidade ou incidência por unidade.'),
  row('coverage','Outros custos e benefícios do canal — cobertura pendente',null,'Campanhas, subsídios e demais tarifas não presumidos; frete B4 e financeiro B6 separados.'),
 ];
 const known=[commission,fixedFee].filter((n):n is number=>n!==null);
 const warnings=['Estimativa local e parcial; não é tarifa homologada, repasse, margem ou pagamento. Não somar às evidências documentais B5.'];
 if(input.nominalOrderValue)warnings.push('Pedido de PDF com preço nominal provisório; não equivale ao valor comercial efetivo.');
 if(!valid)warnings.push('Conta comercial e origem da premissa precisam ser informadas.');
 return {meta:{adapter:'mercado_livre',marketplace:'mercado_livre',channelAccountId:input.channelAccountId,offerMappingId:null,
  rule:{engineVersion:ML_ESTIMATE_VERSION,ruleVersion:null,effectiveFrom:null,effectiveTo:null,sourceRefs:[]},warnings,confidence:'low'},
  components,scenario:{feeBasis,commission,fixedFee,partialFeeSubtotal:known.length?cents(known.reduce((a,b)=>a+b,0)):null,nominalOrderValue:input.nominalOrderValue}};
}
