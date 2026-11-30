# CRM U4-B — Arquitetura de armazenamento privado e acesso autorizado V1.0

**Estado:** PROPOSTA TÉCNICA PARA HOMOLOGAÇÃO — não implantada.
**Data:** 30/11/2026. **Autoridade:** proprietário, ordem para preparar arquitetura sem prejudicar o bucket transversal media.
**Mapa pai:** CRM UX Real V1, U4-B. **Dependências:** SECURITY-P0, identidade/autorização de backend, PR #1331 (integrada), PR #1332 (leitura local, validação separada). UAT-05 diferida.
**Proibição:** este documento não concede permissões, não autoriza DDL/DML em produção, não altera bucket, webhook, Meta, senders, leitores, writer cadastral ou arquivos existentes.

## 1. Necessidade, resultado esperado e prova inicial

Necessidade: consultar documentos reais de clientes de forma autorizada, sem inferir conteúdo de URLs públicas nem afetar consumidores de outros módulos. Resultado esperado: vínculo inequívoco mensagem/conversa/contato/objeto, acesso negado por padrão, proveniência e limites de leitura, preservação de envio/recepção/histórico existentes, trilha de migração e reversão.

Consultas somente de metadados do Core em 30/11/2026 (projeto 1720a410-34cd-4410-995c-8c92c7edf16b):
- storage.buckets: media public=true, file_size_limit=null, allowed_mime_types=null; order-documents public=false; crm-documents-private não retornado.
- pg_policies em storage.objects: quatro políticas para bucket_id='media', SELECT, INSERT, UPDATE e DELETE com roles={public}, sem condição por identidade.
- service_conversations: SELECT/INSERT/UPDATE TO authenticated com condição true; service_messages SELECT TO authenticated USING true.
- Colunas observadas: app_users.auth_user_id, id, is_active, role; service_conversations.assigned_to, contact_id, id, channel, status; service_messages.id, conversation_id, media_url, message_type, media_mime_type, sender, direction, external_message_id.
- Nenhuma leitura de objetos, mensagens, URL de cliente, identidade individual, senha ou segredo. Não foram testados acessos anônimos reais; a prova é da configuração, não de incidente.

## 2. Fontes e impacto transversal

Revisão de referência: 81aa432dee7e81db87c3d3eb8f047833c3c88ea9. Conferir novamente por diferença antes de implementação.

| Fonte oficial | Achado e restrição |
|---|---|
| [SECURITY-P0](../security/SECURITY-P0-authentication-authorization.md) | Autenticação não é autorização; role operacional de app_users não constitui autoridade. Não inventar mandato por conversa. |
| supabase/migrations/20251212234415_8dc47bf3-4dce-4757-b106-00096988c61a.sql | Criação de media público, policies amplas e media_urls em tasks/nodes. |
| src/components/crm/ContactChatPanel.tsx | Upload em media, URL pública e renderização direta dos anexos; preservar comportamento fora do piloto. |
| supabase/functions/whatsapp-meta-webhook/index.ts | Inbound baixa mídia e grava em media, publica media_url; separar novo sink e não duplicar mensagem. |
| supabase/functions/instagram-meta-webhook/index.ts | Registra URL do provedor; não assumir que a URL representa objeto próprio nem que é acessível permanentemente. |
| supabase/functions/whatsapp-send/index.ts | Recebe media_url e envia via provedor; substituir para escopo privado somente após contrato de envio. |
| src/components/crm/WhatsAppAttachments.tsx | Upload em media, URL assinada de sete dias com fallback público e possível link no texto; revisar sem alterar comportamento de campanhas no piloto. |
| src/components/crm/ContactProfileMediaImport.tsx | Importação de mídia de perfil; não confundir avatar com documento. |
| src/components/digital/{IdeaEditor,MediaEditor,MediaLibrary,PlatformsManager,VariationEditor}.tsx | Consumidores de media; não alterar bucket nem suas policies. |
| src/components/financial/{AvatarCropEditor,ContactFormDialog}.tsx, src/components/ProductGallery.tsx, src/pages/CapturaCentral.tsx | Consumidores de media; preservar leitura, publicação e escrita. |
| supabase/migrations/20260914093000_order_documents_private_storage.sql | Referência de bucket privado, metadados e compatibilidade legada; policies authenticated isoladas por bucket NÃO atendem autorização por contato. Não reutilizar order-documents. |
| supabase/migrations/20260803162851_0f054b7d-df67-4509-a0d6-7b50a41cf3cb.sql | assigned_to aponta app_users.id; atribuição operacional não é grant de segurança. |

Busca textual no Lovable por from('media'), getPublicUrl( e media_filename/mime/caption. Inventário de consumidores é mínimo comprovado, não exaustivo para URLs já persistidas, integrações externas ou aliases dinâmicos. Regressão e inventário adicional são portões.

Referências externas consultadas: [Supabase buckets](https://supabase.com/docs/guides/storage/buckets/fundamentals), [Storage access control](https://supabase.com/docs/guides/storage/security/access-control), [changelog](https://supabase.com/changelog.md). Bucket privado e RLS são necessários mas insuficientes sem autorização de dado.

## 3. Arquitetura candidata (não congelada)

Separar mídia de publicação (media existente) de documentos CRM que contêm dados de clientes. Novo bucket exclusivo candidato crm-documents-private, public=false; piloto PDF/TXT somente; limite inicial 5 MiB para alinhar U4-B. MIME permitido application/pdf e text/plain, validação real de bytes e tamanho no serviço; limites e formatos posteriores sob mudança aprovada. Não modificar media, order-documents ou outros buckets. Sem fallback público para documento já privado.

Identidade: manter service_messages como fonte da mensagem, service_conversations como relação com contato. Um registro de metadados privado por anexo, candidato crm_document_assets, FK para message_id; conversation_id/contact_id derivados e validados no servidor (não aceitar vínculo escolhido pelo browser). Um identificador opaco para objeto; storage_bucket/path únicos; provider/media ref canônica quando existente; content SHA-256 calculado no servidor, tamanho, MIME verificado, estado, versionamento, timestamps; dedupe idempotente por identidade do anexo e versão. Não deduplicar por hash entre contatos (evitar correlação). Caminho opaco sem nome, CPF, telefone ou nome de contato. Arquivos imutáveis, substituição gera nova versão. Não expor path ou URL legada ao cliente fora do resolver. Metadados mínimos por finalidade, sem extrato integral, sem arquivos no log. Explicitar retenção, exclusão e base autorizada antes de produção.

### 3.1 Autoridade e ameaças

Não há prova de autoridade granular CRM homologada nesta inspeção. Autenticar JWT real, rejeitar anônimo, usuário inativo, vínculo ausente e revogado; app_users.auth_user_id pode auxiliar a vincular identidade, mas role e assigned_to não concedem acesso. Gate P1: Núcleo/SECURITY-P0 e proprietário aprovam predicado canônico backend de acesso por contato/conversa e finalidade read/ingest/send/migrate/retire, revogável, com vínculo Auth comprovado, e regras de compartilhamento/admin. Não criar novo login, grant ou papel por chat. Nenhuma concessão padrão para authenticated, nem para dono de um path informado pelo cliente.

Proposta deny-by-default: tabelas de metadados sem grants amplos e RLS explícita; schema interno não exposto para segredos/auditoria. Bucket sem políticas amplas; acesso mediado por serviço validado. Preferir SECURITY INVOKER e escopo autorizado; se um writer técnico precisar de privilégio elevado, limitar a serviço autenticado do backend, validar identidade/autorização e vínculo antes de qualquer operação; nunca expor service role ao browser. Não confundir usuário da plataforma Lovable com JWT do operador. Nenhuma SECURITY DEFINER pública sem revisão de grants. O endpoint consulta registro por id opaco, deriva relação no servidor, nega com resposta genérica, não aceita URL/path/arbitrary contact id como autorização. Auditar ação, ator, id opaco, motivo e timestamp (sem conteúdo). Revogar no backend; acesso de leitura preferencial por stream autenticado com cache-control no-store; URL assinada de curtíssimo prazo (proposta 60s) apenas se necessário, tratada como credencial bearer até expiração; não persistir, não logar, não inserir em mensagem. Não prometer revogação instantânea de URL já emitida. Validar SSRF/redirect, origem e limites; só aceitar canal oficial/provider id, não URL arbitrária da conversa.

### 3.2 Fluxos

Inbound Meta: webhook com verificação de assinatura e identidade de instância/canal/contato existente; usar referência do provedor autorizada e bytes limitados. Preservar receipt e dedupe oficial de external_message_id. Novo arquivo primeiro em estado pendente/quarentena; validar conteúdo, MIME, tamanho, hash e associação; confirmar por reconsulta e promover pronto somente após vínculo canônico persistido. Falha mantém mensagem e estado erro/pendente, sem inventar sucesso, sem voltar a media público. Idempotência e compensação de objetos órfãos com reconciliação, não apagar arquivo referenciado. Instagram: investigar contrato oficial de obtenção de mídia antes de incluir; URLs externas permanecem não verificadas.

Outbound: separar documentos privados de mídia de campanha/publicação. No piloto não mudar envio. Em gate posterior, usar mecanismo oficial de upload de mídia ao provedor e referência media id, se comprovado; alternativamente entrega por mecanismo restrito compatível revisado (não link público permanente). Revalidar Meta/consentimento/opt-out e autorização de envio existentes. Nunca anexar signed URL no texto da conversa ou transformar leitura em envio. Regressão de WhatsApp, Instagram, campanhas, anexos e falha de provedor; não enviar mensagens reais como teste.

Read/interpret: usuário seleciona anexo vinculado, backend autoriza novamente e resolve só registro pronto; verificação de hash/tamanho/formato e fonte; stream com limite e cancelamento. Reutilizar leitor PDF/TXT existente em PR #1332 depois de CI e prova browser. Sem OCR ou IA externa, sem converter documento em declaração do titular, sem gravação de campos por interpretação. Mostrar fonte mensagem/página/linha e limite. Guardar somente resultado volátil, limpar ao trocar contato/fechar. PDF escaneado permanece não extraído. Uma confirmação humana não substitui permissão backend.

## 4. Mapa incremental e portões

| Gate | Entrega | Critério para avançar |
|---|---|---|
| P0 (este documento) | mapa, evidências, fronteiras, riscos | revisão Camada Mestre; sem produção |
| P1 | contrato de autorização e identidade por contato/conversa | decisão soberana do proprietário/Núcleo, matriz de papéis e finalidades, negar anônimo/outro contato/revogado; especificar retenção e canal |
| P2 | infraestrutura descartável, schema/bucket/endpoint protótipo | storage privado, RLS deny-by-default, teste de acesso direto e com JWT reais sintéticos; sem acesso ao Core produtivo |
| P3 | adaptadores inbound privados e leitor, flag desligada | fixtures de webhook assinadas, dedupe, limites, falha, vínculo, ausência de URL pública e nenhuma escrita paralela; regressões de media |
| P4 | piloto controlado de novos anexos, aprovação separada | plano e autorização de aplicação/deploy; operador autorizado e anexo sintético ou legítimo explicitamente autorizado, readback e contraprova; sem envio real automático |
| P5 | inventário legado e migração por diferença | primeiro relatório agregado sem conteúdo; classificar objetos e todas as referências, decidir escopo; dry-run sem escrita; autorização específica de cópia e retirada |
| P6 | outbound controlado, expansão de formatos e fechamento | contrato do provedor e retenção homologados, provas de operação; sem OCR/IA externa até avaliação própria; UAT e Núcleo com evidência real |

### 4.1 Migração histórica (P5)

Não mover/apagar objetos por prefixo. Inventariar referência mensagem -> objeto, outras referências (inclui tasks/nodes, campanhas, links e consumidores externos), duplicatas, ausentes, URLs externas e conflitos; não ler URLs externas automaticamente. Manifesto por item com id opaco, status, vínculo, destino, hash/tamanho após autorização, versão e tentativa. Passos idempotentes: identificar -> copiar via API Storage (não manipular binário por SQL) -> verificar bytes -> publicar ponteiro privado com CAS e trilha -> verificar leitor -> retirar fonte pública apenas quando exclusividade e autorização de exclusão comprovadas. Cópia privada não elimina exposição original. Se compartilhado ou impossível comprovar exclusividade, preservar original, marcar risco pendente e reportar ao proprietário (não certificar privacidade integral). Nunca duplicar mensagem, alterar data/autor ou inventar hash. Cache e URLs antigas podem continuar acessíveis; provar retirada quando aplicável, não prometer revogação retroativa. Nenhuma exclusão global.

Rollback: flag desliga novo fluxo antes de ativação; leitores entendem estados antigos/novos de forma explícita; objetos privados já criados permanecem privados (sem rollback para publicação pública). Em falha de leitura, marcar indisponível e preservar vínculo/histórico; recuperar do backup autorizado privado, não de fallback público. Migração interrompível, lotes pequenos, checkpoints por versão, reconciliar órfãos e repetição. Rollback técnico de schema apenas com backup, nenhuma perda e decisão específica; nunca DROP destrutivo por conveniência.

## 5. Matriz de aceitação e contraprovas

Testar em ambiente descartável com arquivos fictícios, usuário autorizado, outro contato, usuário autenticado sem permissão, revogado, anônimo e tentativa de path/ID forjado; negar leitura/listagem/upload/update/delete diretos não autorizados; objeto público não deve existir para novos arquivos; claims editáveis não concedem acesso; vínculo inconsistente, reatribuição de atendimento e revogação bloqueiam. Verificar upload fora do MIME/tamanho, PDF inválido, TXT binário, timeout, hash divergente, erro parcial, duplicação webhook, retries, órfão, mudança concorrente e retenção. Testar leitura real PDF textual/TXT e negativa em escaneado. Provar que usuários dos módulos Digital, Financeiro, Produtos, Captura Central e fluxos CRM não documentais mantêm o comportamento autorizado de media, com fixtures e regressões; verificar que policies e bucket media permanecem iguais. Testar canais sem disparo real, preservação da tarefa única, consentimento/opt-out e escritor cadastral. Nenhum resultado técnico equivale a UAT humana.

Métricas sem conteúdo: novos documentos privados prontos/pendentes/erros, negativas por motivo, tentativas duplicadas, órfãos, latência e limite, contagem de referências legadas por status; não incluir valores fiscais/identificadores pessoais nem URLs. Aceite de segurança: zero acesso não autorizado nos cenários testados, zero fallback público, zero alteração no bucket media e seus consumidores fora de escopo. Não homologar sem contraprova.

## 6. Checkpoint e próxima ação

P0 preparado em proposta. Sem DDL, DML, upload, download, publicação de Edge Function, concessão ou alteração de configuração. PR #1332 é independente: sua aprovação técnica permite somente leitura local consultiva, não acesso automático ao bucket público. Próximo gate P1: submeter contrato de autorização à Camada Mestre/Núcleo/SECURITY-P0 e obter decisão expressa sobre autoridade backend por contato, finalidades, retenção e execução isolada de P2. Não gravar no Núcleo por SQL ad hoc; eventual registro por procedimento governado autorizado. Não marcar UAT-05 concluída.


## 7. Decisão posterior do proprietário — ADIADA (30/11/2026)

Ordem expressa: não executar agora; manter documentada para posterior e continuar as frentes restantes do CRM. P0 permanece como patrimônio documental **proposto, não homologado**; P1–P6 ficam **DIFERIDOS, fora da fila ativa**, sem prazo presumido. Acesso automático a anexos originais, migração de objetos, alterações de permissões, novos buckets, OCR e expansão dependente da arquitetura ficam suspensos. Preservar leitura local PDF/TXT já integrada pela PR #1332 (`112c4284b4bffe0759a6dc2c7d8299183111411f`), seus limites e UAT diferida. Não declarar risco sanado, nem usar URLs públicas como substituto. Retomada futura exclusivamente por decisão expressa da Camada Mestre, reconciliando SECURITY-P0 e as evidências atuais. Não bloquear evolução comercial independente. Nenhuma alteração produtiva nesta decisão.


## 8. Reativação posterior pelo proprietário — 30/11/2026

Ordem expressa: retomar armazenamento privado e OCR dependente. Seção 7 permanece histórica; P1–P6 voltam à fila ativa sob os gates originais. P0 recuperado, não reconstruído. [Contrato P1 de autorização e OCR V1.0](./CRM_U4B_P1_CONTRATO_AUTORIZACAO_DOCUMENTOS_OCR_V1_0_PROPOSTA.md) preparado como proposta; sem grants, alteração de bucket ou execução produtiva. Digital, CA15 e UAT geral permanecem diferidos. P2 depende da decisão competente sobre P1; retenção e piloto produtivo têm gates próprios.
