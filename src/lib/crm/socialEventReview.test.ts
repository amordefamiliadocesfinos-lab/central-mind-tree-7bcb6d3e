import { getCrmSocialEventReviewHint, getCrmSocialContextReviewHint, getCrmQueuePreviewReviewHint, getCrmSelectedContextReviewHint } from './socialEventReview';

function check(value: unknown, message: string) {
  if (!value) throw new Error('CRM F3 evento social: ' + message);
}
check(getCrmSocialEventReviewHint({ direction: 'inbound', message_type: 'sticker' })?.includes('figurinha'), 'figurinha inbound deve orientar revisão');
check(getCrmSocialEventReviewHint({ direction: 'inbound', message_type: 'reaction' })?.includes('reação'), 'reação inbound deve orientar revisão');
check(getCrmSocialEventReviewHint({ direction: 'inbound', message_type: 'text' }) === null, 'texto não recebe aviso social');
check(getCrmSocialEventReviewHint({ direction: 'outbound', message_type: 'sticker' }) === null, 'figurinha enviada não altera aviso');
check(getCrmSocialEventReviewHint(null) === null, 'sem evento não inventar alerta');

check(getCrmSocialContextReviewHint([
  {direction:'inbound',message_type:'sticker'},
  {direction:'inbound',message_type:'text'},
  {direction:'outbound',message_type:'text'},
])?.includes('mensagem anterior de outro tipo'), 'figurinha após texto inbound não é somente social');
check(getCrmSocialContextReviewHint([
  {direction:'inbound',message_type:'reaction'},
  {direction:'inbound',message_type:'sticker'},
  {direction:'outbound',message_type:'text'},
])?.includes('mensagens recebidas examinadas'), 'apenas sociais orienta revisão sem concluir');
check(getCrmSocialContextReviewHint([
  {direction:'inbound',message_type:'reaction'},
  {direction:'outbound',message_type:'text'},
  {direction:'inbound',message_type:'text'},
])?.includes('mensagens recebidas examinadas'), 'texto antes de nosso outbound não pertence à pendência atual');
check(getCrmSocialContextReviewHint([
  {direction:'inbound',message_type:'text'},
  {direction:'inbound',message_type:'sticker'},
]) === null, 'texto mais recente não é aviso social');
check(getCrmSocialContextReviewHint([]) === null, 'sem mensagem não cria pendência');

check(getCrmSocialContextReviewHint([{direction:'inbound',message_type:'unsupported'}])?.includes('canal oficial'),
  'entrada não suportada exige inspeção do canal, sem inferir resposta');
check(getCrmSocialContextReviewHint([{direction:'inbound',message_type:'system'}])?.includes('prioridade continua ativa'),
  'evento de sistema não pode desaparecer da fila automaticamente');
check(getCrmSocialContextReviewHint([{direction:'outbound',message_type:'unsupported'}]) === null,
  'mensagem não suportada enviada não deve criar revisão inbound');
check(getCrmSocialContextReviewHint([{direction:'inbound',message_type:'audio'}]) === null,
  'áudio recebido permanece em fluxo normal, não tratar como não suportado');

const inboundAt = '2026-12-02T19:00:00Z';
const previewInput = { needsReply: true, lastInboundAt: inboundAt, lastMessageAt: inboundAt, lastOutboundAt: '2026-12-02T18:00:00Z' };
const hint = (preview: string) => getCrmQueuePreviewReviewHint({ ...previewInput, preview });
check(hint('[Figurinha]')?.includes('mensagens anteriores'), 'R03: figurinha não dispensa contexto comercial anterior');
check(hint('😊🙏')?.includes('Possível interação social'), 'R03: emoji isolado é somente sinal');
check(hint('Obrigado! Quero 120 trufas 😊') === null, 'R03: mensagem comercial com emoji mantém fluxo normal');
check(hint('Obrigada!')?.includes('Possível interação social'), 'R03: encerramento curto exige revisão');
check(hint('Resposta automática: recebemos seu pedido')?.includes('conferir contexto e obrigação'), 'R03: resposta automática não encerra obrigação');
check(hint('Ganhe dinheiro https://example.invalid')?.includes('Possível spam'), 'R03: sinal explícito de spam');
check(hint('É um assunto pessoal')?.includes('Possível assunto pessoal'), 'R03: assunto pessoal explicitamente mencionado');
check(hint('Oi, gostaria de falar com você') === null && hint('') === null, 'R03: ambiguidade não inventa motivo');
check(getCrmQueuePreviewReviewHint({ ...previewInput, preview: '😊', lastOutboundAt: inboundAt }) === null, 'R03: direção ambígua não recebe rótulo');
check(getCrmQueuePreviewReviewHint({ ...previewInput, preview: '😊', lastMessageAt: null }) === null, 'R03: sem tempo verificável não presumir inbound');
check(getCrmQueuePreviewReviewHint({ ...previewInput, preview: '😊', needsReply: false }) === null, 'R03: não abrir pendência nova');

 // RR03: full message may have the URL beyond the stored preview.
const longOffer = 'Ganhe até R$ 350 por dia com tarefas. ' + 'Confira as informações antes de participar. '.repeat(4) + 'https://example.invalid/offer';
check(!longOffer.slice(0,100).includes('https://'), 'RR03: fixture truncates URL');
check(hint(longOffer.slice(0,100))?.includes('Possível oferta de ganho'), 'RR03: truncated preview asks for full text, does not confirm spam');
check(getCrmSocialContextReviewHint([{direction:'inbound',message_type:'text',content:longOffer}])?.includes('Possível spam'), 'RR03: full text recovers signal absent in preview');
check(hint('Ganhe R$ 350 por dia https://example.invalid')?.includes('Possível spam'), 'RR03: amount following currency symbol');
check(getCrmSocialContextReviewHint([{direction:'inbound',message_type:'text',content:'Preciso comprar 70 alfajores, veja https://example.invalid/catalogo'}]) === null, 'RR03: legitimate commercial link alone is not spam');
check(getCrmSocialContextReviewHint([{direction:'inbound',message_type:'text',content:'Quero saber como ganhar dinheiro'},{direction:'inbound',message_type:'text',content:'Catálogo https://example.invalid'}]) === null, 'RR03: do not merge unrelated link and gain phrase');
check(getCrmSocialContextReviewHint([{direction:'inbound',message_type:'text',content:'Quero comprar 70 alfajores'},{direction:'outbound',message_type:'text'},{direction:'inbound',message_type:'text',content:longOffer}]) === null, 'RR03: older answered signal is outside pending block');
check(getCrmSocialContextReviewHint([{direction:'inbound',message_type:'sticker'},{direction:'inbound',message_type:'text',content:longOffer}])?.includes('Possível spam'), 'RR03: recent sticker does not hide prior signal');
check(getCrmSocialContextReviewHint([{direction:'inbound',message_type:'audio',content:longOffer}]) === null, 'RR03: media not interpreted as text');
check(getCrmSocialContextReviewHint([{direction:'inbound',message_type:'text',content:'Resposta automática: recebemos seu pedido'}])?.includes('conferir contexto e obrigação'), 'RR03: explicit automatic response in full text');
check(getCrmSocialContextReviewHint([{direction:'inbound',message_type:'text',content:'Preciso falar de um assunto pessoal'}])?.includes('Possível assunto pessoal'), 'RR03: explicit personal context only');
check(getCrmSocialContextReviewHint([{direction:'inbound',message_type:'text',content:'Bom dia'}]) === null, 'RR03: no fabricated signal from ordinary text');
check(getCrmSocialContextReviewHint([{direction:'outbound',message_type:'text',content:longOffer}]) === null, 'RR03: own outbound not classified');

 // S3 R02: confirmação curta observada na operação, sem confundir saudação com encerramento.
check(hint('Ok')?.includes('Possível interação social'), 'R02: confirmação curta pede revisão');
check(hint('ta bom')?.includes('Possível interação social') && hint('Tá bom!')?.includes('Possível interação social'), 'R02: confirmação com ou sem acento pede revisão');
check(hint('Tá bom, quero 120 trufas') === null, 'R02: confirmação seguida de demanda comercial não é sinal social isolado');
check(hint('Bom dia') === null && hint('Boa noite') === null && hint('Boa tarde') === null, 'R02: saudação inicial não é encerramento presumido');

check(getCrmSocialContextReviewHint([{direction:'inbound',message_type:'text',content:'Tá bom!'}])?.includes('confirmação curta'), 'R05: leitura integral mantém confirmação curta');
check(getCrmSocialContextReviewHint([{direction:'inbound',message_type:'text',content:'Ok'},{direction:'inbound',message_type:'text',content:'Quero 120 trufas'}])?.includes('solicitação anterior'), 'R05: confirmação não apaga demanda pendente');
check(getCrmSocialContextReviewHint([{direction:'inbound',message_type:'text',content:'Ok, quero 120 trufas'}])===null, 'R05: demanda na própria mensagem não é confirmação isolada');
check(getCrmSelectedContextReviewHint([{direction:'inbound',message_type:'text',content:'Ok'}],false)===null, 'R05: não cria obrigação de resposta');

import { isCrmIrrelevantAfterExclusion, getCrmProviderEventPresentation } from './socialEventReview';
const boundaryClean='2026-08-27T10:00:00Z', latestClean='2026-08-27T11:00:00Z';
const cleanMsg={direction:'inbound',message_type:'text',content:'Obrigado!',created_at:latestClean};
check(isCrmIrrelevantAfterExclusion([cleanMsg],latestClean,boundaryClean),'CLEAN-01 agradecimento completo');
check(!isCrmIrrelevantAfterExclusion([{...cleanMsg,content:'Obrigado, quero 120 trufas'}],latestClean,boundaryClean),'CLEAN-01 pedido');
check(!isCrmIrrelevantAfterExclusion([{...cleanMsg,message_type:'unsupported'}],latestClean,boundaryClean),'CLEAN-01 desconhecido');
check(!isCrmIrrelevantAfterExclusion([cleanMsg,{...cleanMsg,content:'Quero orçamento'}],latestClean,boundaryClean),'CLEAN-01 demanda anterior');
check(!isCrmIrrelevantAfterExclusion([cleanMsg], '2026-08-27T12:00:00Z',boundaryClean),'CLEAN-01 leitura incompleta');
check(getCrmProviderEventPresentation('edit','Mensagem não suportada')?.body===null,'CLEAN-02 não inventa edição');
check(getCrmProviderEventPresentation('order','Quero 10 caixas')?.body==='Quero 10 caixas','CLEAN-02 pedido preservado');
check(getCrmProviderEventPresentation('text','Olá')===null,'CLEAN-02 texto intacto');

check(isCrmIrrelevantAfterExclusion([{...cleanMsg,content:'Resposta automática: recebemos sua mensagem.'}],latestClean,boundaryClean),'CLEAN-01 aviso automático literal');
check(isCrmIrrelevantAfterExclusion([{...cleanMsg,content:'Ganhe dinheiro https://example.invalid'}],latestClean,boundaryClean),'CLEAN-01 sinal forte de spam');
check(!isCrmIrrelevantAfterExclusion([{...cleanMsg,content:'Ganhe dinheiro https://example.invalid. Preciso de orçamento'}],latestClean,boundaryClean),'CLEAN-01 sinal comercial prevalece');
check(!isCrmIrrelevantAfterExclusion(Array(51).fill(cleanMsg),latestClean,boundaryClean),'CLEAN-01 leitura limitada não oculta');
