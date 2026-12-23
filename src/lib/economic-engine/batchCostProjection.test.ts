import {batchCostProjection,batchAppliedCostProjection,type BatchCostItem,type AppliedCostCatalogLine} from './batchCostProjection';
import {consumptionCostEvidence,batchMaterialReference,type Acquisition,type MassVariant} from '../financial/industrialEvidence';
function assert(condition:unknown,message:string){if(!condition)throw Error(message)}
const item=(id:string,qty:number,cost:number|null,variant:string|null=null):BatchCostItem=>({id,component_label:id,qty,unit:'g',mapping_status:'mapeado',relation:'quantidade',component_product_id:id,component_variant_id:variant,component:{id,unit:variant?'un':'g',is_active:true,variation_mode:variant?'variacoes_fisicas':'sem_variacao',cost,is_manufactured:false,is_intermediate:false},variant:variant?{id:variant,product_id:id,unit:'g',is_active:true,cost_override:.005}:null});
const items=[item('italac',25000,.02),item('porto',1000,null,'bulk'),item('glucose',3000,null,'75kg'),item('sugar',3000,.005),item('fat',1000,.01342875),item('sorbate',60,.032)];
const receiptItems=[['p1',2],['p3',1],['p10',10]] as const;
const receipts=[{id:'r',status:'confirmed',confirmed_at:'2026-11-26T20:48:00Z',items:receiptItems.map(([id,qty])=>({id:'r'+id,purchase_order_item_id:id,received_purchase_qty:qty}))}];
const purchases:Acquisition[]=[
 {id:'pc24',product_id:'italac',variant_id:null,unit_price:127.52,conversion_factor:10000,stock_unit_label:'g',order:{status:'recebido',billing_status:'invoiced',billed_at:'2026-10-16'}},
 ...([['p1','1',2,12,186.48],['p3','3',1,4,173.52],['p10','10',10,1,138.96]] as const).map(([id,v,qty,factor,price])=>({id,product_id:'porto',variant_id:v,stock_unit_label:'un',unit_price:price,ordered_purchase_qty:qty,conversion_factor:factor,presentation_snapshot:{is_approximate:false},order:{id:'pc59',status:'recebido',billing_status:'invoiced',billed_at:'2026-11-26',conversion_receipts:receipts}}))
];
const variants:MassVariant[]=[{id:'bulk',product_id:'porto',unit:'g',is_active:true,attributes:{controle:'gramas',uso:'producao'}},...([['1',1000],['3',3000],['10',10000]] as const).map(([id,g])=>({id,product_id:'porto',unit:'un',is_active:true,attributes:{uso:'venda_producao',conteudo_g:g}}))];
const cutoff='2026-12-23';
const projected=batchCostProjection(items,purchases,variants,cutoff);
assert(projected.complete,'six ingredient projection complete');
assert(projected.documentedCount===2&&projected.estimateCount===4,'distinguish four catalog estimates and two purchase references');
assert(Math.abs(projected.documentedSubtotal!-333.03588235294)<1e-8,'purchase subtotal');
assert(Math.abs(projected.estimateSubtotal!-45.34875)<1e-8,'catalog only subtotal');
assert(Math.abs(projected.projectedTotal!-378.38463235294)<1e-8,'combined scenario, not realized cost');
assert(projected.lines.find(l=>l.id==='porto')?.sourceIds.length===3,'all source items');
assert(batchCostProjection([...items,{...items[3],id:'x',unit:'L'}],purchases,variants,cutoff).projectedTotal===null,'duplicate or incompatible unit cannot value a recipe');
assert(batchCostProjection(items.map(i=>i.id==='sugar'?{...i,unit:'L'}:i),purchases,variants,cutoff).projectedTotal===null,'do not infer density');
assert(batchCostProjection(items.map(i=>i.id==='fat'?{...i,component:{...i.component!,cost:null}}:i),purchases,variants,cutoff).projectedTotal===null,'missing does not become zero');
assert(batchCostProjection(items.map(i=>i.id==='fat'?{...i,component:{...i.component!,is_intermediate:true}}:i),purchases,variants,cutoff).projectedTotal===null,'intermediate not proxy valued');
assert(batchCostProjection([...items,item('zero',0,null)],purchases,variants,cutoff).lines.length===6,'explicit zero recipe ingredient ignored');
assert(batchCostProjection(items,purchases,variants,'2026-10-01').documentedCount===0,'no future acquisitions');
assert(batchCostProjection(items,[...purchases,purchases[0]],variants,cutoff).projectedTotal===null,'duplicate source');
console.log('batchCostProjection: OK');

const actual:AppliedCostCatalogLine[]=items.map(i=>({id:i.id,component_id:i.component_product_id!,variant_id:i.component_variant_id,quantity_consumed:i.qty!,quantity_applied:i.qty!,adjustment_status:'applied',unit_snapshot:i.unit,component:{...i.component!,name:i.component_label,category:'MATÉRIA PRIMA',deleted_at:null},variant:i.variant?{...i.variant,variant_name:i.variant.id}:null}));
const f={id:'f',product_id:'output',variant_id:null,quantity:32000,status:'confirmed',occurred_at:cutoff,batch_recipe_id:'recipe',output_unit_snapshot:'g',product:{unit:'g'},variant:null};
const costs=consumptionCostEvidence(f,actual,purchases,variants);
const batch={...f,costs};
const actualProjection=batchAppliedCostProjection(batch,actual)!;
assert(batchMaterialReference(batch)===null,'actual documentary reference must remain pending');
assert(Math.abs(actualProjection.projectedTotal!-378.38463235294)<1e-8,'automatic actual ingredient projection, not documentary result');
assert(Math.abs(actualProjection.perGram!-378.38463235294/32000)<1e-12,'use measured yield, not theoretical input');
const shortage=actual.map(l=>l.id==='sugar'?{...l,quantity_applied:0,adjustment_status:'pending'}:l);
assert(batchAppliedCostProjection({...f,costs:consumptionCostEvidence(f,shortage,purchases,variants)},shortage)===null,'pending consumption does not get projected as applied');
const reclassified=actual.map(l=>l.id==='sugar'?{...l,component:{...l.component!,unit:'L'}}:l);
assert(batchAppliedCostProjection(batch,reclassified)?.projectedTotal===null,'incompatible live unit does not become an estimate');
assert(batchAppliedCostProjection({...batch,quantity:0},actual)===null,'no manufactured yield inferred');
// A later eligible purchase replaces the estimate only in a future scenario.
const newPurchase:Acquisition={id:'sugar-current',product_id:'sugar',variant_id:null,unit_price:7,conversion_factor:1000,stock_unit_label:'g',order:{status:'recebido',billing_status:'invoiced',billed_at:'2026-12-24'}};
assert(batchCostProjection(items,[...purchases,newPurchase],variants,cutoff).estimateCount===4,'historical cutoff retained');
const future=batchCostProjection(items,[...purchases,newPurchase],variants,'2026-12-25');
assert(future.estimateCount===3&&future.documentedCount===3,'new purchase automatically takes priority for future projection');
assert(Math.abs(future.projectedTotal!-384.38463235294)<1e-8,'new reference quantity priced automatically');


const withDensity=items.map(i=>i.id==='sugar'?{...i,qty:6,unit:'L',component:{...i.component!,attributes:{receita_litro_para_g:{grams_per_litre:1380,status:'estimated',source:'owner approved reference',date:cutoff}}}}:i);
const densityProjection=batchCostProjection(withDensity,purchases,variants,cutoff);
const sugar=densityProjection.lines.find(l=>l.id==='sugar');
assert(densityProjection.complete&&sugar?.qty===8280&&sugar.unit==='g'&&sugar.recipeQty===6&&sugar.recipeUnit==='L','convert before cost, preserve original');
assert(sugar?.amount===41.4&&sugar?.conversion?.status==='estimated','converted quantity times per-gram reference and estimated provenance');
assert(projected.lines.find(l=>l.id==='sugar')?.qty===3000,'original gram recipe unaffected');
