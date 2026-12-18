// OPE-ML02: approved physical identity for an existing Mercado Livre PDF SKU.
// Reuses marketplace_product_mappings; does not touch Shopee Seller SKU state.
type Presentation={id:string;product_id:string;variant_id:string|null;is_active:boolean;composition_mode?:'single'|'composite';conversion_factor:number};
export type MlMappingInput={sku:string;title:string;pdfQuantity:number;sellerId:string;accountId:string;accountName:string;accountSellerId:string|null;selectedProductId:string;selectedVariantId:string|null;selectedQuantity:number;presentation:Presentation|undefined};
export function buildMercadoLivrePdfMapping(input:MlMappingInput){
 const sku=input.sku.trim().toUpperCase();
 if(!/^ML-00[1-5]-\d{3}$/.test(sku))throw Error('Formato de SKU não reconhecido pelo leitor atual.');
 if(!input.accountId||!input.accountName||!input.accountSellerId||input.accountSellerId!==input.sellerId)
   throw Error('Vendedor do PDF não corresponde à loja cadastrada.');
 if(!input.selectedProductId||!input.presentation||!input.presentation.is_active
   ||input.presentation.product_id!==input.selectedProductId
   ||input.presentation.composition_mode==='composite'
   ||(input.presentation.variant_id??null)!==(input.selectedVariantId??null))
   throw Error('Selecione apresentação física ativa do produto e variante corretos.');
 const multiplier=Number(input.presentation.conversion_factor);
 if(!Number.isFinite(multiplier)||multiplier<=0||multiplier>1e9)throw Error('Fator físico inválido.');
 if(!Number.isSafeInteger(input.pdfQuantity)||input.pdfQuantity<1||input.selectedQuantity!==input.pdfQuantity)
   throw Error('Quantidade escolhida difere do PDF.');
 return {marketplace:'mercado_livre' as const,marketplace_account:input.accountName,
   channel_account_id:input.accountId,external_item_key:sku,external_product_title:input.title.trim().slice(0,500),
   external_variation:null,product_id:input.selectedProductId,variant_id:input.selectedVariantId,physical_multiplier:multiplier};
}
