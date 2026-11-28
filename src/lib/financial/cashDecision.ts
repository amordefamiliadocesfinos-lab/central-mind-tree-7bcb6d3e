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
