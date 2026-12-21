# OPE-CAN01 E03 — Referência de aquisição e conversão aproximada

Base: `main` no commit `b14d4e9c`, confronto E02 na PR #1853 e mapa #1788. As PRs #1789 e #1790 já ligaram B2/B3 e Custos e Margens ao resolvedor compartilhado; não há um segundo resolvedor.

## Lacuna comprovada

Um cenário sintético com a mesma estrutura de PC-00029/35 (caixa com fator declarado aproximado, 880 un) retornava R$ 144,56 ÷ 880 como aquisição direta por unidade, mesmo com `presentation_snapshot.is_approximate=true`. A compra recebida sem faturamento foi rejeitada no controle.

A política existente agora exclui da aquisição direta os snapshots explicitamente aproximados. Isso permite consultar uma referência anterior elegível da mesma identidade/unidade ou seguir o fallback que cada tela já oferecia, sem atribuir zero. O registro da compra e os snapshots legados não são reescritos. A ausência do marcador não é prova de contagem física. A caixa lacrada em `cx` continua elegível na própria identidade; a conversão de caixa no B1 continua disponível como **estimativa de custo padrão**, nunca como consumo físico ou custo realizado.

## Cobertura e limites

- O snapshot é lido pelos consumidores do resolvedor: B1, B2/B3, Custos e Margens (já lia), prévia de insumos do Alfajor, evidências de preparação/métricas, evidência industrial e cobertura de estoque.
- Reposição negociada/consultas por fornecedor e quantidades abertas do MRP continuam sendo projeções diferentes. Não se muda a seleção por status, variante, unidade, corte ou conflito.
- Sem migration, escrita produtiva, precificação cadastral, alteração de estoque, regra de liquidação ou novo cálculo de custos. As evidências consultivas podem perder cobertura de uma compra marcada aproximada; isto não altera registros históricos.
- Ainda falta comprovar o efeito no Painel publicado e quantificar as fontes no ambiente oficial. Confirmação de recibo por linha é uma questão distinta: verificar o alcance dos estados de compra/recebimento e comprovar divergência antes de alterar a política. E05 segue pendente da primeira fabricação excepcional legítima.

Regressões adicionadas: aproximação isolada, fallback para aquisição anterior, compra ainda sem faturamento, caixa na própria unidade e preservação da estimativa rotulada no B1.
