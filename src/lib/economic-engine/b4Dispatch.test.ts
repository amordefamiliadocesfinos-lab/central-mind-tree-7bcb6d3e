import { attributedDispatchPaid, dispatchEligibility, resolveDispatchApplicability, dispatchPeriodPaid, financialMonth,
  type DispatchAllocation, type DispatchAttribution, type DispatchEntry, type DispatchMovement,
} from './b4Dispatch';

function eq(actual:unknown, expected:unknown, why:string) {
  if (JSON.stringify(actual)!==JSON.stringify(expected)) throw Error(why+': '+JSON.stringify(actual));
}
const entry:DispatchEntry={id:'f',order_id:'a',value:'60.00',value_paid:'60'};
const cash:DispatchMovement={id:'m',entry_id:'f',value:'60',movement_date:'2026-12-20'};
const run=(entries:DispatchEntry[],movements:DispatchMovement[]=[cash],links:DispatchAllocation[]=[],a:DispatchAttribution[]=[]) =>
  attributedDispatchPaid('a',entries,movements,links,a);
eq(dispatchEligibility('retirada_fabrica'),'pickup','retirada prevista não sinaliza custo');
eq(dispatchEligibility('academia_ponto_logistico'),'candidate','levar ao ponto sinaliza');
eq(dispatchEligibility('transportadora'),'verify','transportadora não presume deslocamento próprio');
eq(dispatchEligibility('marketplace_logistica'),'verify','canal não é prova da viagem');
eq(dispatchEligibility('novo_destino'),'unknown','novo fluxo não trava nem presume custo');
eq(run([entry]).amount,60,'despesa paga e exclusiva');
eq(run([{...entry,order_id:null}]).amount,null,'mesma data sem vínculo não custa no pedido');
eq(run([{...entry,value_paid:'30'}],[{...cash,value:'30'}]).pending,true,'pagamento parcial não vira custo comprovado integral');
eq(run([entry],[{...cash,value:'59.99'}]).amount,null,'movimento divergente não apropria');
eq(run([entry],[cash,cash]).amount,null,'movimento duplicado não apropria');
eq(run([entry,entry]).amount,null,'despesa duplicada não apropria');
eq(run([entry],[]).amount,null,'baixa sem movimento não se presume provada');
const links=Array.from({length:30},(_,i)=>({id:'l'+i,financial_entry_id:'f',order_id:i===0?'a':'p'+i,allocated_value:'2.00'}));
eq(run([{...entry,order_id:null}],[cash],links).amount,2,'30 pedidos com rateio documentado');
eq(run([{...entry,order_id:null}],[cash],links.map((l,i)=>i===0?{...l,allocated_value:3}:l)).pending,true,'rejeita rateio acima do gasto');
eq(run([{...entry,order_id:null}],[cash],links.map((l,i)=>i===1?{...l,order_id:'a'}:l)).amount,null,'rejeita pedido repetido');
eq(run([entry],[cash],links).amount,null,'não mistura vínculo exclusivo e rota conflitante');
const attributions=[{id:'other-block',financial_entry_id:'f'}];
eq(run([entry],[cash],[],attributions).amount,null,'exclui obrigação já atribuída a outro bloco');
eq(run([{...entry,order_id:null}],[cash],links,attributions).amount,null,'rejeita dupla apropriação da mesma origem');
eq(run([{...entry,order_id:null}],[cash],[],attributions).amount,null,'B4 não consome apropriação de outro bloco sem vínculo direto');
const period=financialMonth('2026-12-24T12:00:00Z')!;
eq(period,{start:'2026-12-01',end:'2027-01-01'},'virada de mês com data civil');
eq(dispatchPeriodPaid([cash],period),60,'real do mês sem rateio no pedido');
eq(dispatchPeriodPaid([],period),null,'sem gasto apurado não é zero');
eq(dispatchPeriodPaid([{...cash,movement_date:'2027-01-01'}],period),null,'outro período não integra');
const active={accountActive:true,accountMode:'company_dropoff',operationalStatus:'preparing'};
eq(resolveDispatchApplicability(active),{eligibility:'candidate',source:'account_default',mode:'company_dropoff'},'conta ativa e pedido aberto disparam previsão');
eq(resolveDispatchApplicability({...active,destination:'retirada_fabrica'}).eligibility,'pickup','retirada explícita nunca herda a viagem');
eq(resolveDispatchApplicability({...active,destination:'transportadora'}).eligibility,'candidate','regra de transportadora confirmada pelo proprietário');
eq(resolveDispatchApplicability({...active,destination:'uber_entrega'}).eligibility,'no_company_trip','Uber solicitado pelo cliente não gera viagem própria');
eq(resolveDispatchApplicability({...active,accountMode:null,platformMode:'company_dropoff',platformActive:true,destination:'marketplace_logistica'}).source,'platform_default','nova conta herda plataforma');
eq(resolveDispatchApplicability({...active,accountMode:'carrier_pickup',platformMode:'company_dropoff',platformActive:true}).source,'account_default','exceção da conta prevalece');
eq(resolveDispatchApplicability({...active,operationalStatus:'finalized',allowFinalizedEstimate:true}).source,'account_default','histórico somente para estimativa identificada');
eq(resolveDispatchApplicability({...active,destination:'academia_ponto_logistico'}).source,'order_destination','ponto explícito prevalece');
eq(resolveDispatchApplicability({...active,orderMode:'carrier_pickup'}),{eligibility:'no_company_trip',source:'order_mode',mode:'carrier_pickup'},'exceção no pedido não implica retirada pelo cliente');
eq(resolveDispatchApplicability({...active,orderMode:'unknown'}).eligibility,'unknown','exceção incerta bloqueia apenas inferência');
eq(resolveDispatchApplicability({...active,accountMode:'carrier_pickup'}).eligibility,'no_company_trip','mudança de padrão sem deslocamento previsto');
eq(resolveDispatchApplicability({...active,accountActive:false}).eligibility,'unknown','conta inativa não aplica padrão');
eq(resolveDispatchApplicability({...active,accountMode:null}).eligibility,'unknown','conta nova sem configuração não presume');
eq(resolveDispatchApplicability({...active,operationalStatus:'finalized'}).source,'unresolved','padrão atual não reescreve histórico');
eq(resolveDispatchApplicability({...active,orderStatus:'cancelado'}).eligibility,'unknown','cancelamento não dispara');
eq(resolveDispatchApplicability({...active,operationalStatus:'cancelled'}).eligibility,'unknown','cancelamento operacional não dispara');
eq(resolveDispatchApplicability({...active,operationalStatus:'todo'}).eligibility,'candidate','pedido a fazer também recebe previsão');
eq(run([{...entry,order_id:null}]).amount,null,'gatilho não cria rateio ou custo unitário');
console.log('b4Dispatch.test: verificações de valores e modalidade OK');
