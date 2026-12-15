import { audioAttachmentReference, sameAudioScope, type AudioAttachment, type CrmAudioEvidence } from './audioReview';
import type { CrmPrivateReviewScope } from './privateDocumentPilot';

export type CrmMediaEvidenceSlots = CrmAudioEvidence[];
type Message = AudioAttachment & {id:string;conversation_id:string};
type Attendance = {contactId:string;conversationId:string|null;knownConversationId?:string|null};
export const mediaModality=(e:CrmAudioEvidence)=>e.modality==='video'?'video':'audio';
export function visibleMediaEvidence(slots:CrmMediaEvidenceSlots,attendance:Attendance){
 return slots.filter(e=>e.contactId===attendance.contactId&&e.conversationId===attendance.conversationId&&(!attendance.knownConversationId||attendance.knownConversationId===e.conversationId));
}
/** One reviewed item per media modality. A late removal may only remove its
 * exact message; it cannot erase the other modality or a newer reviewed item. */
export function updateMediaEvidence(slots:CrmMediaEvidenceSlots,attendance:Attendance,scope:CrmPrivateReviewScope,evidence:CrmAudioEvidence|null):CrmMediaEvidenceSlots{
 if(scope.contactId!==attendance.contactId||scope.conversationId!==attendance.conversationId||(attendance.knownConversationId&&scope.conversationId!==attendance.knownConversationId))return slots;
 if(evidence&&!sameAudioScope(evidence,scope))return slots;
 const visible=visibleMediaEvidence(slots,attendance);
 if(!evidence)return visible.filter(e=>!sameAudioScope(e,scope));
 return [...visible.filter(e=>mediaModality(e)!==mediaModality(evidence)),evidence];
}
export function retainAvailableMediaEvidence(slots:CrmMediaEvidenceSlots,projectUrl:string,messages:Message[]){
 const next=slots.filter(e=>messages.some(m=>m.id===e.messageId&&m.conversation_id===e.conversationId&&!!audioAttachmentReference(projectUrl,m,mediaModality(e))));
 return next.length===slots.length?slots:next;
}
