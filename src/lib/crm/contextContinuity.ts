import { commercialReferenceKinds } from './recentCommercialReference';

/** L01.2 — leitura complementar, não consolida conversas nem muda o destinatário. */
export interface CrmContinuityConversation {
  id: string;
  contact_id?: string | null;
  channel?: string | null;
  platform_id?: string | null;
  contact_handle?: string | null;
}
export interface CrmContinuityMessage {
  conversationId: string;
  direction: 'inbound' | 'outbound';
  content: string;
  createdAt: string;
}
const phone = (value: unknown) => {
  const text = String(value ?? '').trim();
  if (!/^\+?[\d ()-]+$/.test(text)) return '';
  const digits = text.replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 15 ? digits : '';
};
export function isVerifiedCrmContinuityConversation(active: CrmContinuityConversation, candidate: CrmContinuityConversation): boolean {
  if (!active.contact_id || active.contact_id !== candidate.contact_id || !active.channel || active.channel !== candidate.channel) return false;
  if (active.id === candidate.id) return true;
  if (active.platform_id && candidate.platform_id && active.platform_id !== candidate.platform_id) return false;
  if (active.channel !== 'whatsapp') return Boolean(active.platform_id && active.platform_id === candidate.platform_id && active.contact_handle && active.contact_handle === candidate.contact_handle);
  const a = phone(active.contact_handle), b = phone(candidate.contact_handle);
  // Legado sem platform_id: somente mesmo cadastro, canal e número exato.
  // Nunca equiparar duas plataformas identificadas e distintas.
  return Boolean(a && a === b);
}
export function selectCrmContinuityMessages(rows: CrmContinuityMessage[], activeId: string, current: {content:string;createdAt:string;direction:string}[], anchor: string): CrmContinuityMessage[] {
  const anchorMs = Date.parse(anchor);
  if (!Number.isFinite(anchorMs)) return [];
  const cutoff = anchorMs - 30 * 86400000;
  const currentKeys = new Set(current.map(m => m.direction+'|'+m.createdAt+'|'+m.content));
  const seen = new Set<string>();
  const eligible = rows.filter(m => {
    const at = Date.parse(m.createdAt), key=m.conversationId+'|'+m.direction+'|'+m.createdAt+'|'+m.content;
    if (!Number.isFinite(at) || at < cutoff || at > anchorMs || !m.content.trim() || seen.has(key)) return false;
    if (m.conversationId === activeId && currentKeys.has(m.direction+'|'+m.createdAt+'|'+m.content)) return false;
    seen.add(key); return true;
  }).sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt));
  // Preserve a small recent window and diversify older factual references.
  // Ranking is advisory, never a determination of intent or a verified fact.
  const selected = new Set(eligible.slice(0,4));
  const categories = (m:CrmContinuityMessage): string[] => {
    const text=m.content.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
    return [
      ...commercialReferenceKinds(text),
      ...(/\b\d{5}-?\d{3}\b|\bcep\b/.test(text)?['endereço']:[]),
      ...(/\b(?:chegou|acab(?:ou|aram) de chegar|recebi|recebemos|entregue|nao chegou|nao recebi)\b/.test(text)?['relato de entrega']:[]),
      ...(/\b(?:nota fiscal|nf-e|nfe|orcamento|fornecedor)\b/.test(text)?['documento/fornecimento']:[]),
      ...(/\b(?:trufas?|alfajor(?:es)?|chocoim|caseirinho|torrao|pe de moca)\b/.test(text)?['produto']:[]),
    ];
  };
  for(const category of ['relato de entrega','valor/condição','quantidade','endereço','documento/fornecimento','produto','data/prazo']){
    if(selected.size>=12)break;
    if([...selected].some(m=>categories(m).includes(category)))continue;
    const match=eligible.find(m=>categories(m).includes(category));
    if(match)selected.add(match);
  }
  for(const m of eligible){
    if(selected.size>=12)break;
    selected.add(m);
  }
  return [...selected].sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt));
}


/** Internal operator guidance only. Historical excerpts are not current facts,
 * commitments, or evidence that the model used them. No cross-thread merging. */
export function describeCrmWaitingReferences(
  activeId: string | null | undefined,
  current: {content:string;createdAt:string;direction:string}[],
  history: CrmContinuityMessage[],
): string {
  if (!activeId || !current.length) return '';
  const anchor = Date.parse(current[current.length - 1].createdAt);
  if (!Number.isFinite(anchor)) return '';
  const rows = [...history, ...current.filter(m=>m.direction==='inbound'||m.direction==='outbound')
    .map(m=>({...m,conversationId:activeId,direction:m.direction as CrmContinuityMessage['direction']}))]
    .filter(m=>Number.isFinite(Date.parse(m.createdAt)) && Date.parse(m.createdAt)<=anchor && Date.parse(m.createdAt)>=anchor-30*86400000)
    .sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt));
  const selected = new Map<string, CrmContinuityMessage>();
  const pick = (predicate:(m:CrmContinuityMessage,t:string)=>boolean) => {
    const m=rows.find(r=>predicate(r,r.content.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()));
    if(m) selected.set(m.conversationId+'|'+m.direction+'|'+m.createdAt+'|'+m.content,m);
  };
  pick((m,t)=>m.direction==='inbound' && /\b(?:chegou|acab(?:ou|aram) de chegar|recebi|recebemos|nao chegou|nao recebi)\b/.test(t));
  pick((m,t)=>m.direction==='outbound' && /\br\$\s*\d/.test(t) && /\b(?:trufas?|alfajor(?:es)?|chocoim|caseirinho|torrao|pe de moca|unidades?|bandejas?)\b/.test(t));
  pick((m,t)=>m.direction==='inbound' && commercialReferenceKinds(t).includes('quantidade'));
  pick((_m,t)=>/\b\d{5}-?\d{3}\b|\bcep\b/.test(t));
  if(!selected.size)return '';
  const excerpts=[...selected.values()].map(m=>{
    const origin=m.conversationId===activeId?'conversa atual':'outra conversa verificada';
    const role=m.direction==='inbound'?'relato do interlocutor':'mensagem do operador';
    return origin+', '+role+', '+m.createdAt.slice(0,10)+': “'+m.content.replace(/\s+/g,' ').trim().slice(0,240)+'”';
  });
  return ' Referências para conferência interna (histórico, não confirmação atual; verificar se pertencem à mesma negociação): '+excerpts.join('; ')+'.';
}
