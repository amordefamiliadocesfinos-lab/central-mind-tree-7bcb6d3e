import { deriveCrmCommercialDirection, canUseCrmSalesContext } from './commercialDirection';
import { summarizeCrmAssistantReply } from './assistantReplyProvenance';
import { suggestCrmResultFromContext } from './aiResultSuggestion';
import type { CrmAiContext } from './aiContext';
function assert(v: unknown, m: string) { if (!v) throw new Error(m); }
const msg = (direction: 'inbound'|'outbound', content: string) => ({direction,content,sender: null,createdAt:'2026-12-09T10:00:00Z'});
const ctx = (messages: CrmAiContext['messages'], relationshipType='fornecedor'): CrmAiContext => ({
  contact:{id:'c1',name:'Teste',relationshipType,stage:null,origin:null,optOut:false,temperature:null}, messages,
  conversation:null, history:[], tasks:[], lastResult:null,lastResultAt:null,nextAction:null, purchases:{paidOrdersCount:0,lifetimeValue:null,lastOrders:[]}, tags:[], campaign:null,liveContext:null,catalogs:{results:[],nextActions:[]}, limits:{messages:8,historyEvents:4,tasks:3,orders:2},generatedAt:'2026-12-09T10:00:00Z'
});
async function run(){
 const buy=ctx([msg('outbound','Precisamos de 100 kg de glucose'),msg('inbound','Combinado, obrigado')]);
 assert(deriveCrmCommercialDirection(buy)==='purchase' && !canUseCrmSalesContext(buy),'Compra da empresa');
 const mixed=ctx([...buy.messages,msg('inbound','Quero comprar 200 trufas')]);
 assert(deriveCrmCommercialDirection(mixed)==='sale' && canUseCrmSalesContext(mixed),'Fornecedor também compra');
 const admin=ctx([msg('inbound','Segue nota fiscal')]);
 assert(deriveCrmCommercialDirection(admin)==='other','Nota fiscal não presume venda');
 assert(!canUseCrmSalesContext(ctx([msg('inbound','Obrigado')])),'Fornecedor sem direção não presume venda');
 assert(canUseCrmSalesContext(ctx([msg('inbound','Obrigado')],'cliente')),'Compatibilidade cliente');
 assert(summarizeCrmAssistantReply(buy,{intent:'answer'}).objective==='Responder à solicitação do interlocutor','Rótulo neutro');
 const result=await suggestCrmResultFromContext(buy,async()=>({suggested_result_code:'CRM-RES-021',confidence:0.85,reason:'Fornecedor confirmou'}));
 assert(result.code===null,'Compra não deve gerar handoff de venda');
 const sale=await suggestCrmResultFromContext(mixed,async()=>({suggested_result_code:'CRM-RES-021',confidence:0.85,reason:'Confirmação de venda'}));
 assert(sale.code==='CRM-RES-021','Venda mista mantém Resultado');
}
run().catch(e=>{throw e});
