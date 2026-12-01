# NUC-CO — CO06 colaboração interespecialidades V1.0 candidata
Data: 01/12/2026. Autoridade: [decisão #1037/7314925205](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1037#issuecomment-7314925205). Complemento incremental ao mapa NUC-CO V0.1; CO05 homologada preservada. CO07 não iniciada.
## Resultado esperado e aceite
Especialista identifica necessidade real, registra proposta pelo Chat normal com frente de origem e destino, contexto mínimo e expectativa. Gestor consulta, autoriza encaminhamento ou recusa com motivo. Destinatário recebe ordem CO05 vinculada, executa apenas consulta autorizada e retorna pelo escritor existente. Solicitante recupera retorno pelo Core sem repasse manual do conteúdo. Gestor vê o ciclo correlacionado na aba Colaborações. Aceite depende de ciclo real, prova visual e decisão humana; laboratório não equivale à homologação.
## Identidade e autoridade
Frentes M3 exatas (UUID e código), raízes existentes e frentes não concluídas. Papel funcional declarado, não identidade individual JWT, mandato ou autorização delegada. É permitido SAU-DIETA → SAU-F24 e inverso; ambas compartilham raiz SAU mas têm destinatários diferentes. Uma ordem aberta por módulo continua sendo o limite CO05; não fingir concorrência entre especialidades nem separação completa de fichas FM/ASS1. Uma solicitação ativa por par ordenado; resultado/cancelamento/recusa libera nova proposta, não reabre a anterior. Não criar nova frente para encaminhar mera consulta.
## SOLICITAR
Comando conceitual: SOLICITE COLABORAÇÃO AO NÚCLEO — [ORIGEM] → [DESTINO].
Reconciliar GitHub/main, Lovable projeto 1720a410-34cd-4410-995c-8c92c7edf16b e workspace owner, contrato e implantação, fonte real e vigente que sustenta a necessidade, escopo consultivo; não deduzir necessidade a partir de mero acesso. Sem dados pessoais, clientes, credenciais ou informações de saúde, sem operações de domínio, código, produção ou ampliação de acesso. A proposta não concede autorização. Fonte de contexto é referência verificável a decisão oficial (URL canônica issuecomment); não afirmar que a string por si só prova autoridade.
Escritor privado:
`nucleo_u06f_private.register_co_collaboration(p_request uuid,p_source uuid,p_source_code text,p_target uuid,p_target_code text,p_title text,p_instruction text,p_expected text,p_priority text,p_reference text)`.
Confirmar origem/destino por leitura M3, usar UUID de request estável, dez argumentos explícitos, não usar DML avulso. Confirme readback de public.nucleo_collaboration_requests por id, payload e origem administrativo_lovable. Replay exato devolve registro existente; divergência ou par ativo exige reconciliação, sem duplicação. Não executar missão por registrar proposta.
## AUTORIZAR
Núcleo → Coordenação → Colaborações, gestor autenticado nucleo_manage. Verificar proposta, autorizar e encaminhar ou recusar. Aprovação cria uma ordem CO05 com collaboration_id e id iguais ao UUID da proposta, destino e conteúdo idênticos; trigger valida alvos e vigência e trava proposta para serializar recusa. Índices existentes limitam uma ordem aberta por módulo; se ocupado, aguardar. Recusa tem motivo, data e auth.uid real; sem exclusão ou revisão de conteúdo. Estado da colaboração deriva da proposta/ordem, não há segunda fila nem status duplicado. Cancelamento continua na aba Ordens. A emissão autenticada da ordem é a autorização consultiva efetiva.
## EXECUTAR
Para colaboração, comando com código **exato da frente destinatária**, não apenas módulo: EXECUTE A PRÓXIMA ORDEM DO NÚCLEO — [FRENTE DESTINO].
Consultar public.nucleo_coordination_orders JOIN public.nucleo_collaboration_requests ON collaboration_id=id JOIN frentes/raízes M3. Restringir pelo código exato de destino, estado disponibilizada, proposta não recusada e emissor com nucleo_manage ativo; verificar origem, destino, fronteiras de autoridade, conteúdo e necessidade ainda vigente. Zero: informar e parar. Mais de um ou ambiguidade: parar. Se recebido comando módulo (ORD1 V1 anterior), só usar para ordens sem colaboração; se encontrar colaboração, exigir frente exata. Não substituir autoridade por nome de conversa. Não executar efeitos externos, nem afirmar execução autônoma.
Retorno pelo escritor CO05 existente register_co_return com UUID da ordem, código do módulo raiz e UUID da frente destinatária (não a origem), request estável, resultado/evidências/residual, entregue ou bloqueada. Antes de escrever conferir vigência e emissor. Se origem encerrou, reconciliar antes de prosseguir. Persistência e idempotência por readback. Não alterar M3 ou aceites. 
## RECUPERAR
RECUPERE OS RETORNOS DE COLABORAÇÃO DO NÚCLEO — [FRENTE ORIGEM].
Consultar somente o recorte da frente de origem, com correlação explícita:
```sql
SELECT c.id,src.code AS origem,dst.code AS destino,c.title,c.expected_result,
 o.id AS ordem,o.status,o.result,o.evidence,o.residual,o.terminal_origin,o.return_request
FROM public.nucleo_collaboration_requests c
JOIN public.nucleo_development_workstreams src ON src.id=c.source_front_id
JOIN public.nucleo_development_workstreams dst ON dst.id=c.target_front_id
JOIN public.nucleo_coordination_orders o ON o.collaboration_id=c.id
WHERE src.code='SAU-DIETA' AND o.status IN ('entregue','bloqueada')
ORDER BY o.terminal_at DESC;
```
Substituir somente código explicitamente autorizado e conferir identidade. Recuperação consultiva, não repete ordem, não cria aceite nem checkpoint automaticamente. Se sem retornos, informar. Consulta não prova autoria individual ou que a resposta foi incorporada à engenharia.
## Segurança e regressões
RLS reutiliza capacidade nucleo_manage existente; sem grants a anon/service_role; escritor privado sem EXECUTE a papéis de app, security invoker. Origem administrativa verdadeira; gestor autenticado decide. Administrador postgres é canal privilegiado e não identidade individual. Nenhum código de domínio modificado. Mantém CO05 homologada (ordens comuns collaboration_id nulo; mesmo escritor, índice de módulo, regras de estado, UI e piloto legado). CI descartável prova proposta, rejeição, aprovação exata, retorno correlacionado, roteamento entre duas frentes do mesmo módulo, replay e M3 intacto. Prova produtiva requer solicitação legítima em chat independente, autorização UI, retorno e recuperação pela origem. CO07 futura.
