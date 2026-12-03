/** S1.2: local review, no persistence/network. */
export type CrmSuggestionDecision = 'pending'|'prepared'|'rejected';
export type CrmSuggestionReview = {reply:CrmSuggestionDecision;result:CrmSuggestionDecision};
export const emptyCrmSuggestionReview = ():CrmSuggestionReview => ({reply:'pending',result:'pending'});
export function decideCrmSuggestion(r:CrmSuggestionReview,k:keyof CrmSuggestionReview,d:Exclude<CrmSuggestionDecision,'pending'>):CrmSuggestionReview {return r[k]==='pending'?{...r,[k]:d}:r}
export interface CrmSuggestionEpoch {stamp:string}
export function advanceCrmSuggestionEpoch(previous:CrmSuggestionEpoch|null,stamp:string):CrmSuggestionEpoch {return previous?.stamp===stamp?previous:{stamp}}
export function getCrmDraftPreparationDecision(input:{text:string;attachment:boolean;sending:boolean},suggested:string):'blocked'|'confirm_replace'|'prepare' {return input.attachment||input.sending||!suggested.trim()?'blocked':input.text.trim()&&input.text!==suggested?'confirm_replace':'prepare'}

/** A request queued before a new analysis or dismissal cannot be consumed afterwards. */
export function createCrmSuggestionHandoff(input:{contextCurrent:()=>boolean;analysisCurrent:()=>boolean;accepted:()=>void}) {
  let accepted=false;
  return {
    isCurrent:()=>input.contextCurrent()&&(accepted||input.analysisCurrent()),
    onAccepted:()=>{if(accepted||!input.contextCurrent()||!input.analysisCurrent())return;accepted=true;input.accepted()}
  };
}
