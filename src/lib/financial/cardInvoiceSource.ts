import {supabase} from '@/integrations/supabase/client';
import {BUSINESS_FINANCIAL_CONTEXT_ID} from './businessContext';
import {CARD_INVOICE_REFERENCE_PREFIX,proveExistingCardInvoiceLinks,type CardInvoiceLink} from './cardInvoiceReconciliation';

// Readback only. Never calls the composite personal-card writer because the
// bank movement already exists and must not be debited a second time.
export async function readExistingCardInvoiceLinks():Promise<CardInvoiceLink[]>{
 const {data:payments,error:paymentError}=await supabase.from('financial_entries')
  .select('id,document_number,type,account_id,value,value_paid,payment_date,is_conciliated')
  .eq('context_id',BUSINESS_FINANCIAL_CONTEXT_ID)
  .eq('lifecycle_status','active').eq('type','pagar')
  .like('document_number',CARD_INVOICE_REFERENCE_PREFIX+'%');
 if(paymentError)throw Error('Falha ao ler vínculos de faturas do cartão: '+paymentError.message);
 if(!payments?.length)return [];
 const ids=payments.map(p=>p.id);
 const cards=[...new Set(payments.map(p=>p.document_number?.split(':')[1]).filter(Boolean))] as string[];
 const [moves,observations,credits,accounts]=await Promise.all([
  supabase.from('financial_movements').select('entry_id,account_id,value,movement_date')
    .eq('context_id',BUSINESS_FINANCIAL_CONTEXT_ID).in('entry_id',ids),
  supabase.from('fin_credit_card_observations').select('account_id,due_date,observed_invoice_amount,invoice_state')
    .in('account_id',cards).eq('invoice_state','closed'),
  supabase.from('financial_entries').select('id,account_id,type,value,value_paid,payment_date')
    .eq('context_id',BUSINESS_FINANCIAL_CONTEXT_ID).eq('lifecycle_status','active')
    .eq('type','receber').in('account_id',cards),
  supabase.from('financial_accounts').select('id,type,context_id').eq('context_id',BUSINESS_FINANCIAL_CONTEXT_ID)
    .in('id',cards.concat(payments.map(p=>p.account_id).filter(Boolean) as string[])),
 ]);
 if(moves.error||observations.error||credits.error||accounts.error)
   throw Error('Não foi possível comprovar a origem da fatura/cartão. Nenhum saldo foi projetado.');
 const cardAccounts=accounts.data||[];
 for(const p of payments){
  const cardId=p.document_number?.split(':')[1];
  if(!cardAccounts.some(c=>c.id===cardId&&c.type==='cartao')||
     !cardAccounts.some(c=>c.id===p.account_id&&c.type==='banco')){
    throw Error('Vínculo de fatura aponta para conta financeira incompatível.');
  }
 }
 return proveExistingCardInvoiceLinks(payments,moves.data||[],observations.data||[],credits.data||[]);
}
