// FIN-RC01/E3-R: combine the existing economic readers without reapplying
// platform fees, spreading cost across instalments or claiming final profit.
import {MANAGEMENT_TARGET_PCT,marginTargetDistanceCents} from './shopeeEscrowForecast.ts';
import type {B1Reference} from './readMultichannelB1';
import type {AdditionalCosts,EconomicLine} from './shopeeExtendedMargin';
import type {ChannelRow} from './multichannelReceivables';
export const BLOCKS=['B1','B2','B3','B4','B5','B6','B7','B8','B9'] as const;
const valid=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const rounded=(v:number|null|undefined)=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&Number.isSafeInteger(Math.round(v*100))?Math.round(v*100):null;
const labels:Record<string,string>={B1:'Aquisição/produção',B2:'Apresentação',B3:'Preparação',B4:'Logística',B5:'Canal e tarifas',B6:'Financeiro/fiscal',B7:'Ocorrências',B8:'Estrutura',B9:'Capital separado'};
export type ChannelCostLine=EconomicLine&{complete:boolean};
export type ChannelMarginBasis={base:number;label:string};
export type SharedShopeeEvidence=Record<string,{shopId:string;reference?:B1Reference;extra?:AdditionalCosts;escrowCents:number|null}>;
export function multichannelMargin(row:ChannelRow,basis:ChannelMarginBasis|null,ref:B1Reference|undefined,extra:AdditionalCosts|undefined){
 const lines:ChannelCostLine[]=BLOCKS.map(block=>{
  if(block==='B1')return {block,cents:valid(ref?.cents)?ref!.cents:null,complete:ref?.complete===true&&valid(ref?.cents),label:'Aquisição/produção · referência atual',nature:valid(ref?.cents)?'reference':'pending'};
  if(block==='B2'||block==='B3'){
   const v=block==='B2'?ref?.b2b3?.b2:ref?.b2b3?.b3,cents=rounded(v?.known);
   return {block,cents,complete:v?.complete===true&&cents!==null,label:labels[block]+(v?.source==='observation'?' · material observado, custo referência':v?.source==='matrix'?' · matriz oficial':' · apresentação/observação pendente'),nature:cents===null?'pending':'reference'};
  }
  if(block==='B5'){
   // MP net and a compatible MP credit already account for provider deductions.
   // Direct principal/receipt is not proof of fee-free payment. B5 stays pending.
   const embedded=['mercado_livre','shopee'].includes(row.channel)&&basis!==null;
   return {block,cents:null,complete:false,label:embedded?'Deduções do canal já refletidas no líquido; composição pode estar incompleta':'Tarifas comerciais não apuradas; não presumir zero',nature:embedded?'embedded':'pending'};
  }
  const e=extra?.[block];
  return {block,cents:valid(e?.cents)?e!.cents:null,complete:false,label:e?.label??labels[block]+' · fonte pendente',nature:valid(e?.cents)?e!.nature:'pending'};
 });
 // B9 capital is opportunity cost, remains separate as in Shopee E1.
 const known=lines.filter(l=>l.block!=='B9'&&l.cents!==null);
 const total=known.reduce((n,l)=>n+l.cents!,0);
 const subtotal=known.length&&valid(total)?total:null;
 const balance=basis&&subtotal!==null&&valid(basis.base)&&Number.isSafeInteger(basis.base-subtotal)?basis.base-subtotal:null;
 return {lines,subtotal,balance,percentage:basis&&basis.base>0&&balance!==null?balance/basis.base*100:null,capital:lines.find(l=>l.block==='B9')?.cents??null,allRequiredComplete:false};
}

// FIN-RC01-E5: an action queue over existing economic readings, not a price
// engine. The lower bound uses known B1–B8 only; B9 remains separate.

export type CommercialDecisionInput={
 row:ChannelRow;
 basis:ChannelMarginBasis|null;
 margin:ReturnType<typeof multichannelMargin>;
 ref:B1Reference|undefined;
};
export type CommercialDecisionState='negative'|'below_target'|'zero'|'pending'|'partial';
const decisionRank:Record<CommercialDecisionState,number>={negative:0,zero:1,below_target:2,pending:3,partial:4};
const minimumNet=(cost:number,target:number)=>{
 // Integer ceil(cost/(1-target)); avoid multiplying a large cent value.
 const denominator=100-target,q=Math.floor(cost/denominator),r=cost%denominator;
 const net=q*100+Math.ceil(r*100/denominator);
 return Number.isSafeInteger(net)?net:null;
};
export function commercialMarginDecisions(inputs:CommercialDecisionInput[]){
 const orderCount=new Map<string,number>();
 for(const x of inputs)orderCount.set(x.row.orderId,(orderCount.get(x.row.orderId)??0)+1);
 return inputs.filter(x=>orderCount.get(x.row.orderId)===1).map(x=>{
  const {row,basis,margin,ref}=x;
  const base=basis&&valid(basis.base)?basis.base:null;
  const cost=valid(margin.subtotal)?margin.subtotal:null;
  const balance=base!==null&&cost!==null&&Number.isSafeInteger(base-cost)?base-cost:null;
  const targetGap=row.channel==='shopee'?marginTargetDistanceCents(base,balance):null;
  const minimumTargetNet=row.channel==='shopee'&&cost!==null?minimumNet(cost,MANAGEMENT_TARGET_PCT):null;
  const state:CommercialDecisionState=balance!==null&&balance<0?'negative':base===0?'zero':targetGap!==null&&targetGap>0?'below_target':base===null||cost===null||balance===null?'pending':'partial';
  const presentation=ref?.b2b3?.offers===1&&ref.b2b3.matched===1?ref.b2b3.singlePresentation??null:null;
  return {...x,base,cost,balance,targetGap,minimumTargetNet,state,presentation,
   productName:presentation?ref?.presentationProductName??null:null,
   knownBlocks:margin.lines.filter(l=>l.cents!==null||l.nature==='embedded').length,
   excess:balance!==null?Math.max(0,-balance):null};
 }).sort((a,b)=>decisionRank[a.state]-decisionRank[b.state]||(b.excess??0)-(a.excess??0)||(b.targetGap??0)-(a.targetGap??0)||a.row.orderNumber.localeCompare(b.row.orderNumber));
}
export type CommercialDecision=ReturnType<typeof commercialMarginDecisions>[number];
export function groupCommercialDecisions(rows:CommercialDecision[],mode:'product'|'presentation'|'shop'){
 const groups=new Map<string,{name:string;rows:CommercialDecision[]}>();
 for(const x of rows){
  if(mode!=='shop'&&!x.presentation)continue;
  const key=JSON.stringify([x.row.channel,x.row.shopId,x.basis?.label??null,mode==='product'?x.presentation!.productId:mode==='presentation'?x.presentation!.id:null]);
  const name=mode==='shop'?x.row.shopName:mode==='product'?x.productName??'Produto identificado sem nome':x.presentation!.name;
  const g=groups.get(key)??{name,rows:[]};g.rows.push(x);groups.set(key,g);
 }
 const sum=(values:number[])=>{const n=values.reduce((a,b)=>a+b,0);return Number.isSafeInteger(n)?n:null;};
 return [...groups].map(([key,g])=>{
  const first=g.rows[0],known=g.rows.filter(r=>r.balance!==null);
  return {key,name:g.name,shop:first.row.shopName,channel:first.row.channel,basis:first.basis?.label??'Base não evidenciada',
   orders:g.rows.length,known:known.length,negative:g.rows.filter(r=>r.state==='negative').length,
   alerts:g.rows.filter(r=>r.state==='negative'||r.state==='below_target'||r.state==='zero').length,
   pending:g.rows.filter(r=>r.state==='pending').length,
   excess:sum(known.map(r=>r.excess??0)),targetGap:g.rows.some(r=>r.targetGap!==null)?sum(g.rows.map(r=>r.targetGap??0)):null,
   base:known.length?sum(known.map(r=>r.base!)):null,cost:known.length?sum(known.map(r=>r.cost!)):null,
   balance:known.length?sum(known.map(r=>r.balance!)):null};
 }).sort((a,b)=>(b.excess??-1)-(a.excess??-1)||(b.targetGap??-1)-(a.targetGap??-1)||b.alerts-a.alerts||b.pending-a.pending||a.name.localeCompare(b.name));
}
