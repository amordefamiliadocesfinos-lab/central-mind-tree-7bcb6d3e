# CRM — Checkpoint U4-B e reconciliação CRM↔Digital (30/11/2026)
**Estado:** consolidação técnica e investigação consultiva, não homologação. **Autoridade:** proprietário determinou adiar arquitetura privada e continuar frentes restantes. Preservar mapa congelado, UAT diferida, tarefa única, Resultados e contratos.

## 1. Delta U4-B comprovado em GitHub

| PR | Merge | Entrega |
|---|---|---|
| #1321 | 012adf3f7d9d7385718200a954cf9ff0735c1ccc | Quatro campos adicionais: 18 campos |
| #1325 | 5434fe0382c62eb730285287b149d64a725e8ecb | CPF/CNPJ assistido, 19 campos |
| #1329 | 02bb4d5e2f3456003a5f58c9b4725e7b90c583c9 | Sete categorias de declarações comerciais, notes vazio, 20 campos |
| #1331 | 81aa432dee7e81db87c3d3eb8f047833c3c88ea9 | Inventário de anexos por metadados, sem inferir conteúdo |
| #1332 | 112c4284b4bffe0759a6dc2c7d8299183111411f | Leitura consultiva local PDF/TXT, sem persistência |
| #1333 | 5a37ddcbac1c29d2246aa7691ca98432d5519fc7 | Arquitetura privada P0 proposta, com adiamento expresso |

PRs técnicas integradas após CI; PR #1333 somente documento, sem workflow acionado. Lovable informou ready, is_published=true, revisão 5a37ddcbac1c29d2246aa7691ca98432d5519fc7 idêntica à main; não prova bundle servido ou UAT. U4-B residual entregue tecnicamente no recorte conservador; não afirmar cobertura semântica geral, titularidade fiscal externa ou leitura integral de PDF. O [mapa privado](./CRM_U4B_ARQUITETURA_ARMAZENAMENTO_PRIVADO_V1_0_PROPOSTA_2026-11-30.md) seção 7 preserva P1–P6 diferidos, OCR e leitura automática original suspensos. Risco público não sanado. Manter UAT-01…16 e CRM-VID-01…18 sem baixa automática.

## 2. Retomada da ação transversal vigente
Projeção U06 canônica CRM, SELECT, 30/11/2026 21:32:05 UTC, root_count=1, access_mode=consulta_engenharia_conector_administrativo, authority=consultivo_nao_homologado. Raiz CRM f07bb967-788a-45eb-bce7-242581d74cd4, frente CRM-UX02 1dd253ad-0e64-4bfe-8b93-c20872daacc1, FM03/08/09/10 sem faltas ou conflitos, três AC01 propostas. Ação vigente da raiz e frente: reconciliar método comercial, identidade e atribuição das campanhas com Digital, sem atendimento/disparo de teste. CRM-UX02 permanece em_validacao; operador independente/CA15 adiado. Não inventar mandato, não promover documentação ou preencher resultados vazios por inferência.

## 3. Diagnóstico de identidade e atribuição (somente leitura)
Fonte técnica: src/lib/crm/campaignContext.ts, campaignSalesIO.ts, src/hooks/useCrmCampaigns.ts, src/components/dashboard/CampaignResults.tsx, schema e FKs do Core. Dois domínios distintos:
- Digital: digital_ideas.id, contacts.campaign_idea_id FK digital_ideas. Dashboard seleciona ideias por tipo campanha OU objetivo contendo campanha/lead/vender; filtra status ativos. Conta contatos vinculados e todos pedidos não cancelados desses contatos sem janela causal/recipient/inbound. Rótulos atuais “Leads gerados”, “Vendas”, “Top campanhas por retorno” não distinguem associação de causalidade; erros das consultas e limite de paginação também não são explicitamente tratados nesse componente. Não atribuir venda por contato associado.
- CRM: crm_campaigns.id, crm_campaign_recipients.campaign_id e contact_id FKs; contexto de resposta usa janela de 72 h e margem de ambiguidade de 30 min; campaignSalesIO exige recipient enviado, inbound, conversa/contato, Pedido existente e evento de origem rastreada, não causalidade. Nenhum FK de crm_campaigns para digital_ideas observado; não equiparar UUID, título ou texto nem inferir ligação por contato.

Contagens agregadas consultadas em 30/11 (sem nomes, contatos individualizados, mensagens, conteúdo ou URLs):
| Indicador | Quantidade |
|---|---:|
| Ideias explicitamente do tipo campanha | 4 |
| Candidatas Digital por tipo OU objetivo (todos status) | 53 |
| Candidatas ativas segundo Dashboard | 44 |
| Campanhas CRM | 6 |
| Destinatários CRM | 2169 |
| Sent | 51 |
| Pending | 1999 |
| Excluded | 90 |
| Skipped | 28 |
| Failed | 1 |
| Contatos com campaign_idea_id preenchido | 0 |
| UUID de campanha coincidente nos dois conjuntos consultados | 0 |
| Contatos de recipients também vinculados a ideia Digital | 0 |
| Eventos contact_history cujo event_code contém campaign | 0 |
| Eventos crm_campaign_order_link | 0 |

Corte agregado não prova ausência de vendas, entregas ou campanhas reais; sent é estado registrado, não confirmação independente do provedor. 44 candidatos ativos não significam 44 campanhas homologadas. Nenhum disparo, atendimento, criação de vínculo, venda ou alteração do Core. Não reconciliar o destinatário failed sem autorização e evidência do contrato F0-D.

## 4. Próximo delta candidato (independente de armazenamento)
Reconciliar com Especialista Digital o vocabulário e a autoridade de identidade: ideia/estratégia Digital vs campanha/execução CRM vs destinatário vs resposta vs origem rastreada de Pedido vs causalidade não demonstrada. Definir relação explícita por decisão competente, sem duplicar campanhas ou criar campos por inferência. Candidato de baixo impacto: corrigir apresentação de indicadores no Dashboard para rotular contatos/pedidos associados (não “gerados”/retorno causal), explicitar indisponibilidade e truncamento sem mostrar zero falso; preservar dados e navegação. Revisar com Digital antes de editar consumidor transversal. Só propor vínculo persistente se método e identidade forem aprovados. Nenhum teste produtivo. Fila UAT diferida e armazenamento privado não bloqueiam este trabalho. 

## 5. Continuidade e Núcleo
Esta consolidação é fonte versionada para revisão FM-09/FM-10 e contribuição AC-01 proposta, preservando históricos. O Core permanece inalterado nesta rodada; eventual alimentação U06-F deve seguir seu escritor oficial e decisão verificável, sem SQL avulso de conteúdo. Não dar baixa funcional no CRM-UX02 nem preencher resultado humano por engenharia.


## 6. Decisão posterior do proprietário — CRM↔Digital DIFERIDA (30/11/2026)

Ordem expressa: pular a reconciliação da identidade das campanhas, pois o módulo Digital não está operável no momento (estado informado pelo proprietário, não contraprova técnica). Retirar da fila ativa a reconciliação CRM↔Digital e os deltas de indicadores/atribuição que dependem desse vínculo. Preservar integralmente o diagnóstico da seção 3, sem criar vínculos, reclassificar campanhas, alterar indicadores transversais ou enviar mensagens. Retomar somente quando o proprietário liberar o Digital e houver reconciliação das fontes atuais. Não confundir adiamento com conclusão. UAT continua diferida; armazenamento privado permanece adiado. Próxima atividade independente: consolidar o patrimônio técnico CRM no Núcleo pelo procedimento U06-F, com autoridade verificável, sem promover propostas ou dar baixa funcional; demais deltas CRM somente por lacuna técnica concreta e autorização do mapa.
