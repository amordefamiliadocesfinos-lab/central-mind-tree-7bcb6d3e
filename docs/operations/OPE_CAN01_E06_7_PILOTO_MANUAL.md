# E06.7 — Piloto manual de previsão na Separação

## O que integra

O painel reaproveita a consulta B2/B3 e o leitor B1. Só após **Preparar prévia** lê a revisão oficial do pedido e compara conta/canal, identidade das linhas, quantidades comerciais e físicas, unidades, valores e destinação. A previsão não usa taxa, repasse ou caixa. Só **Salvar previsão desta revisão** grava; uma tentativa repetida retorna a mesma identificação. Alteração do pedido recusa a revisão antiga. O operador não precisa imprimir, finalizar ou baixar estoque.

## Desligado por padrão

- `VITE_OPE_ORDER_FORECAST_PILOT_ENABLED=true` habilita apenas a conferência de elegibilidade; a aplicação usual não define essa opção. A tela só exibe o piloto quando o servidor confirma a autorização do pedido. O ID real não entra no build.
- O SQL candidato (não registrado no journal) também recusa todos os pedidos por padrão. Após aprovação, o método administrativo oficial deverá restringir `ope_order_forecast_pilot_allows` a **um único pedido novo elegível**. Alterar só a configuração de tela não libera gravações. Os testes alteram a função apenas em banco descartável. Não aplicar no banco oficial a preparação desta PR.
- Verificar revisão/esquema/ACL do Core oficial, aplicação isolada com perfis operacionais, senha/sessão fora dos testes e método de rollback: desligar a entrada do piloto, sem excluir a previsão que já tiver sido confirmada. Merge/publicação e aplicação do SQL são operações separadas.

## Contraprova autorizada

1. Escolher um pedido novo legítimo, de fabricação, simples ou kit de uma única apresentação verificada. Não criar faturamento ou baixa só para provar.
2. Abrir Operações → Separação → Consultar B2/B3; conferir a quantidade comercial e física. Se faltar configuração, fica pendente.
3. Clicar **Preparar prévia**, conferir o custo parcial e clicar **Salvar previsão desta revisão**.
4. Clicar **Repetir salvamento da mesma revisão**. O código do registro permanece o mesmo e o banco tem uma linha para o pedido e revisão.
5. Testar alteração/cancelamento apenas nos dados descartáveis. Não interferir num pedido real para demonstrar um cenário negativo.

Não inclui auditoria de uso real de caixa/fita, lançamento financeiro, comparativo de repasse, nem gravação automática.
