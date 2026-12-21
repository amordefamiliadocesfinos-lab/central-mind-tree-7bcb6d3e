# OPE-CAN01 E06.7 — Prévia econômica vinculada à revisão do pedido

## Recorte técnico

O compositor econômico atual recebe um conjunto B1 construído por linha física. A prévia normaliza matérias-primas e perdas na quantidade de cada linha. Para os processos de fabricação unitários do cadastro do produto, a mesma fonte deve cobrir todas as linhas desse produto e ter valor unitário compatível; é emitido um único componente na quantidade física coberta. Origem, identidade da linha e variante permanecem disponíveis. Processo ausente ou divergente fica pendente, nunca zero. A apresentação (B2) e a preparação (B3) entram nos totais próprios, sem multiplicar pela quantidade física.

Pedido e revisão formam a identidade da prévia, junto à versão do contrato. A revisão precisa vir do fluxo oficial, não do horário local. A chave da prévia não cria uma garantia de unicidade no banco por si só.

## Critérios antes de ligar a gravação

1. Definir uma revisão canônica que mude quando os dados econômicos relevantes do pedido mudarem; preservar revisões anteriores.
2. Reusar o motor e o armazenamento existentes. Demonstrar no banco descartável: tentativa repetida e chamadas concorrentes geram um único registro da mesma identidade; conteúdo incompatível para a mesma identidade não sobrescreve a projeção.
3. Provar pedido simples e kit verificado, alteração real de revisão, múltiplos volumes e observações parciais; cancelamento e reenvio dependem dos eventos oficiais, sem reprocessar o histórico.
4. Não promover lote, repasse ou caixa a partir da prévia; B5 permanece dependente da evidência financeira. Aferição dos materiais reais de expedição permanece na auditoria pós-frentes.

Este recorte é exercitado por testes e ainda não ligado à tela, ao gravador, ao Financeiro nem a eventos produtivos. Nenhuma alteração de esquema, categoria ou histórico.

Mapa: #1788. Origem do piloto: PR #1860.
