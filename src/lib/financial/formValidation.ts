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
