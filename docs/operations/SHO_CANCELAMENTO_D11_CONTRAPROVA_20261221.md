# SHO / Priscila — contraprova real de 21/12/2026

## Recuperação documental
Consulta oficial do Core após o ajuste de mapping `item_id=22994996281,model_id=0`:
- `26121993FC1HHP`: `orders` presente, `shopee_cycle_orders.state=complete`, `last_code=d11_label_available`, 1 `order_documents.shipping_label`.
- `261221F4E4RE45`: `orders` presente, `shopee_cycle_orders.state=complete`, `last_code=d11_label_available`, 1 `order_documents.shipping_label` (rechecagem em 21/12/2026 14:11 UTC).
- Produto/variante canônicos preservados, sem recriar pedido/estoque.

## Piloto de cancelamento
`261221EWS2YHDB` tem último detalhe oficial `CANCELLED`. Em Core, após regularização pontual:
- `orders.status=cancelado`, `operational_status=cancelled`;
- `order_separation.separation_status=todo`, registro mantido e excluído do fluxo por `isSeparationEligible`;
- nenhum movimento de estoque;
- previsão financeira `fin_rc01_c_shopee_new_order` de R$ 52,98 preservada em `financial_entries.lifecycle_status=cancelled`, `value_paid=0`.

## Homologação candidata da função de cancelamento
A SQL candidata `SHO_CANCELAMENTO_AUTOMATICO_D11_CANDIDATO_20261221.sql` foi criada e validada em transação `BEGIN; ... ROLLBACK` contra esquema oficial.
Em simulação transacional *reversível* sobre o caso já cancelado, as asserções PL/pgSQL passaram:
1. Reexposição de terminal `CANCELLED` com pedido `todo` e recebível aberto: `orders.cancelled` + `financial_entries.cancelled`.
2. Nenhum movimento de estoque adicionado e nenhuma duplicação de recebível na repetição do estado terminal.
3. Recebível com `value_paid=1`: bloqueada a mutação automática do pedido/recebível.
4. Pedido `operational_status=finalized`: não cancelado.

Pós-ROLLBACK: `trigger_count=0`, pedido real permaneceu `cancelled`, previsão permaneceu cancelada, estoque sem movimentos. **Nada implantado em produção**, mesmo após o teste.

## Pendências antes de publicar
- Simular concorrência D11 × separação/finalização; caso `SHIPPED` / `TO_CONFIRM_RECEIVE`, impressão já realizada, múltiplos recebíveis, ausência de Core.
- Confirmar integração com trilha de migrações Drizzle / revisão do ponto de acoplamento (trigger no `shopee_cycle_orders`) e aprovação do Especialista Financeiro único para a atualização do recebível.
- Evitar marcar a PR como concluída por conter somente artefato candidato em `docs/`. Implantação exige migration + checklist de publicação e contraprova natural na Shopee.

**Diretriz:** registro gerencial via um único pedido + estado cancelado e snapshot oficial, sem nova venda, evento de expedição, baixa de estoque ou recebível extra.
