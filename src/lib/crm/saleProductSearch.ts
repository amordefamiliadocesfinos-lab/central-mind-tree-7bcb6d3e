export function normalizeSaleSearch(value:string){return value.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();}
type Product={id:string;name:string;sku?:string|null;category?:string|null};
type Variant={product_id:string;variant_name:string;sku:string};
export function matchesSaleProduct(product:Product,variants:Variant[],query:string){
 const tokens=normalizeSaleSearch(query).split(/\s+/).filter(Boolean);
 const master=normalizeSaleSearch(product.name+' '+(product.sku??''));
 const identities=[master,...variants.filter(v=>v.product_id===product.id).map(v=>master+' '+normalizeSaleSearch(v.variant_name+' '+v.sku))];
 return identities.some(identity=>tokens.every(token=>identity.includes(token)));
}
