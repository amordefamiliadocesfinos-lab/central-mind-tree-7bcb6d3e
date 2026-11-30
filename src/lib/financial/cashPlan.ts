import {moneyCents} from './manualMoney.ts';
type ActualCash={incoming:number;outgoing:number};
export function compareCashPlan(plannedIncoming:string,plannedOutgoing:string,actual:ActualCash){
 if(plannedIncoming.trim()===''||plannedOutgoing.trim()==='')return null;
 const incoming=moneyCents(plannedIncoming),outgoing=moneyCents(plannedOutgoing);
 if(incoming===null||outgoing===null)throw Error('Informe entradas e saídas planejadas não negativas, em centavos exatos.');
 if(!Number.isFinite(actual.incoming)||!Number.isFinite(actual.outgoing)||actual.incoming<0||actual.outgoing<0)throw Error('Movimentos realizados indisponíveis ou inválidos.');
 const planned={incoming:incoming/100,outgoing:outgoing/100,net:(incoming-outgoing)/100};
 const realized={incoming:actual.incoming,outgoing:actual.outgoing,net:actual.incoming-actual.outgoing};
 return {planned,realized,delta:{incoming:realized.incoming-planned.incoming,outgoing:realized.outgoing-planned.outgoing,net:realized.net-planned.net}};
}
