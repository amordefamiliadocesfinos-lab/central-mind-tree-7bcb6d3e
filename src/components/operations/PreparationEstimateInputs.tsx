import {Input} from '@/components/ui/input';
import {Button} from '@/components/ui/button';
import {historicalPreparationEstimate,EMPTY_PREPARATION_ESTIMATE,type PreparationEstimateInput} from '@/lib/economic-engine/preparationEstimate';

export function PreparationEstimateInputs({value,onChange,productId,physicalQty}:{value:PreparationEstimateInput;onChange:(value:PreparationEstimateInput)=>void;productId:string;physicalQty:number}){
 const historical=historicalPreparationEstimate(productId,physicalQty);
 function patch(p:Partial<PreparationEstimateInput>){onChange({...value,...p,sourcePreset:undefined});}
 const field=(key:'laborPerOrder'|'minutes'|'hourlyCost'|'tapePerOrder'|'rollPrice'|'rollMeters'|'usedCm',label:string)=><label className="block text-xs">{label}<Input type="number" min={0} step="any" value={value[key]} onChange={e=>patch({[key]:e.target.value})} placeholder="Não definido"/></label>;
 return <section className="space-y-2 rounded border p-2 text-sm">
 <p className="font-medium">Estimativa parcial B3 — não é custo realizado</p>
 {historical&&<Button type="button" variant="outline" size="sm" className="h-auto whitespace-normal" onClick={()=>onChange(historical.value)}>{historical.label}</Button>}
 {value.sourcePreset&&<p className="text-xs text-muted-foreground">Referência histórica selecionada. Ao editar, passa a ser simulação manual. Se o volume mudar, revalide.</p>}
 <label className="block text-xs">Mão de obra<select className="w-full rounded border bg-background p-1" value={value.laborMode} onChange={e=>patch({laborMode:e.target.value as PreparationEstimateInput['laborMode']})}><option value="fixed">Estimativa por pedido</option><option value="time">Tempo × custo-hora produtiva</option></select></label>
 {value.laborMode==='fixed'?field('laborPerOrder','R$ por pedido'): <div className="grid grid-cols-2 gap-2">{field('minutes','Minutos por pedido')}{field('hourlyCost','R$ por hora produtiva')}</div>}
 <label className="block text-xs">Fita adesiva<select className="w-full rounded border bg-background p-1" value={value.tapeMode} onChange={e=>patch({tapeMode:e.target.value as PreparationEstimateInput['tapeMode']})}><option value="fixed">Estimativa por pedido</option><option value="fraction">Fração do rolo</option></select></label>
 {value.tapeMode==='fixed'?field('tapePerOrder','R$ por pedido'): <div className="grid grid-cols-2 gap-2">{field('rollPrice','Preço do rolo (R$)')}{field('rollMeters','Comprimento do rolo (m)')}{field('usedCm','Consumo total por pedido (cm)')}</div>}
 <Button type="button" variant="ghost" size="sm" onClick={()=>onChange({...EMPTY_PREPARATION_ESTIMATE})}>Limpar estimativa</Button>
 <p className="text-xs text-muted-foreground">Não preencher equivale a pendência, não zero. Não somar à configuração B3 alternativa. Salário fixo não vira pagamento por pedido; o rateio estrutural depende de conciliação.</p>
 </section>;
}
