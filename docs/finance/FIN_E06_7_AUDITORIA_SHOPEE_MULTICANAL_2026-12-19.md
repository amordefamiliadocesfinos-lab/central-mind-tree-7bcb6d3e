# FIN / OPE E06.7 — Contraprova de valores Shopee e contrato econômico multicanal (diagnóstico V1)
**Data da leitura:** 19/12/2026 | **Ambiente:** Painel Central oficial, Lovable `1720a410-34cd-4410-995c-8c92c7edf16b` | **Natureza:** somente leitura, sem homologação de preço/tarifa.

## 1. Escopo aprovado
Investigar pedido real Shopee → valor comercial da API × Core × itens → ajustes comerciais e tarifas → repasse líquido comprovado → custos B1–B9 → previsão versus realizado. Generalizar as interfaces para Mercado Livre, venda direta e futuros canais sem criar motor econômico, importador de pedidos ou livro financeiro paralelos.

**Fronteiras:** Operações é fonte da identidade de pedidos, SKUs, apresentação e quantidade física; Financeiro é fonte das tarifas, repasses, recebíveis, liquidação e créditos; Motor Econômico B1–B9 combina os fatos sem reescrever sua origem. Não confundir subtotal, valor bruto do pedido, valor líquido previsto e crédito bancário; não imputar zero a campo ausente. Respeitar OPE-CAN01 #1788 e a atribuição MP-F02 do mapa financeiro #1825. Não tocar na pendência administrativa Drizzle 0104/0105 e na 0106.

## 2. Evidência reproduzida no Core (corte 19/12/2026)
- **270** pedidos `orders.channel='shopee'` e `sale_origin='shopee_open_platform'`, cada um com detalhe bruto `/api/v2/order/get_order_detail`.
- **266** possuem `orders.total_value` preenchido: para esses, valor total do Core = `total_amount` do último detalhe bruto; a soma normalizada dos itens do Core = soma de `model_quantity_purchased * model_discounted_price` da API. **4** pedidos têm `orders.total_value IS NULL`; não são vendas de valor zero. O pedido `261128FEAJV8YK`, um desses quatro, apresenta subtotal no Core zerado e subtotal da API de R$29,99; os outros 3 possuem item API mas preço agregado do Core ausente.
- Entre os **266** com total preenchido, **155** têm diferença entre subtotal dos itens e total final da venda (84 com total maior e 71 menor), com variação de -R$46,44 a +R$36,01. A diferença não é, por si só, tarifa: os snapshots de `get_order_detail` contêm `total_amount`, preço original/discounted dos itens e status, mas não discriminam todos os componentes financeiros necessários. **111** coincidem exatamente.
- **523** linhas em `order_items` destes pedidos: `commercial_quantity`, `commercial_conversion_factor` e `commercial_presentation_id` estão ausentes em todas as 523 linhas; já o catálogo de `marketplace_product_mappings` contém multiplicadores físicos. **83** pedidos possuem alguma `order_items.quantity >= 100` e campo `commercial_quantity` ausente. Não tratar quantidades físicas como quantidade de transações/itens vendidos na política de tarifa.
- Exemplo `261220BHHVBJVE` (Shopee Adão): API `model_quantity_purchased=1`, `model_discounted_price=25.99`, `total_amount=25.99`; Core `order_items.quantity=1000`, `unit_price=0.02599`, `orders.total_value=25.99`. Ambos os lados somam R$25,99. A base unitária de tarifa é comercial, e a base de consumo pode ser física.
- Último estado Shopee de **2** pedidos é `CANCELLED` enquanto `orders.status='pendente'`: `261219A728R68P` e `2611112Y5F6M0A`. Outros 3 pedidos têm `TO_RETURN`. Esses estados exigem tratamento de exceção para resultado e recebível, sem alterar os pedidos neste diagnóstico.
- `marketplace_raw_snapshots`: **81.946** registros consultados, somente `get_order_detail`, `get_order_list` e `get_shop_info`; **nenhum** endpoint financeiro de escrow/payment/fees. `marketplace_settlement_orders`: **3** vínculos, todos atribuídos ao **Mercado Livre** (não fornecem evidência de repasse Shopee).
- `economic_rule_versions`: **3** regras Shopee com `status='active'`, mas `effective_to=2026-10-02`, **0 vigentes para 19/12/2026**. Todas têm parâmetros históricos de comissão, transação, serviço, TSI e faixas; não aplicar a dezembro sem nova evidência válida.
- `price_params`: somente 1 parâmetro ativo vinculado a Shopee, sem loja específica, `platform_fee_pct=0`, `payment_fee_pct=0`, `packaging_cost=0`, `shipping_cost=0`, `target_margin_pct=0.20`; esse cadastro não prova tarifa nula.
- `economic_prediction_snapshots=0` e `economic_prediction_reconciliations=0` ao corte da investigação.
- `marketplace_product_mappings`: **1.699** Shopee e **2** Mercado Livre; existem `price_channels` para Shopee, Mercado Livre, Loja Própria, CASA DE DAVI, Amazon e Magalu.

## 3. Código reaproveitável
- `src/lib/economic-engine/index.ts` exporta `domain`, `composer`, blocos, `channelAdapter`, `shopeeAdapter`, `snapshot` e `generalReconciliation`.
- `src/lib/economic-engine/shopeeAdapter.ts`: prevê `commissionPct`, `transactionPct`, `servicePct`, bandas TSI, Ads, afiliado, benefícios/encargos e preço de recuperação; componentes B5 são `SIMULATED`, não equivalem ao extrato de crédito real.
- `src/lib/economic-engine/channelAdapter.ts`: já define chaves `shopee | mercado_livre`, mas somente um adaptador especializado Shopee foi confirmado nesta auditoria.
- `services/integration-hub/src/shopee-order-writer.mjs` limita o writer aos fatos operacionais. Não introduzir cálculo econômico nem movimentos financeiros no Hub.
- `src/lib/economic-engine/generalReconciliation.ts` classifica comparação por bloco como `validated`, `partial` ou `inconclusive`. Reutilizar, sem segunda reconciliação concorrente.

## 4. Contrato universal proposto (proposta, NÃO implantado)
**Identidade:** `order_id`, `channel`, `channel_account_id`, `external_order_id`, `currency`, data da venda, estado da plataforma, `snapshot_id/hash` e vigência/regra.
**Comercial:** `commercial_quantity`, preço original e com desconto por item/anúncio, `presentation`, unidade física, multiplicador com procedência, `api_order_total`, `core_order_total`, `item_subtotal`, `unexplained_order_adjustment` (não nomear a diferença sem evidência).
**Financeiro B4/B5/B6:** taxas e descontos discriminados com fonte, `estimated_net_receivable`, `observed_platform_net`, `bank_credit` como estados e eventos distintos. `unknown` não é `0`; `not_applicable` também é distinto de `unknown`.
**Custos:** B1–B3 de aquisição/produção/apresentação, B5 específico de marketplace, demais blocos quando comprovados; B8/B9 não duplicar nos componentes. Regra versionada por canal/loja/período e modalidade; não copiar taxas Shopee para venda direta.
**Resultado:** comparações de fatos por bloco no `generalReconciliation`, persistir somente onde contrato operacional/financeiro já permitir, sem gerar novo pedido, obrigação, liquidação ou baixa.

## 5. Sequência executiva sem duplicação
1. **OPE E06.7 / identidade comercial:** classificar os 4 pedidos sem total e documentar a fonte original; auditar as 155 diferenças entre subtotal e total e provar a conversão de apresentações (casos 1↔1000 e kits). Sem correção em massa.
2. **FIN MP-F02 / evidência de repasse:** verificar autorização do aplicativo Shopee Open Platform à API financeira; buscar dados de taxas/escrow por pedido em fonte autorizada e versionada. Até obter evidência, `repasse líquido` = **não comprovado**. Não supor percentual de comissão atual.
3. **FIN + OPE / regras B5:** criar/revisar versão específica por período/loja e modalidade somente após confirmar fonte e autorização; bloquear automaticamente regra fora de vigência. Adaptação dentro do motor existente.
4. **OPE E05/E06 + FIN:** compor custos elegíveis B1–B9 para um pedido-piloto, preservando fonte/unidade, e comparar simulação × fato por bloco no módulo existente.
5. **Universalização:** repetir contrato em Mercado Livre, venda direta, loja própria e demais canais. Base financeira por canal; campos universais; `not_applicable` para tarifa inexistente na venda direta.

## 6. Critérios para aceite (ainda pendentes)
- Pedido piloto com identidade e valores API/Core verificáveis, itens comerciais/físicos sem multiplicação indevida e ajuste monetário explicado ou explicitamente pendente.
- Regra B5 escolhida por loja + data efetiva; nenhuma regra vencida apresentada como vigente.
- Repasse líquido rotulado `previsto` quando simulado e `observado` somente com documento/API financeira; crédito bancário separado.
- Custos B1–B9 com trilha de origem e lacunas explícitas, sem zero artificial.
- Nenhuma nova baixa, recebível, pedido ou movimento gerado pelo Motor Econômico.

**Estado:** auditoria estrutural concluída; classificação específica dos ajustes, acesso aos endpoints financeiros, regra dezembro e apuração econômica ainda pendentes. Este documento não é homologação operacional nem autorização de alteração de banco.
