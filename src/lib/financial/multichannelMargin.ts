// FIN-RC01/E3-R: combine the existing economic readers without reapplying
// platform fees, spreading cost across instalments or claiming final profit.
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
