import {Input} from '@/components/ui/input';
import {Button} from '@/components/ui/button';
import {historicalPreparationEstimate,EMPTY_PREPARATION_ESTIMATE,type PreparationEstimateInput,type PreparationResource} from '@/lib/economic-engine/preparationEstimate';

export function PreparationEstimateInputs({value,onChange,productId,physicalQty,resources,allowHistoricalPreset=true}:{value:PreparationEstimateInput;onChange:(value:PreparationEstimateInput)=>void;productId:string;physicalQty:number;resources:PreparationResource[];allowHistoricalPreset?:boolean}){
 const historical=allowHistoricalPreset ? historicalPreparationEstimate(productId,physicalQty) : null;
 function patch(p:Partial<PreparationEstimateInput>){onChange({...value,...p,sourcePreset:Object.keys(p).every(k=>k==='resources')?value.sourcePreset:undefined});}
 const field=(key:'laborPerOrder'|'minutes'|'hourlyCost'|'tapePerOrder'|'rollPrice'|'rollMeters'|'usedCm',label:string)=><label className="block text-xs">{label}<Input type="number" min={0} step="any" value={value[key]} onChange={e=>patch({[key]:e.target.value})} placeholder="Não definido"/></label>;
 return <section className="space-y-2 rounded border p-2 text-sm">
 <p className="font-medium">Estimativa parcial B3 — não é custo realizado</p>
 {historical&&<Button type="button" variant="outline" size="sm" className="h-auto whitespace-normal" onClick={()=>onChange({...historical.value,resources:value.resources??[]})}>{historical.label}</Button>}
 {value.sourcePreset&&<p className="text-xs text-muted-foreground">Referência histórica selecionada. Ao editar fita ou mão de obra, passa a ser simulação manual. Se o volume ou tipo de caixa mudar, revalide.</p>}
 <label className="block text-xs">Mão de obra<select className="w-full rounded border bg-background p-1" value={value.laborMode} onChange={e=>patch({laborMode:e.target.value as PreparationEstimateInput['laborMode']})}><option value="fixed">Estimativa por pedido</option><option value="time">Tempo × custo-hora produtiva</option></select></label>
 {value.laborMode==='fixed'?field('laborPerOrder','R$ por pedido'): <div className="grid grid-cols-2 gap-2">{field('minutes','Minutos por pedido')}{field('hourlyCost','R$ por hora produtiva')}</div>}
 <label className="block text-xs">Fita adesiva<select className="w-full rounded border bg-background p-1" value={value.tapeMode} onChange={e=>patch({tapeMode:e.target.value as PreparationEstimateInput['tapeMode']})}><option value="fixed">Estimativa por pedido</option><option value="fraction">Fração do rolo</option></select></label>
 {value.tapeMode==='fixed'?field('tapePerOrder','R$ por pedido'): <div className="grid grid-cols-2 gap-2">{field('rollPrice','Preço do rolo (R$)')}{field('rollMeters','Comprimento do rolo (m)')}{field('usedCm','Consumo total por pedido (cm)')}</div>}
 <div className="space-y-2 rounded border p-2">
 <p className="font-medium">Caixas e proteção — materiais do cadastro existente</p>
 <p className="text-xs text-muted-foreground">Informe a quantidade total do pedido; não é capacidade automática da caixa. A referência vem de Compras ou do cadastro, sem baixa.</p>
 {(value.resources??[]).map((line,i)=><div key={i} className="flex flex-wrap gap-1">
 <select aria-label="Material de expedição" className="min-w-36 flex-1 rounded border bg-background p-1" value={line.key} onChange={e=>patch({resources:(value.resources??[]).map((l,j)=>j===i?{...l,key:e.target.value}:l)})}><option value="">Escolha o material</option>{line.key&&!resources.some(r=>r.key===line.key)&&<option value={line.key}>Identidade indisponível — conferir</option>}{resources.map(r=><option key={r.key} value={r.key} disabled={(value.resources??[]).some((l,j)=>j!==i&&l.key===r.key)}>{r.componentName} {r.componentVariantName??''}</option>)}</select>
 <Input aria-label="Quantidade total" className="w-20" type="number" min={0} step={1} value={line.quantity} onChange={e=>patch({resources:(value.resources??[]).map((l,j)=>j===i?{...l,quantity:e.target.value}:l)})}/>
 <Button type="button" size="sm" variant="ghost" onClick={()=>patch({resources:(value.resources??[]).filter((_,j)=>j!==i)})}>Remover</Button></div>)}
 <Button type="button" variant="outline" size="sm" onClick={()=>patch({resources:[...(value.resources??[]),{key:'',quantity:''}]})}>Adicionar material</Button>
 </div>
 <Button type="button" variant="ghost" size="sm" onClick={()=>onChange({...EMPTY_PREPARATION_ESTIMATE})}>Limpar estimativa</Button>
 <p className="text-xs text-muted-foreground">Não preencher equivale a pendência, não zero. Não somar à configuração B3 alternativa. Salário fixo não vira pagamento por pedido; o rateio estrutural depende de conciliação.</p>
 </section>;
}
