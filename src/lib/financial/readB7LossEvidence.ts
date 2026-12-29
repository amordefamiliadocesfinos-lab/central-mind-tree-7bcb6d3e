import {supabase} from '@/integrations/supabase/client';
import {reviewCommercialLosses,type LossOrder,type LossReceipt,type LossFreight} from './lossEvidence';
const db=supabase as any;
export async function readB7CommercialLosses(signal?:AbortSignal){
 const r=await db.rpc('ope_b7_loss_sources').abortSignal(signal);
 if(r.error||!r.data||!['orders','receipts','linkedOrderIds','receiptMovementIds','freight'].every(k=>Array.isArray(r.data[k])))throw Error('Fonte de encerramentos por avaria indisponível.');
 const d=r.data as {orders:LossOrder[];receipts:LossReceipt[];linkedOrderIds:string[];receiptMovementIds:string[];freight:LossFreight[]};
 return reviewCommercialLosses(d.orders,d.receipts,new Set(d.linkedOrderIds),new Set(d.receiptMovementIds),d.freight);
}
