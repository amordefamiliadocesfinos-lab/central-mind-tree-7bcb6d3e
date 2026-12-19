# OPE-CAN01 E05.1 — Seleção flexível de insumos: investigação e contrato do piloto

**Estado:** proposta técnica de primeira fase, sem alteração de execução, estoque ou banco. **Autoridade:** proprietário, 19/12/2026. **Canal:** GitHub First; não usar Lovable Builder. **Mapa:** issue #1788.

## Achados comprovados no banco oficial (somente leitura)

- A BOM de **ambas** as variantes de Alfajor 60 g ainda aponta 22 g de **DOCE CREMOSO IVOTI** (`d913f0f2-4893-4985-9976-fcd9119a57b1`). O proprietário informa uso atual de **DOCE DE LEITE ÁUREA** (`22669320-7e45-401f-aaa0-79522490ff23`), produto distinto.
- Ivoti: PC-00065, recebida/faturada, R$ 84,90 por 9.800 g. Áurea: PC-00072, recebida/faturada, R$ 81,90 por 9.800 g. Não inferir que a compra Áurea deva substituir a identidade Ivoti automaticamente.
- Há estruturas pré-existentes: `product_components` (BOM), `product_batch_recipes` e `product_batch_recipe_items` (receitas por batelada), `production_facts` e `production_fact_consumptions` (consumo real com `component_id`, `variant_id`, `quantity_consumed`, `unit_snapshot`), `inventory` e `inventory_movements`, `supply_groups` e `supply_group_product_links`.
- **`supply_group_product_links` tem zero registros** na consulta de 19/12: não assumir grupos de substituição homologados.
- `production_fact_consumptions` já contém 609 registros e `product_batch_recipe_items` 421: preservar integrações e históricos existentes.
- Não foi identificada nesta primeira inspeção uma entidade canônica de lote de insumo com validade, saldo por lote e vínculo de custo da compra. Não inventar FEFO comprovado sem investigar fontes e schema completos.
- O componente `ProductCostMarginIntelligenceDialog.tsx` já resolve `!is_manufactured` por `acquisitionReference` da identidade produto/variante/unidade, sem BOM. Preservar essa via para revenda direta.
- B1 do Alfajor já usa `b1PackConversion` para PC-00074, 880 biscoitos por caixa; não alterar essa regra.

## Contrato funcional da evolução global

1. **Papel funcional da receita:** ex. recheio doce de leite, com quantidade/unidade prevista. **Alternativas:** identidades distintas de produtos/variantes explicitamente aprovadas; fornecedor diferente para o mesmo produto não implica identidade diferente.
2. **Sugestão não é consumo:** sugerir entre alternativas com estoque utilizável; quando validade confiável por lote existir, FEFO (vence antes); sem validade, FIFO por entrada conhecida; se não houver dados suficientes, indicar “ordem não verificável” e não simular precisão.
3. **Escolha livre:** gestor/operador pode substituir a sugestão e registrar duas ou mais alternativas na mesma produção, inclusive repartição da mesma função da receita, com quantidades explícitas. Advertências claras para estoque insuficiente, unidades incompatíveis ou materiais vencidos/bloqueados; nunca consumir silenciosamente.
4. **Custo padrão:** por identidade selecionada, última compra elegível recebida/faturada e conversão compatível, usando o motor B1/industrialEvidence existente. **Custo realizado:** soma de quantidades efetivamente consumidas × custo da fonte rastreável; quando só houver referência de última compra, rotular como estimativa, nunca como custo real de lote.
5. **Auditoria:** preservar BOM, data, autor, produto/variante, quantidade e origem do custo; mudança do padrão atual não reescreve fatos anteriores. Nenhuma baixa automática de estoque na primeira fase.
6. **Revenda sem fabricação:** aquisição direta por produto/variante/unidade e apresentação de compra, sem exigir BOM ou grupo substituto.

## Implementação mínima em etapas e gates

**Gate A — investigação (este documento):** mapear tabelas, serviços, telas, regras de autorização, movimentação e vínculo com lotes. Sem alterações de dados.

**Gate B — protótipo consultivo:** reutilizar cadastros de grupos de fornecimento somente após verificar sua semântica e permissões; criar função pura de sugestão e rateio de consumo misto; exibir custo padrão estimado, sem escrita de produção/estoque. Testes: Ivoti/Áurea 22g; mistura; identidade sem equivalência; sem saldo; empate; unidades distintas; ausência de validade; compra não faturada; corte temporal.

**Gate C — registro operacional:** integrar à jornada canônica de produção `production_facts` / `production_fact_consumptions`, com controle de idempotência e autorização; respeitar correções/reversões e a estratégia já existente de estoque. Só com aprovação de esquema e prova em ambiente controlado.

**Gate D — homologação:** comprovar na UI as duas variantes do Alfajor e uma produção mista, custo de referência vs realizado, sem alteração de histórico; confirmar que a revenda direta segue funcionando. Não mergear/publicar automaticamente.

## Limites de escopo

Não criar motor paralelo, não atribuir marcas por última compra, não alterar a BOM atual para Áurea sem seleção/vigência, não inventar saldo por lote ou data de validade, não misturar caixa lacrada com unidades físicas, não estender a outros produtos fabricados antes da homologação. Depois do piloto, priorizar matérias-primas e itens revendidos sem fabricação.
