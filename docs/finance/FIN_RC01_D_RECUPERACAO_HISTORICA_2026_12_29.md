# FIN-RC01-D — Recuperação de repasses Shopee anteriores à automação

**Data da investigação:** 29/12/2026 (BRT)  
**Autoridade:** proprietário, Painel Central — Amor de Família  
**Registro-mestre:** [FIN-RC01 #1829](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1829) e [FIN-MESTRE #1930](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1930).  
**Premissa:** reaproveitar o motor FIN-RC01-D, sem escrever novo motor, sem Lovable Builder, sem recriar saques nem lançar recebimentos bancários.

## Evidência real conferida no Core

- `fin_mc_private.rc01_auto_shop_config`: **Viviane e Priscila enabled=true** com `enabled_from=2026-12-29`. No corte da consulta, ambas tinham `last_checked_at=NULL`, `last_status=NULL` e `last_summary=NULL`: **a execução automática ainda não estava comprovada em produção**.
- 9 créditos Maree/Shopee no PagBank de 16 a 28/12, com `financial_entries` e `financial_movements` já conciliados ao **banco**. Portanto **não criar novos créditos ou novas saídas**.
- Saldo sem rateio por pedido: **R$3.952,19**; Viviane **R$2.996,57** e Priscila **R$955,62**.
- Existe grupo `fin_mc_private.rc01_payout_groups.id=0dcc9cd1-f205-49bb-b512-e9256eb24570`: saque Viviane `263609816436446558` (28/12), crédito original R$337,18, rateio já aplicado **R$15,61** ao pedido `261220CASRJ3WM`, residual **R$321,57**. A preservação de grupo, reversão e caixa é obrigatória.

## Estado do código atual (antes da alteração)

- `drizzle/migrations/0130_fin_rc01_automatic_existing_credit_allocation.sql`: RPC `fin_rc01_auto_scope_v1` marca crédito como `eligible` apenas se `movement_date>=enabled_from`. Escritor automático `fin_rc01_auto_apply_v1` exige composição completa, evidência oficial atual, crédito único e nenhuma reversão prévia.
- `services/integration-hub/src/shopee-finance-auto-rateio.mjs`: recorrência de no máximo 14 dias, carteira e escrow oficiais; só executa escritor quando **todos** os pedidos e valores conferem. Antes da presente PR, fazia `continue` quando não havia créditos elegíveis; o histórico pré-ativação nem sequer era inspecionado pelo job.
- `src/components/financial/ShopeeShopBankCredits.tsx`: a tela já permite inspeção por saque, previsão/escrow e confirmação assistida de um grupo usando `fin_rc01_confirm_existing_payout_candidate`. **Reutilizar esta tela; não criar segunda interface de reconciliação.**

## Fases da estratégia — execução e critérios

### A. Habilitar observação de históricos sem risco de reescritura (esta PR)
1. Quando a consulta Core contém créditos `eligible=false` na conta correta, o worker ainda faz **consulta somente leitura** da carteira oficial, mesmo que não existam recebíveis novos aptos ao auto.
2. Relatar **apenas contagens agregadas**: créditos não elegíveis, saques unívocos, propostas de composição da carteira, créditos sem saque correspondente e grupos já existentes. Status segue `requires_review` para os históricos.
3. Não chamar `fin_rc01_auto_apply_v1` para créditos não elegíveis; não chamar escrow desses históricos pela via automática; não alterar `financial_entries`, `financial_movements`, `orders` ou `marketplace_settlements`.
4. O status é diagnóstico. *Correspondência de saque não comprova automaticamente toda a composição por pedido*, e resultado `walletCompositionCandidates` não é autorização de baixa.
5. O status de `last_checked_at` só aparece **depois** de o Scheduler/Hub/Bridge executar a rodada. Não declarar funcionamento antes disso.

### B. Confirmar a automação dos repasses novos (gate operacional)
- Verificar **Cloud Scheduler** `fin-rc01-auto-rateio` na região `southamerica-east1`; endpoint IAM `/internal/finance/shopee/rateio/run` no tag Wallet, sem afetar D11 (100% do tráfego).
- Confirmar variáveis `SHOPEE_FINANCE_AUTO_ENABLED=true`, `SHOPEE_FINANCE_EVIDENCE_ACCOUNTS` incluindo Viviane e Priscila; `SHOPEE_FINANCE_WALLET_ENABLED=true` e `SHOPEE_FINANCE_EVIDENCE_ENABLED=true` na revisão apropriada. Não instalar outro Scheduler sem verificar existência.
- Exigir `fin_rc01_auto_status_v1` reportando `last_checked_at`, `last_status` e `last_summary`; verificar logs agregados `shopee_finance_auto_rateio`.
- Testar **primeiro repasse natural após 29/12**: composto por carteira + escrow oficial; match banco 1:1, soma em centavos, saldo bancário inalterado, recebíveis baixados e proteção de replay. Se não ocorrer, **status de diagnóstico**, não falha financeira presumida. Evitar testes artificiais de produção.

### C. Recuperação controlada dos históricos (próximo gate)
1. Consultar carteira Wallet real na janela disponível; identificar **withdrawalId**, criação/conclusão do saque e os `order_sn` efetivamente participantes. Comparar com a origem bancária existente (loja, valor, data).
2. Separar saques com composição completa, parcial, ambígua, sem escrow ou sem recebível válido. Quando houver necessidade, obter escrow **oficial e recente** dos pedidos, sem inventar taxa/desconto.
3. Para um saque com múltiplos pedidos, usar **a rotina existente** de confirmação assistida `fin_rc01_confirm_existing_payout_candidate` com `p_composition`, `p_items` e `p_evidence` válidos; preservar o residual. Ela já bloqueia crédito duplicado e mudanças indevidas.
4. O saque parcial já conciliado de R$337,18 **não** pode ser reaplicado sob outra identidade nem modificado por UPDATE simples. Para complementar o residual, é necessário desenho transacional distinto, testado primeiro; até lá, manter R$321,57 sem rateio e R$15,61 como confirmado.
5. Fora dos 14 dias da janela automática, somente recuperação histórica **seletiva** com fonte oficial verificável; não aumentar janela indiscriminadamente ou automatizar sem contraprova.
6. Se houver recorrência real de casos históricos integralmente comprovados, propor extensão idempotente **no mesmo RC01**, com teste PGlite/Node e migração pelo método oficial. Não é necessário novo motor para essa recuperação.

### D. Encerramento
- Evidência por saque: identidade externa, loja/banco, data, valor original, componentes exatos, escrow, crédito único, vínculo ao pedido, residual, baixa, readback e integridade do saldo.
- Contagem que deve cair: créditos **sem rateio por pedido**, não `financial_entries` em aberto indiscriminadamente.
- **Sem** mexer em integração operacional D11, notas fiscais, estoque, contas congeladas ou carteira financeira pessoal.

## Comprovação antes de habilitar a PR

- Rodar o teste `services/integration-hub/tests/shopee-finance-auto-rateio.test.mjs`, incluindo cenário com crédito pré-ativação **sem recebível elegível**: faz leitura Wallet, produz relatório agregado, não consulta escrow e **não chama escritor de alocação**.
- Executar checks do repositório; revisar diff e isolamento da alteração.
- **Esta PR não publica**, não altera migration, RLS, Scheduler nem flags de produção. Publicação e recuperação histórica financeira exigem avaliação/contraprova em gate próprio.
