export type ExpectationFrontState = {status:string;result_assessment?:string;achieved_result?:string;result_evidence?:string;evidence_state?:string;next_action?:string};
export function expectationJourney(orderStatus:string, decision:string|null, verified:boolean, front:ExpectationFrontState|null){
 const delivered=orderStatus==="entregue";
 const approved=delivered&&decision==="aprovar";
 const created=approved&&verified&&!!front;
 const completed=created&&front?.status==="concluido"&&front.evidence_state==="comprovada"&&!!front.achieved_result?.trim()&&!!front.result_evidence?.trim();
 const assessed=created&&["atendido","parcialmente_atendido","nao_atendido"].includes(front?.result_assessment||"")&&!!front?.achieved_result?.trim()&&!!front?.result_evidence?.trim();
 return [
  {label:"Expectativa registrada",done:true},
  {label:"Diagnóstico encaminhado",done:!!orderStatus},
  {label:"Parecer entregue",done:delivered},
  {label:"Frente aprovada",done:approved},
  {label:"Frente criada",done:created},
  {label:"Entrega com evidência",done:!!completed},
  {label:"Resultado avaliado",done:!!assessed}
 ];
}
