import type {projectCash} from './cashProjection';

type Report=ReturnType<typeof projectCash>;

// Consultative indicators only: the existing projection remains the source of truth.
export function cashDecision(report:Report,reserveInput:string){
 if(report.cashAccountCount===0)throw Error('Disponibilidade inicial não comprovada.');
 const days=report.days;
 const next=days.slice(1,8);
 const upcomingPayables=next.reduce((sum,d)=>sum+d.outgoing,0);
 const upcomingCount=next.reduce((sum,d)=>sum+d.events.filter(e=>e.type==='pagar').length,0);
 const todayPayables=days[0].outgoing-report.overduePayables;
 const alerts={firstShortfall:report.firstShortfall,peakFundingGap:report.peakFundingGap,overduePayables:report.overduePayables,overdueReceivables:report.overdueReceivables,overdueReceiptCount:report.overdueReceiptCount,todayPayables,upcomingPayables,upcomingCount};
 const raw=reserveInput.trim().replace(',','.');
 if(raw==='')return {alerts,capacity:null};
 if(!/^\d{1,12}(\.\d{1,2})?$/.test(raw))throw Error('Informe uma reserva não negativa com até duas casas decimais.');
 const [whole,frac='']=raw.split('.');
 const reserveCents=Number(whole)*100+Number(frac.padEnd(2,'0'));
 // Never round an available fractional cent upward for an immediate disbursement.
 const nearest=Math.round(report.minimum*100);
 const minimumCents=nearest/100===report.minimum?nearest:Math.floor(report.minimum*100);
 if(!Number.isSafeInteger(minimumCents)||!Number.isSafeInteger(minimumCents-reserveCents))throw Error('Saldo fora da precisão suportada.');
 const reserve=reserveCents/100;
 const firstBreach=report.opening<reserve?report.today:days.find(d=>d.balance<reserve)?.date??null;
 return {alerts,capacity:{reserve,available:Math.max(0,minimumCents-reserveCents)/100,reserveGap:Math.max(0,reserveCents-minimumCents)/100,firstBreach}};
}

export type CashRecommendation={
 id:string; priority:'urgente'|'atenção'|'planejamento'; action:string;
 evidence:{label:string;amount?:number;date?:string;count?:number};
 source:'projeção diária'|'agenda de obrigações'|'reserva informada'; uncertainty:string;
};

// Deterministic guidance: no autonomous financial action, no inferred credit or investment approval.
export function cashRecommendations(decision:ReturnType<typeof cashDecision>):CashRecommendation[]{
 const {alerts:a,capacity:c}=decision;
 const result:CashRecommendation[]=[];
 if(a.firstShortfall)result.push({id:'shortfall',priority:'urgente',action:'Confira a disponibilidade por extrato e simule a redistribuição dos pagamentos antes de assumir novos desembolsos.',evidence:{label:'Maior insuficiência de caixa projetada',amount:a.peakFundingGap,date:a.firstShortfall},source:'projeção diária',uncertainty:'Recebimentos pontuais são uma premissa; o déficit não confirma necessidade de crédito.'});
 if(c?.firstBreach)result.push({id:'reserve',priority:'urgente',action:'Reavalie novos desembolsos e simule alternativas para preservar a reserva escolhida.',evidence:{label:'Insuficiência máxima para manter a reserva',amount:c.reserveGap,date:c.firstBreach},source:'reserva informada',uncertainty:'Reserva escolhida pelo gestor, não um parâmetro contábil validado.'});
 if(a.overduePayables>0)result.push({id:'overdue-payables',priority:'urgente',action:'Revise as obrigações vencidas na agenda, confira pagamentos e, se necessário, negocie novos vencimentos com os credores.',evidence:{label:'Saldo vencido a pagar',amount:a.overduePayables},source:'agenda de obrigações',uncertainty:'Saldo registrado pode exigir conciliação; não registrar pagamento sem evidência.'});
 if(a.todayPayables>0)result.push({id:'today-payables',priority:'urgente',action:'Confirme o caixa disponível e organize os compromissos que vencem hoje.',evidence:{label:'Valor a pagar hoje, sem vencidos',amount:a.todayPayables},source:'agenda de obrigações',uncertainty:'Não determina ordem intradiária nem prioridade jurídica dos credores.'});
 if(a.overdueReceivables>0)result.push({id:'overdue-receivables',priority:'atenção',action:'Confira as origens dos recebíveis vencidos e as liquidações; confirme datas de recuperação antes de incluí-los nas entradas futuras.',evidence:{label:'Recebíveis vencidos fora da projeção',amount:a.overdueReceivables,count:a.overdueReceiptCount},source:'agenda de obrigações',uncertainty:'A recuperação dos valores não está garantida.'});
 if(a.upcomingPayables>0)result.push({id:'upcoming-payables',priority:'atenção',action:'Revise os próximos sete dias na agenda e programe a cobertura dos vencimentos.',evidence:{label:'Compromissos dos próximos sete dias',amount:a.upcomingPayables,count:a.upcomingCount},source:'agenda de obrigações',uncertainty:'Não inclui novas despesas ou obrigações ainda não registradas.'});
 if(!c)result.push({id:'define-reserve',priority:'planejamento',action:'Informe uma reserva mínima válida antes de avaliar a capacidade estimada de um novo desembolso.',evidence:{label:'Reserva válida não informada'},source:'reserva informada',uncertainty:'O sistema não define a reserva pelo gestor.'});
 else if(c.available>0&&!c.firstBreach&&!a.firstShortfall)result.push({id:'simulate-investment',priority:'planejamento',action:'Use a simulação para testar data, parcelas e compromissos adicionais antes de decidir sobre um investimento.',evidence:{label:'Limite estimado de desembolso imediato',amount:c.available},source:'reserva informada',uncertainty:'Não comprova viabilidade econômica, retorno, crédito ou aprovação de investimento.'});
 return result;
}
