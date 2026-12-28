# FIN-RC01-E — Jornada Gerencial de Recebíveis e Rentabilidade

**Mapa executivo consolidado em 23/12/2026.** Decisão do proprietário: priorizar a visão gerencial de valores e rentabilidade, mantendo a automação da efetivação do recebimento em paralelo. A evolução de B1–B9 em suas frentes próprias não é pré-requisito para avançar em recebíveis, repasses, conciliação e visualização. Não duplicar motores, cálculos, eventos ou estruturas.

## 1. Estado e mapa de execução

| Frente | Entrega e situação | Dependência / próximo resultado |
|---|---|---|
| E1 Panorama e calendário | #1883 entregue: previsão nominal, vencimentos, saldos, filtros e pedidos. | Evoluir a apresentação da expectativa líquida oficial e calendário por loja sem chamar nominal de líquido. |
| E2 Jornada por pedido | #1884 e #1877: previsão, renda observada, repasse registrado, crédito documental, ações. | Distinguir fatos, datas e evidências; leitura em janela oficial e identificação de exceções. |
| E3 Expectativa líquida e gestão de margem | #1887: B1 referência; #1889 escrow em lote; #1891 composição oficial BR; #1892 prioridades por margem parcial. Homologação de leitura real Priscila 25/25. | Ampliação às 4 contas Live; manter cobertura e campos ausentes explícitos; evolução da visão por loja, período, oferta e pedido. |
| E4 Visão longitudinal | Pendente: observações históricas e comparação prevista x atual x realizado; agrupamentos comparáveis. | Associar evidência oficial, data, ordem/conta e custos conhecidos, sem criar recebíveis retroativos nem substituir a fonte contábil. |
| D1 Identidade financeira | #1852/#1868 escrow; #1870 prova de crédito existente; #1876/#1877 carteira; #1879 cadeia candidata. | Escrow, renda em carteira, transferência e crédito são fatos independentes. |
| D2 Repasse e banco | Pendente de identidade oficial inequívoca do lote/transferência e suas ordens; revisão de exceções. | Reutilizar importação/extratos e vínculos do Core. Valor igual, sozinho, não é prova; preservar créditos já importados. |
| D3 Efetivação automática | #1880 protótipo, não publicado/ativado para escrituração. | Integrar alocação transacional/idempotente com vínculo oficial, composição de líquido/principal/taxas e correção/reversão. Automatizar somente casos documentados e inequívocos. |

## 2. Etapa imediata: ampliação controlada a quatro lojas

Identidades Live consultadas no Core oficial em 23/12: as quatro contas estão ativas; mesmo Partner ID 2047685, shop status NORMAL, conexão e token vigentes no momento da consulta.

| Loja | Identidade Shopee |
|---|---:|
| Priscila | 255964662 |
| Viviane | 531736366 |
| Adão | 1156446003 |
| Celivio | 1357031949 |

A expansão consiste exclusivamente na lista explícita de UUIDs autorizados das duas rotas financeiras de leitura. Reutilizar o container homologado de escrow detalhado, que contém a mesma implementação Wallet, em uma revisão isolada com 0% do tráfego padrão. Manter URLs de tags existentes, Gateway, IAM, OAuth, D11, Push e outros serviços. Não criar serviço, gateway, banco, fila ou rota nova. O script de implantação está em `scripts/fin_rc01_expand_shopee_finance_readonly.sh`. Implantação administrativa concluída em 23/12 às 20:10 BRT. Revisão `integration-hub-fin-read-4lojas-261223` criada com a imagem homologada; as duas tags `fin-escrow-261221` e `fin-wallet-261223` apontam para ela com 0% do tráfego padrão. D11 `integration-hub-shof12a4-261218` segue 100%; Configuração do Gateway `oauth-fin-wallet-261223-v1` foi confirmado antes da troca. A revisão sem tag aparecia `Ready=True/Retired`, enquanto `latestReadyRevisionName` ainda apontava para a anterior; a prontidão correta e as três variáveis de escopo foram verificadas antes da troca. Validar leitura real nas lojas separadamente. Validar no Painel por loja: disponibilidade e identidade dos pedidos; ausência de pedidos/observações não significa saldo zero. Diagnóstico atual de recebíveis ativos vinculados por pedido: Priscila 25 (R$ 2.322,78), Viviane 25 (R$ 1.419,75); Adão e Celivio sem registros ativos vinculados nesse modelo. Não retroalimentar histórico. Validar Viviane imediatamente e acompanhar os novos pedidos de Adão/Celivio pelo fluxo regular.

## 3. Integração com as frentes B1–B9 (contrato de independência)

- A frente de custos permanece responsável pela metodologia, dados de origem e cálculo de cada bloco. FIN-RC01 consome resultados na granularidade correta, com versão, origem, incidência e cobertura; sem replicar o motor B.
- B1 atual é referência parcial; incorporar B2–B9 à medida que forem homologados, sem impedir E/D de avançarem. Não pintar custo ausente como zero nem substituir cálculo real de lote por referência.
- O escrow já incorpora as deduções e benefícios econômicos efetivamente refletidos pelo canal. B5 oficial observado não deve ser subtraído novamente do líquido; simulação B5 é referência independente, nunca somada a campos brutos/líquidos/compensações.
- A contribuição prevista completa exige custos e líquido pertinentes resolvidos; resultado estrutural e capital seguem B8/B9 conforme metodologia oficial. Não chamar saldo parcial de lucro final.
- Kits preservam identidade comercial e física; não distribuir receita entre SKUs por hipótese arbitrária. Meta gerencial Shopee: 30% sobre repasse, não margem sobre o bruto.

## 4. Contraprova gerencial atual

Priscila, recorte de 25 pedidos novos: base registrada R$ 2.322,78; escrow oficial R$ 1.464,93; comissão líquida BR R$ 287,86; serviço líquido BR R$ 417,38; B1 de referência conhecido R$ 1.116,14; saldo parcial R$ 348,79 (23,8% do escrow). Campos discriminados em 25/25. Uma renda observada R$ 10,36; nenhum repasse/crédito diretamente vinculado nesse recorte. Os valores por etapa não se somam e os campos financeiros oficiais não representam todos parcelas aditivas. A diferença de base não é taxa isolada. 

Viviane: 25/25 pedidos com composição oficial e escrow R$ 781,34 sobre base registrada R$ 1.419,75; B1 conhecido R$ 655,87; saldo parcial R$ 125,47 (16,1%). Comissão líquida R$ 210,49, serviço líquido R$ 258,13, voucher Shopee R$ 31,80, frete final ajustado do vendedor -R$ 162,68 e rebate custeado pelo vendedor R$ 40,49 — campos independentes, não reconstruir por soma. Consolidado 50/50: expectativa líquida R$ 2.246,27; B1 conhecido R$ 1.772,01; saldo R$ 474,26 (21,1%). Carteira Viviane ficou 0/1 mesmo após chamadas HTTP 200; pré-voo e autenticação funcionam na revisão nova, não implica saldo zero. Diagnóstico por categorias fechadas de indisponibilidade, sem dados brutos ou credenciais.

## 5. Ordem das próximas entregas

1. Habilitar leitura oficial de escrow e Wallet para as quatro contas, conferir cobertura real por loja.
2. Consolidar calendário e indicadores de expectativa líquida, estados e prioridades por pedido/loja, com atualização proporcional e reuso de evidências.
3. Completar D2/D3: vínculo oficial de repasse e extrato, automatizar apenas alocações inequívocas e revisar exceções; não gerar caixa artificial.
4. Evoluir E4: previsão versus real, histórico e alertas. Conectar cada bloco B homologado sem reimplementar cálculos. Apurar rentabilidade completa quando custos essenciais estiverem resolvidos.
5. Expandir arquitetura de jornada consolidada para outros canais sem alterar o mecanismo canônico.

**Critério de conclusão geral:** gestor identifica horizonte líquido, estágio e exceções por pedido/loja/canal; margem e cobertura financeiras distinguem previsto e realizado; conciliação automática tem identidade e escrituração idempotente; custos completos entram via motor oficial sem duplicação. 

## 6. Refinamento de uso gerencial (24/12)

- A reconsulta da carteira deve ser explícita e limitada às lojas exibidas; trocar filtro não é nova consulta. A indicação de cobertura 1/1 indica leitura, não pagamento.
- Lotes de escrow priorizam não consultados, depois falhas, antes de atualizar observados; distribuir tentativas para não impedir a leitura de pedidos além do limite 50.
- O percentual após B1 é parcial; distinguir B1 de referência completo e incompleto. Nenhum grupo de margem parcial certifica resultado final.
- A leitura direta oficial exige perfil Administrador atualmente. Testar a sessão real destinada ao gestor antes de declarar cobertura por perfil; não ampliar permissões por conveniência. Respostas 401/403 precisam ser exibidas como sessão ou permissão, não como saldo zero.
- A futura conciliação agrupada deve reconhecer a evidência documental do grupo 0064 e as parcelas por pedido, sem copiar o hash do crédito nem somar repasse integral a cada pedido. O rascunho #1880 permanece sem ativação até prova oficial e suportes de valores/reversão.

## 7. Prazo gerencial e independência das prioridades (25/12)

- D+21 é referência gerencial de previsão, não promessa do canal. Comparar pelo vencimento registrado e pela última data de crédito bancário diretamente documentado, somente quando baixa, repasse e crédito forem compatíveis. Não usar data de importação, carteira ou conclusão do saque. Mostrar cobertura e dias corridos antes/na data/depois; ausência de extrato vinculado é incerteza, não ausência de pagamento. O recorte segue o vencimento e não é um relatório de caixa realizado por data de crédito.
- Separar próxima ação financeira, atraso e previsão econômica: falhas da fonte de custos não mudam a conclusão financeira. Um pedido pode integrar diversas prioridades. Não alterar previsão persistida, escrituração, Hub ou B1–B9.
- A janela padrão da carteira é móvel (15 dias); a referência histórica de Priscila de 11/12 não estará necessariamente na janela a partir de 26/12. A leitura da janela não certifica recebimento nem inexistência de eventos antigos.

## 8. Priorização gerencial por materialidade e cobertura (26/12)

- Adão e Celivio: segundo o proprietário em 19/12, lojas CPF comercialmente pausadas para migração a CNPJ (controle Integração #1772), sem retorno confirmado. OAuth ativo não prova atividade comercial. Acompanhar pedidos naturais e conferir a identidade oficial por conta na retomada, sem retroalimentar histórico. A ausência de recebíveis em aberto é apenas ausência no recorte; não equivale a saldo de carteira/banco zero.
- A consulta direta em Preparar repasse → Viviane → Buscar saques pelo Hub Shopee → Consultar carteira Shopee usa a mesma fonte de leitura, com janela escolhida até 15 dias. Testar janela curta e, se necessário, a mesma janela do Panorama para distinguir indisponibilidade da fonte e estado da tela. Não registrar repasse, baixa ou movimento.
- A fila por menor margem percentual continua visível. A ordenação adicional por distância da meta em R$ usa o B1 completo de referência e escrow positivo, em centavos: max(0, B1 conhecido − 70% do escrow), arredondado para cima ao centavo quando positivo. B1 incompleto fica fora da ordenação monetária, sem perder seu alerta percentual. Não é prejuízo, lucro final ou aumento de preço recomendado. Não extrapolar ou somar desvios sem a cobertura necessária.

## 9. Carteira Viviane: repetição de identidade (28/12)

Na interface produtiva, Viviane 29 recebíveis em aberto (R$ 2.027,06 nominais), Carteira 0/1 na janela 14–28/12. O diagnóstico retornou identidade de movimentação repetida nas páginas. Ajuste exclusivo do leitor Wallet: repetir uma observação normalizada idêntica não duplica evento ou saldo; a mesma identidade com qualquer campo financeiro divergente ainda invalida a consulta. Mantém o limite de páginas e exige término oficial da paginação; não altera saque, banco, escrituração, Escrow ou D11. A validação de retorno produtivo da Viviane permanece pendente da implantação administrativa da nova revisão isolada.

## 10. Visão gerencial de saques por loja e cobertura bancária (28/12)

Consulta Viviane 14–28/12 após #1910: 124 eventos, 9 códigos; 6 concluídos na carteira (R$ 3.275,94), 2 com criação observada (R$ 562,10), 1 incompleto. Na jornada do recorte por pedido, 4 rendas positivas (R$ 54,18), 29 recebíveis nominais (R$ 2.027,06). São recortes diferentes, não somáveis. Destino PagBank Viviane confirmado pelo proprietário; última postagem importada 15/12, atualização do Financeiro pendente. Saque 263463554613515719 (R$ 1.773,65) criado 23/12, concluído 24/12; sem composição documental ou crédito vinculado. Reaproveitar a atualização normal de extrato e não recriar movimentos. O resumo de saques usa a mesma observação Wallet já carregada e distingue concluídos, criados, incompletos e cancelados; sem nova consulta, sem gravar dados. Ausência de crédito candidato não prova ausência de depósito enquanto cobertura documental do extrato não estiver confirmada.

## 11. Calendário líquido e consumo do motor B2/B3 (28/12)

- Calendário por vencimento registrado/loja, com cobertura de consulta, saldo nominal e escrow integral observado em colunas independentes. Recebíveis parcialmente baixados ficam fora da soma do líquido (o escrow integral não identifica o saldo residual); ausência de observação permanece nula, zero oficial permanece zero. Não é promessa de repasse nem confirmação bancária.
- Reutilização de resolutores de Operações (mapping por loja, composição e apresentação canônicas, configuração V1.1, aquisição/cadastro, composição e incidência). B2 por apresentação comercial, incluindo ofertas independentes e kits uma única vez; B3 por pedido, perfil apenas em escopo singular comprovado ou última observação de preparo oficial quando presente. Observação registrada substitui o perfil B3, não se soma a ele. Nenhuma inferência de volumes; materiais que se sobrepõem à referência B1/B2 não são somados. 
- Saldo parcial adicional sobre o escrow somente para a coorte com valores conhecidos em B1, B2 e B3. Identifica cobertura, distingue referência/observação e não deduz novamente B5; não substitui a prioridade independente por B1, não representa lucro realizado. B2/B3 sem fonte ou configuração ficam pendentes; o motor gerencial não modifica treinamento, snapshots, histórico, estoque, D11, Hub, banco ou recebíveis.

## 12. Decisões de margem B1–B3 (28/12)

- Comparação por pedido inteiro em aberto, com escrow oficial positivo e porções conhecidas dos três blocos. Arredondar o custo conjunto uma vez no centavo; meta de 30% e distância monetária por pedido, sem compensar déficits com outros pedidos. Não é prejuízo, reajuste de preço ou lucro realizado.
- Painel de prioridades distingue saldo conhecido negativo, abaixo da meta parcial, percentual parcial na meta ou acima, escrow zero e fonte incompleta. Classificação por distância em R$ ou menor percentual; acesso direto aos detalhes do pedido.
- Comparação ponderada por loja e por apresentação comercial canônica somente para pedido de uma única oferta verificada. Não atribuir o líquido de pedidos multi-oferta a cada produto, nem misturar lojas. Dados ausentes e escrow zero ficam fora da média; cobertura parcial fica explícita e não substitui os demais blocos.
- Disponível usando os dados já consultados no panorama; nenhuma chamada adicional ao Hub ou Core, nenhuma escrita, alteração de preços, recebíveis, histórico, D11 ou valores produtivos.

## 13. Reaproveitamento de crédito já registrado (28/12)

Decisão do proprietário: não exigir reimportar extrato apenas para agregar hash ao movimento já registrado. Preservar identidade, caixa e lançamento existente. Crédito de Viviane R$ 1.773,65, em 23/12, lançado pago no PagBank correto, identificado por FITID registrado e único na conta, vinculado à loja, sem pedido e sem hash canônico. Saque oficial 263463554613515719 (criado 23/12, concluído 24/12).

- A conferência da Wallet e de candidatos é somente leitura e não exige preenchimento novamente dos quatro dígitos da conta; confirmação do destino permanece independente, opcional nesta consulta.
- A revisão de crédito com hash canônico permanece intacta. Um registro pago, avulso, com loja, conta, janela, valor e identificador externo único comprovado no cadastro pode ser apresentado como candidato, sem fabricar hash. Se outro crédito também for compatível, classificar ambiguidade.
- Candidato não equivale a conciliação: conferir composição por pedido, uso prévio, referência do saque e destino antes de qualquer baixa. Mostrar cobertura da composição inferida por sequência de saldos (não vínculo declarado pela plataforma); não gerar nova entrada ou recriar histórico. Sem alteração de Hub, migration ou escrita financeira.

Aproveitamento da contraprova de Operações #1919: corrigidas também no leitor Financeiro as duas FKs reais de componentes econômicos, confirmadas em pg_constraint, evitando que B2/B3 permaneçam indisponíveis por erro de relacionamento. Aviso explícito se a fonte suplementar estiver inacessível.
