export function crmContactReadBatches(ids:string[],size=50):string[][]{
 const unique=[...new Set(ids)];const batches:string[][]=[];
 for(let i=0;i<unique.length;i+=size)batches.push(unique.slice(i,i+size));return batches;
}
export function crmConversationSearchLabel(row:{conversation_id:string;last_inbound_at:string|null;last_outbound_at:string|null;last_summary:string|null;channel:string|null;platform_name:string|null}):string{
 if(!row.conversation_id)return 'Cadastro sem conversa localizada';
 const channel=row.platform_name||row.channel||'Canal não informado';
 return channel+' · '+(row.last_inbound_at||row.last_outbound_at||row.last_summary?'Histórico disponível':'Conversa sem interações confirmadas');
}
