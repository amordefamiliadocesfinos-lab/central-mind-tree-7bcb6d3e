// Commercial grain recorded by the Shopee ingestion writer (0003).
// A kit may contain multiple physical rows, with its commercial price on one row.
export type ImportedShopeeItem={id:string;order_id:string;product_id:string;variant_id:string|null;quantity:number|string;unit_price:number|string|null;notes:string|null};
type CommercialRow={item:ImportedShopeeItem;mappingId:string;itemId:string;modelId:string;position:number;q:number;multiplier:number;price:number};
export type CommercialOffer={mappingId:string;itemId:string;modelId:string;q:number;price:number;physicalVolume:number};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const amount=(v:unknown)=>typeof v==='string'||typeof v==='number'?Number(v):NaN;
export function parseImportedCommercialItem(item:ImportedShopeeItem):CommercialRow|null{
 if(!item.notes||!item.notes.startsWith('Shopee Open Platform | ')||!item.id||!item.product_id)return null;
 const data=new Map<string,string>();
 for(const part of item.notes.split(' | ').slice(1)){const at=part.indexOf('=');if(at<=0)continue;const k=part.slice(0,at);if(data.has(k))return null;data.set(k,part.slice(at+1));}
 const mappingId=data.get('mapping_id')??'',itemId=data.get('item_id')??'',modelId=data.get('model_id')??'';
 const q=amount(data.get('commercial_quantity')),multiplier=amount(data.get('physical_multiplier')),price=amount(data.get('external_commercial_unit_price')),position=amount(data.get('composition_position')),physical=amount(item.quantity),physicalPrice=amount(item.unit_price);
 if(!uuid.test(mappingId)||!/^\d+$/.test(itemId)||!/^(\d+|null)$/.test(modelId)||!Number.isSafeInteger(q)||q<=0||!Number.isFinite(multiplier)||multiplier<=0||!Number.isSafeInteger(position)||position<0||!Number.isSafeInteger(physical)||physical<=0||
  Math.abs(q*multiplier-physical)>1e-8||!Number.isFinite(price)||price<0||Math.abs(price*100-Math.round(price*100))>1e-6||!Number.isFinite(physicalPrice)||physicalPrice<0||
  Math.abs(physicalPrice*physical-price*q)>0.011)return null;
 return {item,mappingId,itemId,modelId,position,q,multiplier,price};
}
export function commercialOffersForOrder(items:ImportedShopeeItem[]){
 const parsed=items.map(parseImportedCommercialItem);const invalid=parsed.filter(x=>!x).length;
 if(new Set(items.map(i=>i.id)).size!==items.length)return {offers:[] as CommercialOffer[],invalid:items.length,ambiguous:true,externalTotal:null as number|null};
 const groups=new Map<string,CommercialRow[]>();
 for(const row of parsed){if(!row)continue;const key=[row.mappingId,row.itemId,row.modelId].join(':');groups.set(key,[...(groups.get(key)??[]),row]);}
 const offers:CommercialOffer[]=[];let ambiguous=false;
 for(const g of groups.values()){
  const positive=g.filter(x=>x.price>0),first=g[0];
  if(positive.length!==1||g.some(x=>x.q!==first.q)||new Set(g.map(x=>x.position)).size!==g.length){ambiguous=true;continue;}
  offers.push({mappingId:first.mappingId,itemId:first.itemId,modelId:first.modelId,q:first.q,price:positive[0].price,physicalVolume:g.reduce((n,x)=>n+Number(x.item.quantity),0)});
 }
 const cents=offers.reduce((n,o)=>n+Math.round(o.price*100)*o.q,0);
 return {offers,invalid,ambiguous,externalTotal:!invalid&&!ambiguous&&offers.length&&Number.isSafeInteger(cents)?cents/100:null};
}
