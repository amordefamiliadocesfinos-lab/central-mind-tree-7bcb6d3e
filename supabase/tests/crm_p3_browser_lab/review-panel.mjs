// P3.5 candidate: isolated consultive panel. No live CRM route or writer.
import {reviewPrivateOcr} from './contract.mjs';
import {rasterize,createWorker,beginPdfPreparation} from './adapter.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
function element(tag,text){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e}
export function mountDocumentReview(root,config,initialContext,accessToken,pilotTransport,onEvidenceChange){
 let context,active=null,version=0,poll,result=null,preview=null,destroyed=false,timings=null,readTimings=null,preparationTimings=null,ocrStartup=null,ocrStartupDetails=null,authorizationTimings=null,progressTick;
 let handedOff=false,resultClosed=false;
 const pilot=config?.pilotOnly===true&&typeof pilotTransport?.request==='function';
 const enabled=(config?.labOnly===true||pilot)&&config?.enabled===true;
 const section=element('section');Object.assign(section.style,{display:'grid',minWidth:'0',maxWidth:'100%',gap:'8px',padding:'10px',border:'1px solid #94a3b866',borderRadius:'10px',fontSize:'13px',lineHeight:'1.5'});section.setAttribute('aria-label','Interpretação documental OCR');
 const historical=config?.historical===true;
 const title=element('h2',historical?'Análise de anexo histórico':'Análise documental — OCR consultivo');const notice=element('p',historical?'Referência legada da mensagem, não arquivo privado. Conteúdo consultivo; autenticidade não verificada. Nenhuma informação será salva.':'Fonte documental, não declaração do cliente. Nenhuma informação será salva no cadastro.');
 const label=element('label'),confirm=element('input');confirm.type='checkbox';confirm.id='ocr-confirm';label.append(confirm,document.createTextNode(' Conferi a finalidade e quero analisar este documento.'));
 Object.assign(title.style,{fontSize:'14px',fontWeight:'700'});Object.assign(label.style,{display:'flex',gap:'8px',alignItems:'flex-start',cursor:'pointer'});Object.assign(confirm.style,{appearance:'auto',width:'18px',height:'18px',flexShrink:'0',marginTop:'2px',accentColor:'#2563eb'});
 const view=element('button','Visualizar primeira página'),start=element('button','Analisar documento'),cancel=element('button','Cancelar análise'),close=element('button','Fechar resultado');
 for(const b of [view,start,cancel,close]){b.type='button';Object.assign(b.style,{display:'block',width:'100%',padding:'10px 12px',minHeight:'40px',border:'1px solid #94a3b8',borderRadius:'8px',fontWeight:'600',textAlign:'center',cursor:'pointer'});}

 const status=element('p','');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 Object.assign(status.style,{padding:'8px',borderRadius:'6px',background:'rgba(100,116,139,.10)',overflowWrap:'anywhere'});
 const elapsed=element('p','');elapsed.setAttribute('aria-hidden','true');elapsed.hidden=true;Object.assign(elapsed.style,{fontSize:'12px',fontVariantNumeric:'tabular-nums',margin:'0'});
 const findings=element('div');Object.assign(findings.style,{display:'grid',minWidth:'0',gap:'8px',overflowWrap:'anywhere'});findings.setAttribute('aria-label','Informações reconhecidas');
 section.append(title,notice,label,view,start,cancel,close,status,elapsed,findings);root.replaceChildren(section);
 function discardPreview(){if(preview){preview.page.close();preview.raster.close();preview=null}}
 function clear(message){if(result)onEvidenceChange?.(null);handedOff=false;resultClosed=false;version++;active?.abort();active=null;clearInterval(poll);poll=undefined;clearInterval(progressTick);progressTick=undefined;elapsed.hidden=true;elapsed.textContent='';result=null;timings=null;readTimings=null,preparationTimings=null,ocrStartup=null,ocrStartupDetails=null,authorizationTimings=null;discardPreview();confirm.checked=false;findings.replaceChildren();status.textContent=message;refresh()}
 function usable(){return enabled&&!destroyed&&context&&[context.assetId,context.contactId,context.conversationId,context.messageId].every(uuid)}
 function refresh(){confirm.disabled=!usable()||!!active;start.disabled=!usable()||!confirm.checked||!!active;view.disabled=start.disabled;view.style.opacity=view.disabled?'0.65':'1';cancel.disabled=!active;close.disabled=(!result&&!preview)||resultClosed||!!active;cancel.hidden=!active;close.hidden=(!result&&!preview)||resultClosed||!!active;cancel.style.display=active?'block':'none';close.style.display=(result||preview)&&!resultClosed&&!active?'block':'none';start.textContent=active?'Analisando…':'Analisar documento';start.style.background=start.disabled?'#64748b':'#2563eb';start.style.color='#fff';start.style.opacity=start.disabled?'0.65':'1';start.style.cursor=start.disabled?'not-allowed':'pointer';}
 function setContext(next){clear(context?'Atendimento alterado. Confirme a finalidade novamente.':'Marque a confirmação para iniciar a análise.');context=next?Object.freeze({...next}):null;refresh()}
 async function request(path,ctx,signal,observeRead){
  if(!usable()||context!==ctx||signal?.aborted)throw Error('context changed');
  if(pilot)return pilotTransport.request(path.endsWith('/read')?'read':'authorize',ctx,signal,observeRead);
  const token=accessToken();if(typeof token!=='string'||!token)throw Error('session');
  return fetch(path,{method:'POST',credentials:'omit',redirect:'error',cache:'no-store',signal,headers:{authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({asset_id:ctx.assetId,contact_id:ctx.contactId,conversation_id:ctx.conversationId,message_id:ctx.messageId,purpose:'ocr'})});
 }
 async function authorize(ctx,signal,observe){return (await request('/lab/ocr/authorize',ctx,signal,observe)).status===204}
 async function readPrivate(ctx,signal,observeRead,onMime){
  const res=await request('/lab/ocr/read',ctx,signal,observeRead);if(!res.ok||!res.body)throw Error('read denied');
  const mime=(res.headers.get('content-type')||'').split(';')[0],reader=res.body.getReader(),chunks=[];let n=0;const bodyStarted=performance.now();
  try{onMime?.(mime);while(true){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>5242880)throw Error('limit');chunks.push(value)}
   if(n<1)throw Error('empty');const bytes=new Uint8Array(n);let at=0;for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.length}return {bytes,mime}
  }finally{for(const chunk of chunks)chunk.fill(0);await reader.cancel().catch(()=>{});reader.releaseLock();observeRead?.('Recebimento do corpo',performance.now()-bodyStarted)}
 }
 function render(r,ctx){
  findings.replaceChildren();
  const meta=element('details'),metaTitle=element('summary','Origem e detalhes da leitura');meta.append(metaTitle,element('p','Mensagem: '+ctx.messageId),element('p','Páginas examinadas: '+r.pages+(r.partial?' — leitura parcial':'')+'.'));
  findings.append(element('p','Tipo provável: '+r.documentKind+(r.partial?' · leitura parcial':'')));
  findings.append(element('p','Classificação indicativa, não confirmação de operação.'));
  meta.append(element('p','Leitura: '+r.textPages.map(p=>'página '+p.page+' — '+(p.source==='pdf_text'?'texto incorporado':'OCR')).join('; ')+'.'));
  if(r.textPages.some(p=>p.source==='pdf_text'))findings.append(element('p','Páginas com texto incorporado: imagens e elementos gráficos não foram interpretados.'));
  if(r.imageQuality){
   const q=r.imageQuality,quality=element('section');quality.setAttribute('aria-label','Qualidade da leitura da imagem');
   Object.assign(quality.style,{padding:'8px',border:'1px solid #94a3b866',borderRadius:'6px'});
   const qualityMessage=element('p');
    const labels={no_text:'OCR não encontrou texto reconhecível.',uncertain:'Leitura incerta — sugestões estruturadas não liberadas.',text_without_fields:'Texto reconhecido. Nenhum campo convencional identificado; listas para cotação podem ser aproveitadas após indicar a finalidade.',review_fields:'Campos reconhecidos — confira cada informação com o original.'};
   qualityMessage.textContent=labels[q.status]||'Qualidade não determinada.';quality.append(element('h3','Qualidade da leitura'),qualityMessage,element('p','Confiança média do motor: '+(q.confidence===null?'não informada':q.confidence.toFixed(1)+' / 100')+' — não representa certeza de cada campo.'));
   const diagnostic=element('details');diagnostic.append(element('summary','Características da imagem'),element('p','Dimensões: '+q.width+' × '+q.height+' pixels. Formato '+(q.width===q.height?'quadrado':q.width>q.height?'horizontal':'vertical')+'; rotação do texto não determinada.'),element('p','Variação tonal amostrada: '+(q.sampledToneRange===null?'não medida':q.sampledToneRange+' / 255')+' — não comprova legibilidade.'));
   if(q.status==='uncertain')diagnostic.append(element('p','Limiar provisório de triagem: 60 / 100. Confiança ausente ou abaixo do limiar impede encaminhar sugestões.'));
   if(q.paymentSummary==='ambiguous_or_incomplete')quality.append(element('p','Resumo de pagamento: valor ou data ausente, inválido ou ambíguo. Nenhuma sugestão de pagamento liberada.'));
   quality.append(diagnostic,element('p','Use Visualizar primeira página para conferir o original. O OCR não distingue com segurança fotografia comum de documento. Nenhuma informação será salva.'));
   findings.append(quality);
  }else if(!r.hints.length&&!r.documentItems?.length)findings.append(element('p','Nenhum campo estruturado reconhecido. Confira o texto abaixo.'));
  const details=element('details'),summary=element('summary','Ver texto reconhecido');
  Object.assign(summary.style,{cursor:'pointer',fontWeight:'600',padding:'8px 0'});
  details.append(summary);
  for(const p of r.textPages){
   details.append(element('h3','Página '+p.page+' — '+(p.source==='pdf_text'?'texto do PDF':'OCR')));
   const pre=element('pre',p.text||'Sem texto extraível.');
   Object.assign(pre.style,{whiteSpace:'pre-wrap',overflowWrap:'anywhere',maxHeight:'280px',overflowY:'auto',fontFamily:'inherit',fontSize:'12px',padding:'8px',background:'rgba(100,116,139,.08)'});
   details.append(pre);
  }
  if(timings){
   const measured=element('details');measured.append(element('summary','Tempo por etapa'));
   for(const [name,ms] of Object.entries(timings))measured.append(element('p',name+': '+(ms/1000).toFixed(2)+' s'));
   if(readTimings&&Object.keys(readTimings).length){measured.append(element('p','Detalhes da leitura (não somar ao total; Serviço: já incluído na resposta privada):'));for(const [name,ms] of Object.entries(readTimings))measured.append(element('p',name+': '+(ms/1000).toFixed(2)+' s'))}
   if(preparationTimings&&Object.keys(preparationTimings).length){measured.append(element('p','Detalhes da preparação (já incluídos em Preparação):'));for(const [name,ms] of Object.entries(preparationTimings))measured.append(element('p',name+': '+(ms/1000).toFixed(2)+' s'))}
   if(ocrStartup!==null)measured.append(element('p','Inicialização OCR completa (inclui tempo em paralelo; não somar ao total): '+(ocrStartup/1000).toFixed(2)+' s'));
   if(ocrStartupDetails&&Object.keys(ocrStartupDetails).length){measured.append(element('p','Detalhes da inicialização OCR (não somar ao total):'));for(const [name,ms] of Object.entries(ocrStartupDetails))measured.append(element('p',name+': '+(ms/1000).toFixed(2)+' s'))}
   if(authorizationTimings?.length){const authDetails=element('details');authDetails.append(element('summary','Detalhes das autorizações (já incluídos em Autorizações)'));authorizationTimings.forEach((entry,i)=>{const label=i===0?'Antes da leitura':i===1?'Após a leitura':i===authorizationTimings.length-1?'Antes de entregar o resultado':'Antes da página '+(i);authDetails.append(element('p','Autorização '+(i+1)+' — '+label+': '+(entry.ms/1000).toFixed(2)+' s'));for(const [name,ms] of Object.entries(entry.details))authDetails.append(element('p',name+': '+(ms/1000).toFixed(2)+' s'))});measured.append(authDetails)}
   meta.append(measured);
   const main=Object.entries(timings).filter(([name])=>name!=='Total').sort((a,b)=>b[1]-a[1])[0];
   if(main){const hint=element('button','Maior etapa: '+main[0]+' · '+(main[1]/1000).toFixed(2)+' s — ver tempos');hint.type='button';Object.assign(hint.style,{textAlign:'left',fontSize:'12px',fontWeight:'600',textDecoration:'underline'});hint.addEventListener('click',()=>{meta.open=true;measured.open=true});findings.append(hint)}
  }
  findings.append(meta,details);
  const values=new Map();for(const h of r.hints){if(!values.has(h.label))values.set(h.label,new Set());values.get(h.label).add(h.value)}
  for(const h of r.hints){const item=element('article'),origin=element('details');origin.append(element('summary','Fonte'));origin.append(element('p',(h.source==='pdf_text'?'Texto PDF':'OCR')+' · página '+h.page+' · linha '+h.line+' · confiança da página: '+(h.confidence===null?'não informada':h.confidence.toFixed(1)+'%')));item.append(element('h3',h.label),element('p',h.value),origin);if(values.get(h.label).size>1)item.append(element('p','Valores divergentes — confira as fontes.'));findings.append(item)}
  if(r.documentItems?.length){
   const block=element('section'),heading=element('h3','Itens reconhecidos — confira com o original'),wrap=element('div'),table=element('table'),head=element('thead'),body=element('tbody'),tr=element('tr');
   Object.assign(block.style,{minWidth:'0'});
   Object.assign(wrap.style,{overflowX:'auto',maxWidth:'100%',minWidth:'0'});wrap.tabIndex=0;wrap.setAttribute('aria-label','Tabela de itens — rolagem horizontal se necessária');
   Object.assign(table.style,{borderCollapse:'collapse',width:'100%',minWidth:'360px',fontSize:'12px'});
   table.setAttribute('aria-label','Itens reconhecidos no documento');
   for(const label of ['Produto','Qtd.','Unitário','Total']){const th=element('th',label);th.scope='col';Object.assign(th.style,{padding:'4px',textAlign:'left',borderBottom:'1px solid #94a3b8'});tr.append(th)}
   head.append(tr);
   for(const item of r.documentItems){
    const row=element('tr'),product=element('td'),name=element('p',item.product),origin=element('p','Página '+item.page+(item.rowKind==='text'?' · linhas '+item.row+'–'+item.endLine:' · linha geométrica '+item.row));
    Object.assign(product.style,{padding:'6px 4px',verticalAlign:'top',minWidth:'125px',borderBottom:'1px solid #94a3b833'});Object.assign(name.style,{fontWeight:'600',margin:'0',overflowWrap:'break-word'});Object.assign(origin.style,{fontSize:'10px',opacity:'0.75',margin:'2px 0 0'});
    product.append(name);if(item.code){const code=element('p','Cód. '+item.code);Object.assign(code.style,{fontSize:'11px',margin:'0'});product.append(code)}product.append(origin);row.append(product);
    for(const value of [item.quantity+(item.unit?' '+item.unit:''),item.unitPrice,item.lineTotal]){const td=element('td',value);Object.assign(td.style,{padding:'6px 4px',verticalAlign:'top',whiteSpace:'nowrap',textAlign:'right',fontVariantNumeric:'tabular-nums',borderBottom:'1px solid #94a3b833'});row.append(td)}body.append(row);
   }
   table.append(head,body);wrap.append(table);block.append(heading,wrap,element('p','Valores declarados no PDF. Podem ser encaminhados ao Assistente após conferência explícita; não serão gravados.'));findings.append(block);
  }
  if(r.itemsPartial) findings.append(element('p','Leitura de itens parcial ou ambígua. Confira o documento original.'));
  const reviewed=element('input');reviewed.type='checkbox';reviewed.id='ocr-reviewed';const reviewLabel=element('label');reviewLabel.append(reviewed,document.createTextNode(' Conferi o resultado (somente nesta sessão).'));findings.append(reviewLabel);
  const eligibleReference=!r.hints.length&&!r.documentItems?.length&&r.imageQuality?.status==='text_without_fields'&&Number.isFinite(r.imageQuality.confidence)&&r.imageQuality.confidence>=60&&r.imageQuality.confidence<=100&&!r.imageQuality.paymentSummary;
  const referenceOnly=eligibleReference&&['Pedido','Orçamento'].includes(r.documentKind);
  const manualReference=eligibleReference&&r.documentKind==='Tipo não identificado';
  const purpose=element('select');
  if(manualReference&&typeof onEvidenceChange==='function'){
   const purposeLabel=element('label','Finalidade indicada pelo operador');
   purpose.setAttribute('aria-label','Finalidade indicada pelo operador');
   const empty=element('option','Selecione a finalidade');empty.value='';
   const quote=element('option','Lista para cotação');quote.value='Lista para cotação';purpose.append(empty,quote);
   purposeLabel.append(purpose);const quoteNotice=element('p','');quoteNotice.setAttribute('role','status');findings.append(purposeLabel,element('p','A finalidade não altera o tipo automático nem confirma pedido ou orçamento emitido.'),quoteNotice);purpose.addEventListener('change',()=>{const count=purpose.value==='Lista para cotação'&&typeof config.quoteRowCount==='function'?config.quoteRowCount({...r,operatorPurpose:'Lista para cotação'}):0;quoteNotice.textContent=purpose.value!=='Lista para cotação'?'':count>0?`${count} linhas reconhecidas para cotação. Confira o original antes de encaminhar.`:'Nenhuma linha comercial estruturada disponível; a referência pode ser encaminhada para consulta.';});
  }
   if(typeof onEvidenceChange==='function'&&(r.hints.length||r.documentItems?.length||referenceOnly||manualReference)){
   const use=element('button',(referenceOnly||manualReference)?'Levar referência ao Assistente CRM':'Usar informações no Assistente CRM');use.type='button';use.disabled=true;
   Object.assign(use.style,{width:'100%',padding:'10px',minHeight:'40px',borderRadius:'8px',background:'#2563eb',color:'#fff',fontWeight:'600'});
   let submitting=false;
   const ready=()=>reviewed.checked&&(!manualReference||purpose.value==='Lista para cotação');
   const update=()=>{use.disabled=submitting||!ready();use.style.opacity=use.disabled?'0.6':'1'};
   const changed=()=>{if(handedOff){onEvidenceChange(null);handedOff=false;}update()};
   reviewed.addEventListener('change',changed);purpose.addEventListener('change',changed);update();
   use.addEventListener('click',async()=>{
    if(!ready()||submitting||result!==r||context!==ctx||destroyed)return;
    const id=version;submitting=true;update();
    try{
     const response=await request('/lab/ocr/authorize',ctx,AbortSignal.timeout(8000));
     if(id!==version||result!==r||context!==ctx||destroyed||!findings.contains(use))return;
     if(response.status!==204){clear('Autorização indisponível. Resultado removido.');return}
     if(!ready())return;
     onEvidenceChange(manualReference?{...r,operatorPurpose:'Lista para cotação'}:r);handedOff=true;status.textContent=(referenceOnly||manualReference)?'Referência encaminhada ao Assistente. Confira lá as linhas consultivas disponíveis.':'Informações disponíveis no Assistente CRM nesta sessão.';
    }catch{if(id===version)clear('Autorização indisponível. Resultado removido.')}
    finally{if(id===version){submitting=false;update()}}
   });
   findings.append(use);
  }
 }
 confirm.addEventListener('change',()=>{status.textContent=confirm.checked?'Documento pronto para análise. Clique no botão azul.':'Marque a confirmação para iniciar a análise.';refresh()});
 view.addEventListener('click',async()=>{
  if(!usable()||!confirm.checked||active)return;
  clearInterval(poll);if(result)onEvidenceChange?.(null);handedOff=false;resultClosed=false;result=null;discardPreview();findings.replaceChildren();
  const ctx=context,id=++version,ctl=new AbortController();active=ctl;
  const timer=setTimeout(()=>ctl.abort(),30000);let file,raster,page;
  const current=()=>id===version&&context===ctx&&!ctl.signal.aborted&&!destroyed;
  status.textContent=historical?'Carregando visualização histórica…':'Carregando visualização privada…';refresh();
  try{
   if(!await authorize(ctx,ctl.signal)||!current())throw Error('authorization');
   file=await readPrivate(ctx,ctl.signal);
   if(!current())throw Error('cancelled');
   const limits={bytes:5242880,pagePixels:12000000,chars:20000};
   raster=await rasterize(file.bytes,file.mime,limits,ctl.signal);
   if(!current())throw Error('cancelled');
   page=await raster.page(1,ctl.signal);
   if(!current()||!await authorize(ctx,ctl.signal)||!current())throw Error('authorization');
   const count=raster.pageCount;
   Object.assign(page.image.style,{display:'block',maxWidth:'100%',height:'auto',borderRadius:'4px'});
   page.image.setAttribute('role','img');page.image.setAttribute('aria-label',historical?'Visualização histórica da primeira página':'Visualização privada da primeira página');
   findings.append(element('p','Visualização da primeira página de '+count+'. Nenhuma informação salva.'),page.image);
   preview={page,raster};page=null;raster=null;
   status.textContent='Visualização disponível — primeira página.';
   let checking=false;
   poll=setInterval(async()=>{
    if(checking||id!==version)return;checking=true;
    try{if(!await authorize(ctx,AbortSignal.timeout(8000))&&id===version)clear('Autorização indisponível. Visualização removida.')}
    catch{if(id===version)clear('Autorização indisponível. Visualização removida.')}
    finally{checking=false}
   },10000);
  }catch{if(id===version)clear('Visualização indisponível. Confira o acesso ou tente novamente.')}
  finally{clearTimeout(timer);page?.close();raster?.close();file?.bytes.fill(0);if(id===version){active=null;refresh()}}
 });
 start.addEventListener('click',async()=>{
  if(!usable()||!confirm.checked||active)return;
  clearInterval(poll);if(result)onEvidenceChange?.(null);handedOff=false;resultClosed=false;result=null;discardPreview();findings.replaceChildren();
  const startedAt=performance.now(),ctx=context,id=++version,ctl=new AbortController();active=ctl;status.textContent='Autorizando leitura do documento…';refresh();
  let stage='autorização';timings=null;readTimings=null,preparationTimings=null,ocrStartup=null,ocrStartupDetails=null,authorizationTimings=null;const measures={},readMeasures={},preparationMeasures={},ocrMeasures={},authorizationMeasures=[];let warm,warmOcr=null,warmSignal,ocrStartupMs=null,actualMime=null;
  // Per-operation worker: no image bytes are passed until the existing contract authorizes and validates them.
  const recordOcr=(name,ms)=>{if(['Biblioteca OCR','Carregamento do núcleo WASM','Inicialização WASM','Modelos de idioma','Inicialização da API OCR','Configuração OCR'].includes(name)&&Number.isFinite(ms)&&ms>=0)ocrMeasures[name]=(ocrMeasures[name]??0)+ms};
  const startOcr=signal=>{if(warmOcr||signal.aborted)return;warmSignal=signal;const started=performance.now();warmOcr=createWorker(signal,recordOcr).then(w=>{ocrStartupMs=performance.now()-started;if(signal.aborted)w.terminate();return w});void warmOcr.catch(()=>{});};
  const disposeOcr=()=>{const pending=warmOcr;warmOcr=null;if(pending)void pending.then(w=>w.terminate(),()=>{});};
  elapsed.hidden=false;elapsed.textContent='Tempo decorrido: 0 s';
  progressTick=setInterval(()=>{if(id===version&&!ctl.signal.aborted)elapsed.textContent='Tempo decorrido: '+Math.floor((performance.now()-startedAt)/1000)+' s'},1000);
  const recordRead=(name,ms)=>{if(['Validação da referência','Resposta do armazenamento','Recebimento do corpo','Sessão local','Resposta do serviço privado','Serviço: autenticação','Serviço: validação de escopo','Serviço: autorização do ativo','Serviço: resposta do armazenamento'].includes(name)&&Number.isFinite(ms)&&ms>=0)readMeasures[name]=(readMeasures[name]??0)+ms};
  const recordPreparation=(name,ms)=>{if(['Espera pelo motor PDF','Abertura do PDF','Abertura do PDF (inclui inicialização)'].includes(name)&&Number.isFinite(ms)&&ms>=0)preparationMeasures[name]=(preparationMeasures[name]??0)+ms};
  const measure=async(name,fn)=>{const start=performance.now();try{return await fn()}finally{measures[name]=(measures[name]??0)+performance.now()-start}};
  const progress=(name,message)=>{if(id===version&&!ctl.signal.aborted){stage=name;status.textContent=message}};
  try{
   const r=await reviewPrivateOcr({...ctx,confirmed:true},{labOnly:!pilot,pilotOnly:pilot,enabled:true},{authorize:(_,signal)=>{progress('autorização','Validando acesso ao documento…');return measure('Autorizações',async()=>{const started=performance.now(),details={};const ok=await authorize(ctx,signal,(name,ms)=>{if(['Sessão local','Resposta do serviço privado','Serviço: autenticação','Serviço: validação de escopo'].includes(name)&&Number.isFinite(ms)&&ms>=0)details[name]=ms});if(ok)authorizationMeasures.push({ms:performance.now()-started,details});return ok})},readPrivate:(_,__,signal)=>{progress('leitura',historical?'Carregando anexo histórico…':'Carregando documento privado…');return measure('Leitura do arquivo',()=>{if(config?.imageHint===true&&id===version)startOcr(signal);return readPrivate(ctx,signal,recordRead,mime=>{actualMime=mime;if(signal.aborted||id!==version)return;if(mime==='image/png'||mime==='image/jpeg')startOcr(signal);else disposeOcr();if(mime==='application/pdf'){try{warm=beginPdfPreparation()}catch{/* Use the existing cold path if engine creation fails synchronously. */}}})})},rasterize:async(...args)=>{progress('preparação','Preparando documento para leitura…');const res=await measure('Preparação',()=>rasterize(...args,warm,recordPreparation));return {...res,close:()=>res.close(),page:(...p)=>{progress('rasterização','Preparando imagem da página…');return measure('Rasterização',()=>res.page(...p))},...(typeof res.text==='function'?{text:(...p)=>{progress('extração textual','Extraindo texto do PDF…');return measure('Extração textual',()=>res.text(...p))}}:{}),...(typeof res.textWithItems==='function'?{textWithItems:(...p)=>{progress('extração textual','Extraindo texto e itens do PDF…');return measure('Extração textual',()=>res.textWithItems(...p))}}:{})}},createWorker:async(signal)=>{progress('motor OCR','Carregando motor OCR local…');const w=await measure('Inicialização OCR',()=>warmOcr&&warmSignal===signal&&['image/png','image/jpeg'].includes(actualMime)?warmOcr:createWorker(signal,recordOcr));return {terminate:()=>w.terminate(),recognize:(...args)=>{progress('reconhecimento','Reconhecendo texto…');return measure('Reconhecimento OCR',()=>w.recognize(...args))}}}},ctl.signal);
   if(id!==version||context!==ctx||ctl.signal.aborted)return;
   timings=Object.freeze({...measures,'Total':performance.now()-startedAt});readTimings=Object.freeze({...readMeasures});preparationTimings=Object.freeze({...preparationMeasures});ocrStartup=ocrStartupMs;ocrStartupDetails=Object.freeze({...ocrMeasures});authorizationTimings=authorizationMeasures.map(x=>Object.freeze({ms:x.ms,details:Object.freeze({...x.details})}));result=r;render(r,ctx);status.textContent='Análise concluída em '+Math.max(0,Math.round(timings.Total/1000))+' s — revise as informações.';
   // A definitive denial clears immediately. A transient network failure hides
   // the result and gives one bounded retry, without rerunning OCR or retaining on disk.
   let checking=false,transientSince=0;
   poll=setInterval(async()=>{
    if(checking||id!==version)return;checking=true;
    try{
     const response=await request('/lab/ocr/authorize',ctx,AbortSignal.timeout(8000));
     if(id!==version)return;
     if(response.status===204){
      if(transientSince){transientSince=0;if(!resultClosed)render(r,ctx);status.textContent=resultClosed?'Acesso confirmado; encaminhe novamente se necessário.':'Análise concluída — acesso confirmado novamente.'}
     }else if(response.status>=500||response.status===429){throw Error('temporarily unavailable')}
     else clear('Autorização indisponível. Resultado removido.');
    }catch{
     if(id!==version)return;
     if(transientSince){clear('Autorização indisponível. Resultado removido.');return}
     transientSince=Date.now();handedOff=false;onEvidenceChange?.(null);findings.replaceChildren();status.textContent='Conexão temporariamente indisponível. Resultado oculto até reconfirmar acesso.';
    }finally{checking=false}
   },10000);
  }catch{if(id===version)clear('Análise indisponível na etapa de '+stage+'. Confirme novamente para tentar. Nenhum dado foi salvo.')}
  finally{warm?.dispose();disposeOcr();if(id===version){clearInterval(progressTick);progressTick=undefined;elapsed.hidden=true;elapsed.textContent='';active=null;refresh()}}
 });
 cancel.addEventListener('click',()=>clear('Análise cancelada. Resultado removido.'));
 function hide(){if(!handedOff)clear('Visualização fechada.');}
 close.addEventListener('click',()=>{if(!handedOff){clear('Resultado removido.');return}resultClosed=true;discardPreview();findings.replaceChildren();status.textContent='Visualização fechada. Referência encaminhada permanece na sessão.';refresh()});
 setContext(initialContext);
 if(!enabled)status.textContent='OCR desativado.';
 return {setContext,hide,destroy(){destroyed=true;clear('');root.replaceChildren()}};
}
