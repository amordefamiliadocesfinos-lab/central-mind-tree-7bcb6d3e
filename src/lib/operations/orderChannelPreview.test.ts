import { contextualShopeeEscrowOrderId } from './orderChannelPreview';
import { orderChannelEvidence } from '../financial/orderChannelEvidence';
function eq(a:unknown,b:unknown,message:string){if(!Object.is(a,b))throw Error(message+': '+String(a)+' != '+String(b));}
const shopee={id:'order-1',channel:'shopee',channel_account_id:'account-1',total_value:100};
eq(contextualShopeeEscrowOrderId(shopee,shopee),'order-1','order already identified; use shared panel without selecting again');
for(const canonical of [null,undefined,{...shopee,id:'another'},{...shopee,channel_account_id:'another'},{...shopee,channel_account_id:null},{...shopee,channel:'mercado_livre'}]){
 eq(contextualShopeeEscrowOrderId(shopee,canonical),null,'unverified or stale context must not select another order');
}
for(const channel of ['direto','whatsapp','mercado_livre','ecommerce','marketplace','redes_sociais']){
 const order={...shopee,channel};
 eq(contextualShopeeEscrowOrderId(order,order),null,'non-Shopee channel cannot inherit Shopee consultation');
}
const noAccount={...shopee,channel_account_id:null};
eq(contextualShopeeEscrowOrderId(noAccount,noAccount),null,'unmapped account remains pending');
eq(orderChannelEvidence(shopee,[],null).b5Subtotal,null,'availability of a consultation does not imply a fee subtotal');
eq(orderChannelEvidence({...shopee,channel:'direto'},[],null).b5Subtotal,null,'absence of channel evidence not zero');
console.log('orderChannelPreview: contextual identity and channel separation OK');
