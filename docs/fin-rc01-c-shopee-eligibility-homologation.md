# FIN-RC01-C — Critérios de homologação comercial e vencimento (proposta)

**Estado:** candidato técnico, não homologado por Financeiro/Operações. **Não executar SQL candidato nem conectar ao Hub.** O SQL foi isolado em `docs/fin-rc01-c/candidate-financial-writer.sql`; não existe migration RC01-C válida no journal. A numeração 0100 pertence a Operações e o journal oficial já alcançou 0103. Uma futura migration deverá receber número sequencial disponível, após rebase/revisão do journal e autorização específica. Mapa V1.3, RC01-B/C, OPE-CAN01 #1788.

## Fato comercial e autorização
- **Operações:** comprova existência e identidade física/comercial do pedido, loja e número externo; o writer de pedidos Shopee permanece inalterado, inclusive políticas de estoque, separação e F6-K.
- **Financeiro:** aprova constituição da obrigação de recebimento **somente após** documento verificável de venda confirmada e política comercial explícita de cancelamentos, devoluções e pedidos não pagos. A origem de `commercial_obligation_confirmed` **não está homologada**. O JSON fornecido pelo chamador não comprova autenticidade por si só.
- **Status externos** `READY_TO_SHIP`, `paidAt`, Push, despacho e entrega não provam depósito, repasse ou crédito bancário; jamais criar `financial_movements` nesta etapa.
- **Valor:** bruto comercial `orders.total_value` somente quando confirmado com evidência de preço, descontos e frete aplicáveis. Taxas e líquido de repasse são etapa RC01-D; divergências seguem para exceção.
- **Cancelamento/estorno:** bloquear admissão em caso de estado incompatível e revisar estados adicionais antes de ativação. Não reabrir recebível cancelado.

## Vencimento
- O campo `financial_entries.due_date` é obrigatório no banco oficial.
- **Não homologado:** prazo de repasse Shopee, data prevista de liquidação, data de crédito e política de feriados. Não usar `order_date`, `paidAt` ou `created_at` como vencimento por conveniência.
- O candidato exige `p_due_date` informado pelo Financeiro, mas **a verificação da política de vencimento ainda é externa**. Não ativar automaticamente até fonte e regra homologadas.
- A data de corte `2026-12-19T00:00:00Z` é uma barreira técnica provisória, não a data comercial homologada de início da nova jornada.

## Proteções e testes obrigatórios
1. Novo pedido Hub elegível, conta vendedora canônica, valor positivo em centavos, vencimento com evidência.
2. Replay idempotente: mesmo pedido retorna o mesmo recebível; execução concorrente gera no máximo um.
3. Ausência de evidência, JSON incompleto, `NULL`, loja divergente, vencimento ausente, valor divergente: bloqueio.
4. Pedido histórico e FIN14 cancelado: zero alterações.
5. Nenhum movimento bancário, repasse, estoque, CRM ou produção alterado.
6. Testar permissões com perfil autorizado, não autorizado, `anon` e `service_role` segundo política homologada.
7. Auditoria e trilha documental do aprovador e da evidência, sem depender de afirmação arbitrária do payload.

## Gates
**G1:** Financeiro e Operações aprovam semântica e origem verificável da obrigação comercial.
**G2:** Financeiro aprova fonte/regra do vencimento e data de corte.
**G3:** revisar autenticação/escopo da função SECURITY DEFINER e persistência de evidência antes de liberar.
**G4:** testes reais TESTES MT, atualmente indisponíveis por banco pausado.
**G5:** revisão PR, autorização explícita para merge/migration/publicação.

Nenhum gate pode ser inferido como aprovado pela simples criação de código ou execução de testes estáticos.

## Decisão do proprietário — vencimento automático (19/12/2026)
**Homologada a modalidade de cálculo:** o vencimento será obtido automaticamente de informação verificável da Shopee, sem digitação pelo Financeiro. Não foi homologado nenhum número fixo de dias. A integração atual `shopee-order-writer.mjs` persiste `order_date`, mas não demonstra persistir previsão de repasse. A implementação deve capturar a data prevista de liberação/repasse quando disponibilizada pela fonte Shopee, registrar a proveniência e derivar `financial_entries.due_date` dessa data. `paidAt`, `order_date`, `created_at` e evento logístico não são substitutos. A ausência de previsão não autoriza criar vencimento fictício; requer obter informação adicional da fonte. A data de crédito efetivo pertence à conciliação posterior, sem lançamento de caixa no RC01-C.

## Homologação executiva — D+21 (19/12/2026)
O proprietário homologou **21 dias corridos a contar do primeiro registro do pedido no Painel Central** como previsão gerencial conservadora de recebimento. O prazo não é garantia nem limite contratual da Shopee; recebimentos podem ocorrer antes ou depois. O writer calcula o vencimento de `orders.created_at` em calendário `America/Sao_Paulo`, sem parâmetro manual de data. A conciliação posterior registra o crédito efetivo e mede antecipação/atraso sem reiniciar o prazo na sincronização. Não criar caixa nem liquidação no RC01-C. Este critério substitui a proposta anterior de depender de previsão de repasse da API.
