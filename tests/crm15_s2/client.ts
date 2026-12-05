// Synthetic in-memory data only. No external client or credentials.
export const writes:any[]=[];
const at='2026-12-03T12:00:00Z';
export const evidence={conversationId:'conv-a',resultCode:'CRM-RES-008',resultAt:at,lastInboundAt:'2026-12-03T10:00:00Z',lastMessageAt:'2026-12-03T11:00:00Z',stage:'negociacao',status:'open',needsReply:false,returnAt:null,blocked:false};
export const tasks:any[]=[];
let contact:any,conv:any,history:any;
export function reset(existing:boolean){
 writes.splice(0);tasks.splice(0);
 contact={id:'a',next_action_text:'Retomar contato',next_action_date:null,next_contact_date:null,commercial_opt_out:false,funnel_status:'negociacao'};
 conv={id:'conv-a',contact_id:'a',status:'open',needs_reply:false,return_at:null,last_inbound_at:evidence.lastInboundAt,last_message_at:evidence.lastMessageAt};
 history={contact_id:'a',interaction_date:at,event_code:'result_registered',event_metadata:{result_code:'CRM-RES-008'}};
 if(existing)tasks.push({id:'official',contact_id:'a',source:'crm_next_action',title:'Retomar contato',status:'andamento',scheduled_date:'2099-12-05',scheduled_time:'14:30:00',due_date:'2099-12-05',assigned_to:'user-a',deleted_at:null,created_at:at});
}
export function changeFact(){conv.needs_reply=true;}
class Query{
 filters:((r:any)=>boolean)[]=[];kind='select';payload:any;single=false;limited=false;
 constructor(public table:string){}
 select(){return this} eq(k:string,v:any){this.filters.push(r=>r[k]===v);return this} is(k:string,v:any){this.filters.push(r=>(r[k]??null)===v);return this} in(k:string,v:any[]){this.filters.push(r=>v.includes(r[k]));return this} neq(k:string,v:any){this.filters.push(r=>r[k]!==v);return this} not(){return this} order(){return this} limit(){this.limited=true;return this} update(v:any){this.kind='update';this.payload=v;return this} insert(v:any){this.kind='insert';this.payload=v;return this} maybeSingle(){this.single=true;return this.execute()} then(ok:any,fail:any){return this.execute().then(ok,fail)}
 async execute(){const list=this.table==='tasks'?tasks:this.table==='contacts'?[contact]:this.table==='service_conversations'?[conv]:this.table==='contact_history'?[history]:this.table==='app_users'?[{id:'user-a',name:'Operador A',is_active:true},{id:'user-b',name:'Operador B',is_active:true}]:null;
 if(!list)throw Error('Unexpected synthetic table '+this.table);
 let matches=list.filter(r=>this.filters.every(fn=>fn(r)));if(this.limited)matches=matches.slice(0,1);
 if(this.kind==='select')return {data:this.single?matches[0]??null:matches.map(r=>({...r})),error:null};
 writes.push({table:this.table,kind:this.kind,payload:this.payload});
 if(this.kind==='insert'){if(this.table==='tasks')tasks.push({id:'new-task',assigned_to:null,deleted_at:null,...this.payload});return {data:null,error:null}}
 for(const row of matches)Object.assign(row,this.payload);return {data:this.single?matches[0]??null:null,error:null}
 }
}
export const supabase={from(table:string){return new Query(table)}};
