# SHO-CAN01 V2 — Cancelamentos automáticos Shopee / Core
**Data:** 21/12/2026  
**Governança:** GitHub First; PR #1859, issue #1858.  
**Natureza:** candidato validado em testes transacionais reversíveis; NÃO implantado.

## Decisão operacional
Ao confirmar `CANCELLED` na Shopee, cancelar automaticamente o pedido canônico somente se ainda não iniciou preparação/expedição e não possui pagamento/efeito físico ou financeiro irreversível. Preservar as linhas existentes para visão gerencial de cancelamentos; nunca criar uma venda de expedição, movimento de estoque, pedido paralelo ou título financeiro adicional.

## Por que V1 foi substituída
O gatilho V1 sobre mudança de `shopee_cycle_orders.state` para `complete/external_order_terminal` não cobria pedidos já `complete/d11_label_available` que a Shopee cancelou posteriormente. A descoberta recorrente `finish_shopee_d11_discovery` já valida `get_order_list`, hash de `get_order_detail`, identidade da conta, lease e snapshot, **inclusive para pedidos já completos**. V2 usa esse checkpoint validado, sem reabrir a fila concluída, sem alterar regras de ship/label e sem nova chamada à Shopee.

## Artefatos V2
- `SHO_CAN01_V2_HELPER_CANDIDATO_20261221.sql`: função privada (invoker) recebe `account_id,order_sn,snapshot_id`, valida detalhe oficial/live e último estado, bloqueia cenário não apto, atualiza `orders` e `financial_entries` existentes na mesma transação; sem escrita em `order_separation`.
- `SHO_CAN01_V2_DISCOVERY_CANDIDATO_20261221.sql`: substituição **do texto exato atualmente implantado** de `finish_shopee_d11_discovery`, coletando somente snapshots de status `CANCELLED` da página validada, e chamando helper após checkpoint `finished`. Demais fluxos/cursors/leases da versão em produção preservados.
- A proposta V1 incompleta foi retirada da branch, evitando incorporação acidental do gatilho inadequado.

## Contrato de segurança e idempotência
1. Identidade: conta+order_sn+snapshot validado; status externo `CANCELLED`; não inferir de `SHIPPED`, `COMPLETED`, `TO_RETURN`, ausência de etiqueta ou nota fiscal.
2. Pedido canônico existente, `status='pendente'`, `operational_status='todo'`, separação `todo`, sem impressão, preparação, produção aberta ou saída física. Bloqueia qualquer estado mais avançado.
3. Financeiro: zero ou exatamente um recebível associado, de origem `fin_rc01_c_shopee_new_order`, sem pagamento/conciliado/data de recebimento; cancela seu `lifecycle_status` e preserva valor, ID, origem, motivo e data. Se houver outras entradas, histórico liquidado ou divergência, não alterar pedido/financeiro e exigir revisão pela frente FIN #1825.
4. Histórico: manter `orders`, `order_items`, `order_separation`, snapshot oficial e a própria linha de `financial_entries`. A UI de separação existente exclui `operational_status=cancelled`.
5. Repetição: `already_cancelled`, sem novos registros. O helper não insere linhas de histórico, incidentes, movimento, NF nem expedição. Erro técnico no helper não desfaz o checkpoint da descoberta (subtransação e `RAISE LOG` com SQLSTATE).
6. Concorrência: ordenação de lock em `orders` antes de `order_separation`/financeiro, como finalização física; não reverter pedido finalizado.

## Três grupos operacionais
- **Cancelamento antes da separação:** cancelamento automático do pedido e da previsão elegível.
- **Cancelamento depois de impressão/preparação/expedição/recebimento:** não executar reversão automática; encaminhar para análise na estrutura operacional/financeira existente.
- **Cancelado externamente sem pedido no Core:** manter snapshot oficial e não criar pedido fictício; somente contabilização futura de cancelamento externo, separada do contador de pedidos canônicos cancelados.

## Gestão: indicadores derivados, sem nova tabela
- `quantidade_cancelada`: pedidos distintos por `channel_account_id/order_number` com `orders.operational_status='cancelled'` (canônicos).
- `valor_cancelado`: `orders.total_value` desses pedidos, sem ser receita realizada; separar valor ausente de zero.
- `taxa_cancelamento`: cancelados / (cancelados + elegíveis do mesmo período/coorte), explicitando definição de coorte.
- `cancelados_externos_sem_core`: contagem distinta de snapshots oficiais `CANCELLED` cuja identidade não está em `orders` — não misturar com cancelamentos canônicos ou vendas.
- `pendencias_revisao`: estado externo `CANCELLED` divergente do operacional; separar fisicamente finalizados/recebidos.
- `data_cancelamento`: usar data oficial apenas se o snapshot fornecer um campo oficial consistente. Caso contrário manter `observed_at` como **data de observação**, não chamá-la data efetiva.

## Contraprovas já executadas em 21/12
- Priscila: `261221EWS2YHDB` cancelado, recebível R$52,98 cancelado sem liquidação, zero estoque.
- Viviane: `2612188FP2EJ6U` e `261219A728R68P` regularizados por RPC canônico, sem financeiro/movimento de estoque.
- Adão: `2611112Y5F6M0A` encontrado `CANCELLED` externo porém operacionalmente `finalized`: **não alterar automaticamente**.
- D11/Priscila: `26121993FC1HHP` e `261221F4E4RE45`, ambos importados e com PDF, demonstrando continuidade preservada.
- Teste SQL transacional: criação da função privada V2 e substituição da função D11 via `BEGIN;...ROLLBACK`; caso positivo, repetição idempotente, recebível pago protegido, finalizado protegido, nenhum movimento; pós-rollback `helper_count=0`, `old_trigger_count=0`, pedido piloto preservado.

## Pendências antes do merge/deploy
- Verificar se o Hub usa `service_role` ao chamar `finish_shopee_d11_discovery`; o helper privado V2 concede EXECUTE somente a essa role.
- Testar a função de descoberta fim a fim com mocks/snapshots isolados em banco descartável, incluindo pedido previamente `complete/d11_label_available`, cancelado depois; `SHIPPED`, `TO_RETURN`, conta errada, observação antiga, sem-Core, reexecução, erro no helper e concorrência com separação.
- Alinhar alteração de `financial_entries` com Especialista Financeiro único FIN #1825, sem criar motor financeiro concorrente.
- Acomodar candidata em migration **Drizzle apropriada ao estado de main** e checar drift da função oficial; arquivos em `docs/` são somente propostas, não migrations.
- Validar que métricas da Central de Separação (incluindo `OperationalIntelligencePanel`) excluem cancelados mesmo mantendo a linha `order_separation.todo`.
- Publicar por GitHub First e executar contraprova de cancelamento natural com histórico e conferência de estoque/recebíveis, sem simulação em produção.

**Não aprovar PR #1859 para merge/publicação até cumprir esses itens.**
