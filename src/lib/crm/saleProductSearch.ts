export function normalizeSaleSearch(value:string){return value.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();}
type Product={id:string;name:string;sku?:string|null;category?:string|null};
type Variant={product_id:string;variant_name:string;sku:string};
export function matchesSaleProduct(product:Product,variants:Variant[],query:string){
 const tokens=normalizeSaleSearch(query).split(/\s+/).filter(Boolean);
 const master=normalizeSaleSearch(product.name+' '+(product.sku??''));
 const identities=[master,...variants.filter(v=>v.product_id===product.id).map(v=>master+' '+normalizeSaleSearch(v.variant_name+' '+v.sku))];
 return identities.some(identity=>tokens.every(token=>identity.includes(token)));
}

/** Suggestions only: never select a product or silently correct OCR. */
export function approximateSaleCandidates<T extends Product>(products:T[],variants:Variant[],query:string){
 const words=(v:string):string[]=>normalizeSaleSearch(v).match(/[a-z0-9]+/g)??[];
 const ignored=new Set(['de','do','da','com','para','un','pc','c','pr']);
 const tokens=words(query).filter(t=>!ignored.has(t));
 const meaningful=tokens.filter(t=>/^[a-z]{4,}$/.test(t));
 if(meaningful.length<2)return [];
 const numbers=tokens.filter(t=>/\d/.test(t));
 const editOne=(a:string,b:string)=>{
  if(a===b)return true;
  if(a.length<5||b.length<4||Math.abs(a.length-b.length)>1)return false;
  let i=0,j=0,d=0;
  while(i<a.length&&j<b.length){if(a[i]===b[j]){i++;j++;continue;}if(++d>1)return false;if(a.length>=b.length)i++;if(b.length>=a.length)j++;}
  return d+(a.length-i)+(b.length-j)<=1;
 };
 return products.flatMap(p=>{
  if(matchesSaleProduct(p,variants,query))return [];
  const identities=[p.name,...variants.filter(v=>v.product_id===p.id).map(v=>p.name+' '+v.variant_name)];
  const score=Math.max(...identities.map(identity=>{
   const w=words(identity);
   if(numbers.some(n=>!w.includes(n)))return 0;
   const exact=meaningful.filter(t=>w.includes(t)).length;
   if(exact<2)return 0;
   const matched=meaningful.filter(t=>w.some(v=>editOne(t,v))).length;
   return matched===meaningful.length?matched:0;
  }));
  return score>0?[{product:p,score}]:[];
 }).sort((a,b)=>b.score-a.score||a.product.name.localeCompare(b.product.name)).slice(0,5);
}
/** Direct pieces only; packages and nonintegral quantities require manual choice. */
export function reusableQuoteQuantity(row:{unit:string;quantity:string},physicalUnit:string|null|undefined,presentation:{commercial_unit_label:string;conversion_factor:number;composition_mode?:string}|null){
 const piece=(u:string)=>['un','und','unidade','unidades','pc','pç','peca','pecas'].includes(normalizeSaleSearch(u));
 if(!piece(row.unit)||!physicalUnit||!piece(physicalUnit))return null;
 if(presentation&&(presentation.composition_mode==='composite'||Number(presentation.conversion_factor)!==1||!piece(presentation.commercial_unit_label)))return null;
 if(!/^(?:\d{1,3}(?:\.\d{3})+|\d{1,9})(?:,\d{1,3})?$/.test(row.quantity))return null;
 const quantity=Number(row.quantity.replace(/\./g,'').replace(',','.'));
 return Number.isSafeInteger(quantity)&&quantity>0?quantity:null;
}

type SalePresentationSearchRow = { id:string; product_id:string; variant_id:string|null; name:string; commercial_unit_label:string; conversion_factor:number; is_active:boolean; composition_mode?:string };

/** Search registered presentations without creating a physical identity or
 * assuming that a package belongs to a particular variant. */
export function findSalePresentationCandidates<T extends SalePresentationSearchRow>(
 product:Product, variants:(Variant & {id:string})[], presentations:T[], query:string,
):T[]{
 const tokens=normalizeSaleSearch(query).split(/\s+/).filter(Boolean);
 if(!tokens.length)return [];
 const master=normalizeSaleSearch(product.name+' '+(product.sku??''));
 return presentations.filter(p=>{
  if(!p.is_active||p.product_id!==product.id||!Number.isFinite(Number(p.conversion_factor))||Number(p.conversion_factor)<=0)return false;
  const variant=p.variant_id?variants.find(v=>v.id===p.variant_id&&v.product_id===product.id):null;
  if(p.variant_id&&!variant)return false;
  const presentation=normalizeSaleSearch(p.name+' '+p.commercial_unit_label+' '+p.conversion_factor);
  const identity=[master,variant?normalizeSaleSearch(variant.variant_name+' '+variant.sku):'',presentation].join(' ');
  return tokens.every(token=>identity.includes(token))&&tokens.some(token=>presentation.includes(token));
 });
}


/** Exact catalog SKU only. Never equate marketplace seller codes, partial
 * numeric matches or OCR corrections with a physical SKU. */
export function resolveExactSaleCode<P extends Product,V extends Variant & {id:string}>(products:P[],variants:V[],query:string){
 const code=normalizeSaleSearch(query);
 if(!code||! /^[a-z0-9][a-z0-9._/-]{0,63}$/.test(code))return null;
 const matches:Array<{product:P;variant:V|null}>=[];
 for(const p of products){
  if(p.sku&&normalizeSaleSearch(p.sku)===code)matches.push({product:p,variant:null});
  for(const v of variants)if(v.product_id===p.id&&v.sku&&normalizeSaleSearch(v.sku)===code)matches.push({product:p,variant:v});
 }
 return matches.length===1?matches[0]:null;
}
