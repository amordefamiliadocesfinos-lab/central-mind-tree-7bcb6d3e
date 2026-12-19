# MP-F02 / E06.7 — Shopee Payments, leitura financeira e B5: checkpoint de execução
**Data:** 19/12/2026 | **Escopo:** preparação de contrato read-only, sem publicação de endpoint, sem credenciais expostas, sem jobs e sem escrita.

## Evidências verificadas
1. O banco oficial `shopee_oauth_connections` possui **4** registros Live com `partner_id=2047685`, `shop_status=NORMAL`, `region=BR`: Adão (shop 1156446003), Viviane (531736366), Celivio/Neto (1357031949) e Priscila (255964662). A leitura ocorreu sem consultar tokens/cifras. Autorização OAuth à loja **não prova o escopo Payment**; `shopee_oauth_shop_authorizations` não contém registro coincidente nas junções consultadas.
2. `marketplace_raw_snapshots` possui pedidos e dados de loja, mas não possui registros `/api/v2/payment/get_escrow_detail` ou `get_escrow_detail_batch`. O Financeiro não dispõe de valores observados de escrow/repasse por pedido na base atual.
3. **3 regras** `economic_rule_versions` Shopee ativas têm vigência de 02/07/2026 a 02/10/2026. Não aplicar como tarifa comprovada para pedidos dezembro.
4. `marketplace_settlement_orders` possui **3** vínculos, todos do Mercado Livre; não são prova de recebimentos Shopee.
5. Adaptador Shopee **já existe** em `src/lib/economic-engine/shopeeAdapter.ts`; o Mercado Livre também tem um adaptador **manual/estimativo** em `mercadoLivreAdapter.ts`. Nenhum é comprovante de tarifa realizada.

## API candidata e mudança em 2026
- API oficial: `GET /api/v2/payment/get_escrow_detail?order_sn=...`, com assinatura de loja. A documentação da plataforma deve ser revisada antes da primeira chamada Live; resposta e permissões dependem do perfil do aplicativo. O batch deve ser avaliado somente após a primeira consulta individual autorizada.
- Informes Shopee 2026 introduzem `net_commission_fee`, `net_service_fee`, `seller_product_rebate`, `remaining_voucher`, `pix_discount`, `pay_per_sale`. Campos brutos e líquidos não são componentes aditivos. Não estimar `pay_per_sale=0` quando ausente.
- `order_income.escrow_amount` é observação da plataforma e pode mudar em devolução/reembolso. **Não equivale a transferência bancária**, nem prova liquidação/baixa.

## Implementação técnica nesta frente
`services/integration-hub/src/shopee-payment-escrow-readonly.mjs`:
- Usa o assinador canônico `signShopRequest` já existente, método **GET**, destino HTTPS oficial fixo e um `order_sn` explícito.
- Exige coincidência da identidade retornada pelo payload antes de declarar observação.
- Extrai valores de forma isolada (sem somar comissão bruta e líquida, sem inventar zero, sem inferir crédito).
- Não cria rotas, jobs, triggers, migrações, snapshots ou eventos; não faz refresh de OAuth nem fornece acesso client-side.
- Testes de contrato com `fetchImpl` falso verificam autenticação, payload sem evidência, negação de acesso, ausência de liquidação e nenhuma escrita.

## Portas de ativação para próxima etapa
1. **Verificar no portal do aplicativo Shopee Open Platform** se o App ID 244714 / Partner 2047685 possui permissão Payment no perfil atual. Não verificado por esta execução: a sessão autenticada Shopee não estava disponível entre as abas compartilhadas, e nenhuma chamada ao endpoint Live foi feita.
2. Depois de autorizado e com acesso server-side legítimo, fazer **uma chamada de teste exclusiva de leitura** para um pedido conhecido, sem persistência, sem refresh silencioso e sem incluir token ou resposta integral em logs. Tratar `permission denied` como bloqueio e não alterar escopo sem autorização.
3. Conferir `order_sn`, `channel_account_id`, `shop_id`, `request_id`, `escrow_amount`, `net_commission_fee`, `net_service_fee`, `pay_per_sale` e demais campos existentes. Documentar apenas valores não sensíveis e rastreabilidade.
4. Após contraprova de payload real, projetar o transporte privado Financeiro → B5/B6 e o snapshot versionado **na arquitetura existente**. Sem conectar ao writer de pedidos nem duplicar `financial_entries` ou `financial_movements`.
5. A etapa Shopee serve de contrato universal para ML e demais marketplaces; manter vendedor/canal, política e vigência próprias.

**Estado:** OAuth Live de quatro lojas conferido; ausência de evidência financeira no Core comprovada; contrato GET e testes preparados; **permissão Payment e leitura real ainda não comprovadas**, nenhuma integração produtiva ativada.
