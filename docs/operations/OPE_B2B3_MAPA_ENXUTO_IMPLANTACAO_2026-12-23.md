# OPE — B2/B3 | Mapa mínimo de implantação e critérios de eficiência V1.0 — 23/12/2026

**Direção:** proprietário. **Registro de trabalho:** issue #1788. **Fonte das regras declaradas:** matriz XLSX V1.1, 36 grupos de apresentação (33 informados, 3 pendentes), confirmada em 23/12. **Modo:** GitHub First, sem Builder, sem criar motor/cadastro paralelo; não publicar ou implantar custos sem contraprova.

## 1. Diagnóstico técnico confirmado

- Tabelas existentes: `commercial_presentations`, `economic_cost_configurations`, `economic_cost_configuration_components`, `order_preparation_observations`; apuração compartilhada `useEconomicB2B3`, `buildConfiguredBlockComponents`, `acquisitionReference` e `composeEconomicResult`. Observação física já permite correção por nova revisão via RPC `record_order_preparation_observation`.
- Banco oficial: 369 apresentações comerciais ativas, 4 configurações B2 ativas, 2 B3 ativas e 5 observações físicas no recorte consultado. B2 configurado para Alfajor H18 + rótulo/sem adicional; **não é a nova regra A02 de somente 1 rótulo**, portanto não alterar o perfil H18 existente nem selecioná-lo automaticamente.
- Cobertura de pedidos: 213/1418 linhas de `order_items` tinham `commercial_presentation_id` em recorte global. Nas linhas dos pedidos criados em **22 e 23/12**, 0/37 continham esse ID; amostras têm material/quantidade física, mas ausência de apresentação comercial. Não inferir kit/embalagem a partir de contagem física ou sabor, particularmente em pedidos com múltiplas linhas.
- `separationEconomicScope` somente homologa cenário de 1 item com apresentação explícita ou 1 grupo completo de kit; mais de um grupo não tem composição econômica conjunta automática. Deve permanecer parcial em vez de repetir B3 por linha.
- Catálogo de materiais confirmou: caixas 24×16×8, 25×25×16, 30×30×20; H18; cartela de 30; envelope 20×30; saco PP 18×30; A4; rótulos por determinadas variantes; fita adesiva frágil `un`; tinta preta `l`. Não pressupor rótulo correto para todas as famílias: confirmar identidade.
- Fita: usuário informou 1,5–4 **metros**, mas cadastro `un` sem preço de compra elegível. Tinta: até **R$0,03 por impressão** apenas referência estimada, nunca 0,03 litro ou custo de aquisição comprovado. Material faltante fica pendente, não custo zero.
- `record_order_preparation_observation` tem ACL autenticado no banco, mas a função exige **Administrador** no corpo; não ampliar permissão como efeito colateral de cadastro B2/B3.

## 2. Escolha de arquitetura — menor superfície possível

**A. B2** continua por **apresentação vendida** (`I-A`), preservando B1 e kit canônico. A02 (Bandeja 18) tem **somente rótulo 1un** como padrão informado; bandeja H18 é seleção opcional/condicional por exigência/retirada, não padrão obrigatório.

**B. B3** é o **custo incremental por pedido e volumes físicos**, com linhas de materiais realmente necessários (`I-P`, `I-V`) e tempo quando conhecido. Perfil por apresentação é apenas **sugestão preliminar**, jamais repetição de uma caixa inteira por cada item de um pedido misto. No pedido, consolidar proposta e editar quantidades finais.

**C. Entrega real**: `envio` vs `retirada física pelo cliente` é contexto operacional independente do canal Shopee/ML/venda direta. Não inferir retirada física da expressão externa "retirada pelo comprador" sem prova. Perfil padrão para envio se aplica a Shopee, Mercado Livre e venda direta com transportadora; retirada permite rótulo/bandeja conforme opção e retira materiais de frete quando não usados. Nunca travar o operador por não usar o padrão.

**D. Custo**: compra canônica elegível, depois fonte cadastral devidamente identificada quando permitida; estimativas segregadas de fato físico/caixa, inclusive tinta até R$0,03 por impressão. Não inventar preço de fita nem converter metros em fração de rolo sem comprimento confirmado. Deduplicar B1/B2/B3, impedir contagem dupla de mão de obra em B8.

**E. Uma fonte de configuração**: continuar usando `economic_cost_configurations` e `economic_cost_configuration_components` para regras aprovadas, e `order_preparation_observations` para o realizado; a planilha V1.1 é **documento de entrada e validação**, não novo motor em produção. Não criar novas tabelas, editor independente, módulo de materiais, RLS, RPC, trigger nem migrations sem demonstrar necessidade.

## 3. Mapa de execução mínimo — três entregas, sem retrabalho

| Ordem | Entrega enxuta | Definição de pronto | Dependência |
|---|---|---|---|
| 1 | **Ajustar somente a seleção das configurações B3 existentes por apresentação**: aproveitar campo `commercial_presentation_id` que já existe; conservar fallback genérico e não vincular composição simples ao kit composto indevido. | Regressão prova seleção exata, fallback genérico, kit isolado, variantes isoladas. Sem nova tela/tabela/schema. | Nenhuma |
| 2 | **Amarrar fontes ao catálogo e validar entrada de pedidos**: códigos A01–P07 e suas variantes/IDs comerciais; rejeitar mapeamento ambíguo de rótulo e inferência de apresentação; prioridade na **origem de pedidos novos**, não migrar histórico em massa. | Cada piloto tem identidade canônica exata ou estado pendente explícito; 0 duplicação entre B1/B2/B3. | Matriz V1.1 / catálogos existentes |
| 3 | **Cadastrar regras mínimas comprovadas e conferir a jornada real**: começar A01/A02, T02, G11; sugerir por modalidade e permitir edição real na tela existente. Expandir por grupo de quantidade quando houver correspondência inequívoca, sem 166 cópias de regras para todos os mixes Du Porto. | Prévia correta, correção simples, registros por revisão preservados; comprovado com pedido real, inclusive misto e retirada. | 1, 2, fontes físicas de fita/rotulagem |

**Não incluir agora:** painel gerencial de embalagens, motor B2/B3 próprio, importador universal de planilhas, atualização automática de custos históricos, valuation do estoque, novos bloqueios, dashboards de KPI, gravação fictícia de produções/pedidos, cadastro B2/B3 para 166 combinações repetidas de Du Porto sem desenho de reuso.

## 4. Pendências preservadas

- A05 / T05 / T10: B2 e B3 não informados.
- G03/G04/G05/G08/G10: embalagem externa não informada; não deduzir ausência física.
- Rótulos das famílias não representadas pelo `RÓTULO PARA BANDEJA` atual: identificar item real em catálogo antes de parametrizar.
- Fita: confirmar comprimento real por rolo e custo elegível; permitir estimativa consultiva sem simular consumo de `un` quando fonte é `m`.
- Tinta: manter `R$0,03/impressão` como valor **estimado até**, não registrar 0,03 `l`. Só estimar a quantidade de impressões quando evidenciada.
- Apresentações em pedidos recentes: encontrar a origem canônica no fluxo de criação/mapping; não construir reconciliador genérico sem necessidade demonstrada.
- Operador: considerar gravação de observações por perfil apenas após verificar rota/ACL atual; não alterar autorização nesta fase.

## 5. Gatilhos de liberação

1. **Código**: testes específicos + TS/build verde, revisão GitHub da alteração mínima.
2. **Banco**: não requer migration para seleção por `commercial_presentation_id`; nenhum dado alterado na primeira entrega.
3. **Piloto**: sugestão deve estar correta no envio de apresentação única e editar sem efeitos colaterais. Se kit/misto não comprovado, mostrar pendente, não aplicar automático.
4. **Homologação**: fabricação, estoque, financeiro, mídia e custo histórico intocados. Publicação não deve ser confundida com prova de uso real.

**Ação aprovada como mínima:** implementar apenas a entrega 1 (reconhecimento de B3 especificamente vinculada à apresentação existente, sem nova tela), validar regressão e registrar. As entregas 2 e 3 dependem de confrontar identidade de origem e material; nenhuma importação cega de 33 perfis.
