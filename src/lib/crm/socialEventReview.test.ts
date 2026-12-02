import { getCrmSocialEventReviewHint, getCrmSocialContextReviewHint, getCrmQueuePreviewReviewHint } from './socialEventReview';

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
