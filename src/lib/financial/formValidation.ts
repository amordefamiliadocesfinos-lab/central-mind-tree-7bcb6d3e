export function validateEntryFields(description:string,value:string,dueDate:string,protectedValue?:number){
 if(!description.trim())return {error:'Informe a descrição do lançamento.'};
 if(!/^\d+(?:[.,]\d{1,2})?$/.test(value.trim()) && protectedValue===undefined)return {error:'Informe um valor positivo com até duas casas decimais.'};
 const amount=protectedValue??Number(value.trim().replace(',','.'));
 if(!Number.isFinite(amount)||amount<=0)return {error:'Informe um valor maior que zero.'};
 if(!/^\d{4}-\d{2}-\d{2}$/.test(dueDate))return {error:'Informe a data de vencimento.'};
 return {amount};
}
export function financialOperationError(error:unknown){
 const message=error&&typeof error==='object'&&'message' in error?String(error.message):'Não foi possível confirmar a operação.';
 return message+' Confira o lançamento antes de repetir a operação, pois parte da gravação pode ter sido concluída.';
}

/** The backend also checks administrator identity and actual movements. */
export function canEditPurchaseDueDate(entry?: {purchase_order_id?: string|null;type?:string;value_paid?:number;value_supplier_credit?:number;value_historical_settlement?:number;payment_date?:string|null;is_conciliated?:boolean;lifecycle_status?:string}|null) {
 return !entry?.purchase_order_id || (entry.type==='pagar' && (entry.lifecycle_status===undefined||entry.lifecycle_status==='active') && Number(entry.value_paid)===0 && Number(entry.value_supplier_credit??0)===0 && Number(entry.value_historical_settlement??0)===0 && !entry.payment_date && entry.is_conciliated===false);
}
