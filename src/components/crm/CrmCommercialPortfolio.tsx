import {useEffect,useRef,useState} from 'react';
import {Button} from '@/components/ui/button';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {supabase} from '@/integrations/supabase/client';
import {buildPortfolio,type PortfolioProduct,type PortfolioVariant,type PortfolioItem} from '@/lib/crm/commercialPortfolio';
import {isSaleVariantAllowed} from '@/lib/orders/commercialOrderItem';

function wrap(ctx:CanvasRenderingContext2D,text:string,width:number){
 const lines:string[]=[];let line='';
 for(const word of text.split(/\s+/)){const next=line?line+' '+word:word;if(line&&ctx.measureText(next).width>width){lines.push(line);line=word}else line=next}
 if(line)lines.push(line);return lines;
}
async function loadImage(url:string){
 const image=new Image();image.crossOrigin='anonymous';
 await new Promise<void>((resolve,reject)=>{const timer=window.setTimeout(()=>reject(new Error('Imagem indisponível')),12000);image.onload=()=>{clearTimeout(timer);resolve()};image.onerror=()=>{clearTimeout(timer);reject(new Error('Imagem indisponível'))};image.src=url});
 if(!image.naturalWidth||!image.naturalHeight)throw new Error('Imagem inválida');
 return image;
}
async function renderPortfolio(items:PortfolioItem[]):Promise<File>{
 const canvas=document.createElement('canvas');canvas.width=1200;
 const ctx=canvas.getContext('2d');if(!ctx)throw Error('Visualização indisponível');
 const heights=items.map(item=>{ctx.font='bold 32px Arial';const title=wrap(ctx,item.name,800).length;ctx.font='25px Arial';const variants=wrap(ctx,item.variants.length?'Sabores/coberturas: '+item.variants.join(', '):'Consulte apresentações.',800).length;return Math.max(250,70+title*40+variants*34)});
 canvas.height=240+heights.reduce((a,b)=>a+b,0)+140;
 if(canvas.height>16000)throw Error('Selecione menos produtos por material');
 const images=await Promise.all(items.map(i=>loadImage(i.image)));
 ctx.fillStyle='#fbf5e9';ctx.fillRect(0,0,canvas.width,canvas.height);
 ctx.fillStyle='#4c271c';ctx.fillRect(0,0,1200,205);ctx.fillStyle='#fff8e9';ctx.font='bold 65px Georgia';ctx.fillText('Amor de Família',55,89);ctx.font='29px Arial';ctx.fillText('Doces Finos e Artesanais • Portfólio comercial',55,145);
 let y=225;
 items.forEach((item,i)=>{const height=heights[i];ctx.fillStyle='#ffffff';ctx.fillRect(35,y,1130,height-14);const img=images[i];const ratio=Math.min(245/img.naturalWidth,(height-36)/img.naturalHeight);const w=img.naturalWidth*ratio,h=img.naturalHeight*ratio;ctx.drawImage(img,55+(245-w)/2,y+(height-14-h)/2,w,h);
 ctx.fillStyle='#4c271c';ctx.font='bold 32px Arial';let lineY=y+45;for(const line of wrap(ctx,item.name,800)){ctx.fillText(line,325,lineY);lineY+=40}ctx.fillStyle='#625146';ctx.font='25px Arial';lineY+=10;for(const line of wrap(ctx,item.variants.length?'Sabores/coberturas: '+item.variants.join(', '):'Consulte apresentações.',800)){ctx.fillText(line,325,lineY);lineY+=34}y+=height});
 ctx.fillStyle='#4c271c';ctx.font='26px Arial';ctx.fillText('Consulte sabores, apresentações, valores e disponibilidade.',45,y+42);ctx.font='22px Arial';ctx.fillText('Imagens ilustrativas do cadastro comercial. Condições sob consulta.',45,y+82);
 const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/jpeg',0.9));if(!blob||blob.size>5*1024*1024)throw Error('Material excede o limite de imagem. Selecione menos produtos.');
 return new File([blob],'Amor-de-Familia-Portfolio.jpg',{type:'image/jpeg'});
}
export function CrmCommercialPortfolio({open,onClose,onAttach,canAttach}:{open:boolean;onClose:()=>void;onAttach:(file:File)=>boolean;canAttach:boolean}){
 const generationRef=useRef(0);
 const [items,setItems]=useState<PortfolioItem[]>([]),[selected,setSelected]=useState<string[]>([]),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[file,setFile]=useState<File|null>(null),[preview,setPreview]=useState('');
 useEffect(()=>{if(!open)return;const abort=new AbortController();setLoading(true);setError('');setItems([]);setSelected([]);setFile(null);
 void (async()=>{try{
 const {data,error}=await supabase.from('products').select('id,sku,name,category,is_active,deleted_at,is_manufactured,is_intermediate,cover_image_url,attributes,variation_mode').eq('category','Doces').eq('is_active',true).is('deleted_at',null).eq('is_manufactured',true).eq('is_intermediate',false).abortSignal(abort.signal);
 if(error)throw error;
 const products=(data??[]) as unknown as PortfolioProduct[];
 const ids=products.map(p=>p.id);
 let variants:PortfolioVariant[]=[];
 if(ids.length){const result=await supabase.from('product_variants').select('id,product_id,variant_name,is_active').in('product_id',ids).eq('is_active',true).abortSignal(abort.signal);if(result.error)throw result.error;variants=(result.data??[]) as PortfolioVariant[]}
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const portfolio=buildPortfolio(products,variants.filter(v=>isSaleVariantAllowed(v.product_id,v.id)),import.meta.env.VITE_SUPABASE_URL,today);
 if(!abort.signal.aborted){setItems(portfolio);setSelected(portfolio.map(p=>p.id))}
 }catch{if(!abort.signal.aborted)setError('Não foi possível consultar o catálogo oficial. Feche e tente novamente.')}finally{if(!abort.signal.aborted)setLoading(false)}})();
 return()=>{abort.abort();generationRef.current++};
 },[open]);
 useEffect(()=>{if(!file){setPreview('');return}const url=URL.createObjectURL(file);setPreview(url);return()=>URL.revokeObjectURL(url)},[file]);
 async function prepare(){const generation=++generationRef.current;setBusy(true);setError('');try{const next=await renderPortfolio(items.filter(i=>selected.includes(i.id)));if(generation===generationRef.current)setFile(next)}catch{if(generation===generationRef.current)setError('Não foi possível gerar o material. A prévia anterior, se existente, foi preservada.')}finally{if(generation===generationRef.current)setBusy(false)}}
 return <Dialog open={open} onOpenChange={v=>{if(!v&&!busy)onClose()}}><DialogContent onInteractOutside={e=>e.preventDefault()} onEscapeKeyDown={e=>{if(busy||file)e.preventDefault()}} className="max-w-2xl max-h-[90dvh] overflow-y-auto"><DialogHeader><DialogTitle>Portfólio Amor de Família</DialogTitle><DialogDescription>Catálogo oficial de venda direta. Confira as imagens e o conteúdo antes de anexar; a disponibilidade deve ser consultada.</DialogDescription></DialogHeader>
 {loading?<p role="status">Consultando catálogo…</p>:<><div className="space-y-2">{items.map(item=><label key={item.id} className="flex gap-3 rounded-md border p-2 items-start"><input type="checkbox" checked={selected.includes(item.id)} disabled={busy} onChange={e=>{setSelected(old=>e.target.checked?[...old,item.id]:old.filter(x=>x!==item.id));setFile(null)}}/><img src={item.image} alt={item.name} className="w-16 h-16 object-contain"/><div className="min-w-0"><p className="font-medium text-sm">{item.name}</p><p className="text-xs text-muted-foreground">{item.variants.join(', ')}</p></div></label>)}</div>{!items.length&&<p>Nenhum produto elegível encontrado.</p>}<Button type="button" onClick={()=>void prepare()} disabled={busy||!selected.length}>{busy?'Preparando…':'Gerar prévia do portfólio'}</Button></>}
 {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
 {preview&&file&&<section className="space-y-2"><p className="text-sm font-medium">Confira o material completo antes de anexar.</p><img src={preview} alt="Prévia do portfólio comercial" className="w-full rounded border"/><Button type="button" disabled={!canAttach||busy} onClick={()=>{if(onAttach(file))onClose()}}>Conferi o material — anexar ao rascunho</Button>{!canAttach&&<p className="text-xs">Aguarde o envio ou remova o anexo existente antes de preparar outro.</p>}</section>}
 <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancelar preparação</Button>
 </DialogContent></Dialog>;
}
