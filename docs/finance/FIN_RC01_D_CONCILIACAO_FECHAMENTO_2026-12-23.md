# FIN-RC01-D — Fechamento por repasse e revisão de exceções (23/12/2026)

## Resultado da leitura produtiva
- O Hub Wallet já devolve eventos oficiais, código e valor do saque, criação/conclusão, saldo por transação e referência de pedido. Não há vínculo explícito pedido–saque nem conta de destino comprovada pelo endpoint.
- A coincidência do somatório de rendas do dia com o saque é insuficiente: houve um evento de renda posterior à criação do saque na amostra real. Esta mudança reconstrói a sequência anterior ao saque apenas quando os saldos, ordem temporal e identidades são compatíveis, e mantém os demais casos como exceções.
- Nenhum identificador particular, comprovante ou informação bancária real é incluído no código.

## Contrato da próxima baixa sem caixa duplicado
- O RPC produtivo `reconcile_marketplace_settlement` não serve para crédito já importado: insere novos movimentos por recebível e movimento de taxa. Não invocar nesse cenário. O reconciliador de extrato `fin_e3_reconcile_candidate` rejeita recebíveis vinculados a pedido. A regularização histórica (0099) é anterior à abertura bancária, não é este fluxo.
- Reaproveitar as tabelas existentes de repasse e seus pedidos, a identidade canônica de importação (0060) e a associação documental de grupo (0064). Uma operação de alocação transacional deve preservar o fato bancário original, não duplicar receita/caixa, registrar a identidade oficial por loja e o hash único do crédito, validar recebedor e composição por ordem, bloquear reuso e permitir correção do grupo inteiro.
- A migração 0105 usa o total comercial do pedido como recebível previsto. A diferença entre previsto e líquido não é automaticamente taxa; exigir valores da evidência oficial por pedido, não criar despesa de caixa artificial. Casos com devolução, saldo parcial, ajustes, pendências históricas, identidade ambígua ou saldo não demonstrado são exceções.
- O leitor atual da carteira é somente leitura e mantém `eligibleForBankWrite:false`. A proposta baseada na sequência de saldos não é prova oficial de vinculação e não aciona baixa. O contrato futuro deve distinguir a confirmação de evidência pelo operador de eventual atestação do servidor para automação integral.
- A próxima etapa exige preparar a alocação atômica no Core e validá-la com caso representativo de novos pedidos que tenham recebível, sem usar pedidos históricos ou fazer lançamento repetido.

## Validação focada
Sequência compatível de saldo, evento posterior excluído, período insuficiente, saldo divergente, eventos simultâneos e isolamento por loja. Nenhum movimento financeiro é escrito por esta alteração.
