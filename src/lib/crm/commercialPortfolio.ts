import { validateDirectPriceTable, type DirectPriceTable } from '../operations/commercialPricing';
export type PortfolioProduct={id:string;sku:string;name:string;category:string|null;is_active:boolean;deleted_at:string|null;is_manufactured:boolean;is_intermediate:boolean;cover_image_url:string|null;attributes:unknown;variation_mode:string};
export type PortfolioVariant={id:string;product_id:string;variant_name:string;is_active:boolean};
export type PortfolioItem={id:string;name:string;image:string;variants:string[]};
export function portfolioImageUrl(raw:string|null,projectUrl:string):string|null{
 try{if(!raw)return null;const u=new URL(raw),base=new URL(projectUrl);if(u.protocol!=='https:'||u.origin!==base.origin||u.username||u.password||u.search||u.hash||!u.pathname.startsWith('/storage/v1/object/public/media/')||! /\.(png|jpe?g|webp)$/i.test(u.pathname))return null;return u.href}catch{return null}
}
export function buildPortfolio(products:PortfolioProduct[],variants:PortfolioVariant[],projectUrl:string,today:string):PortfolioItem[]{
 return products.flatMap(p=>{
  if(!p.is_active||p.deleted_at||!p.is_manufactured||p.is_intermediate||p.category!=='Doces')return [];
  const image=portfolioImageUrl(p.cover_image_url,projectUrl);
  const table=(p.attributes as {crm_direct_whatsapp_price_table?:DirectPriceTable}|null)?.crm_direct_whatsapp_price_table;
  if(!image||!validateDirectPriceTable(table,1,today))return [];
  const names=[...new Set(variants.filter(v=>v.product_id===p.id&&v.is_active).map(v=>v.variant_name.trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'pt-BR'));
  if(p.variation_mode==='variacoes_fisicas'&&!names.length)return [];
  return [{id:p.id,name:p.name,image,variants:names}];
 }).sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));
}
