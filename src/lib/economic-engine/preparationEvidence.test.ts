import {preparationEvidence,type PreparationObservation} from './preparationEvidence';
import type {Acquisition} from '../financial/industrialEvidence';
function eq(a:unknown,b:unknown){if(!Object.is(a,b))throw Error(String(a)+' != '+String(b));}
const obs:PreparationObservation={id:'obs',order_id:'o',revision:1,observed_at:'2026-12-17T10:00:00Z',volume_count:2,preparation_seconds:90,notes:'medição',materials:[{block:'B3',product_id:'box',variant_id:'v',quantity:2,unit:'un'},{block:'B2',product_id:'tray',variant_id:null,quantity:4,unit:'un'}]};
const purchase:Acquisition={id:'pc',product_id:'box',variant_id:'v',unit_price:25,conversion_factor:10,stock_unit_label:'un',order:{status:'recebido',billing_status:'invoiced',billed_at:'2026-12-16T12:00:00Z'}};
const r=preparationEvidence(obs,[purchase,{...purchase,id:'future',unit_price:100,order:{...purchase.order!,billed_at:'2026-12-18T12:00:00Z'}}]);
eq(r.blocks.B3.knownNetAmount,5);eq(r.blocks.B3.amount,null);eq(r.blocks.B2.amount,null);eq(r.components[0].evidenceIds?.[0],'pc');eq(r.components[0].quantity,2);
eq(preparationEvidence({...obs,materials:[obs.materials[0],obs.materials[0]]},[purchase]).blocks.B3.completeness,'BLOCKED');
eq(preparationEvidence({...obs,materials:[]},[]).blocks.B3.amount,null);
const printed=preparationEvidence({...obs,materials:[{block:'B3',product_id:'paper',variant_id:null,quantity:2,unit:'un'},{block:'B3',product_id:'ink',variant_id:'black',quantity:0.001,unit:'l'}]},[{...purchase,id:'paper-pc',product_id:'paper',variant_id:null,unit_price:30,conversion_factor:500}]);
eq(printed.blocks.B3.knownNetAmount,0.12);eq(printed.blocks.B3.amount,null);eq(printed.components[0].evidenceIds?.[0],'paper-pc');eq(printed.components[1].amount,null);
console.log('preparationEvidence OK');
