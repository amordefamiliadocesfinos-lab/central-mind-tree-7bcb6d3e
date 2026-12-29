# FIN-RC01-D — baixa automática do crédito existente
Checkpoint após #1936/0128: PED-00682, R$15,61, crédito original R$337,18, residual R$321,57, nenhuma entrada adicional.

## Contrato
- A rotina privada do próprio Hub consulta a carteira oficial das lojas em janela móvel de 15 dias, sem sessão do navegador, usando a conexão Live existente.
- Core Bridge HMAC existente, três ações estritas: scope, apply e report. Nenhuma ação adicional de OAuth/D11, acesso público ou gravação genérica. O banco obtém os créditos já registrados e recebíveis novos de forma independente.
- A mesma composição que a tela usa é compartilhada com o worker. Exige carteira esvaziada, cadeia exata de saldo, saque concluído único, crédito único, conta bancária conhecida, pedido e recebível únicos, escrow recente e exato. Nenhum valor inferido proporcionalmente.
- A efetivação reutiliza a função transacional de 0128 (extraída para função privada com wrapper proprietário preservado). Automação só pelo papel de servidor, origem explícita no grupo e movimento; reconciliação e caixa verificados atomicamente. Não reexecuta grupo revertido. Não baixa automaticamente saques com composição incompleta, saldo histórico, recebíveis faltantes ou divergência: permanecem visíveis e podem ser conferidos pelo proprietário.
- Rotina por tag Wallet, Scheduler a cada duas horas, sem alteração do Gateway ou tráfego padrão. Migração inicialmente desabilitada. Priscila e Viviane têm bancos confirmados pelos movimentos existentes. Adão e Celivio aguardam identificação inequívoca da conta bancária; não imputar uma conta arbitrária.
- Painel: status de execução por loja, contagem de baixas e exceções, e etiqueta distinguindo baixa automática de confirmação do gestor. O gestor não precisa estar conectado para a rotina.
- Sem mudança de estoque, custos B1–B9 ou pedidos históricos; sem novos movimentos líquidos de caixa; sem reimportação de OFX.

## Implantação
1. Integrar e aplicar 0130 via SQL Editor com journal; estado da configuração OFF.
2. Atualizar Edge integration-core-bridge a partir do GitHub, sem Builder; conservar os demais arquivos e segredos.
3. Executar `scripts/fin_rc01_deploy_auto_rateio.sh <SHA integrado>` no Cloud Shell. Pré-condições verificam o tráfego padrão e a revisão Wallet, Gateway e identidade Scheduler existentes; sem IAM novo. Confirmar chamada privada inicial sem baixa.
4. Somente após confirmação do serviço e Edge, ativar as duas lojas confirmadas (usar data corrente de São Paulo, sem replay histórico):
```sql
UPDATE fin_mc_private.rc01_auto_shop_config
 SET enabled=true, enabled_from=(now() AT TIME ZONE 'America/Sao_Paulo')::date
 WHERE shop_id IN ('8a8ad166-0317-4597-8be6-e43fb46b4d1b','f81cb160-badf-4382-863e-b8fd78bdfe7a') AND NOT enabled;
```
5. Publicar revisão gerencial e comprovar primeira execução/baixa real. O processo pode ser pausado por config SQL ou Scheduler sem tocar nos demais serviços. Não reverter automaticamente uma baixa; reversão de grupo do proprietário continua disponível.

## Verificação essencial
- Local: teste de composição compartilhada, worker com fonte simulada (não chama API real), SQL PGlite disposable com contrato 0128 e automático, incluindo privilégios, reversão, ausência de novo caixa, bloqueio de parcial, escrow incorreto e replay.
- Produção: nenhuma baixa criada por esta revisão antes da ativação e de um repasse elegível.
