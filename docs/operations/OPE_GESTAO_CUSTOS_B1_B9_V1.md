# Painel de Gestão de Custos B1–B9 — organização transversal V1

**Direção do proprietário:** iniciar a reorganização do Painel Central por finalidade, aproveitando o patrimônio existente. Gestão não é uma nova origem de lançamentos. O operador continua executando as rotinas na origem.

Entrada empresarial: `/financeiro?custos=1`, com atalhos no Financeiro (desktop/mobile) e Operações/Geral (administrador, como as evidências de produção já existentes). A rota protegida empresarial, permissões atuais e isolamento dos contextos pessoais/familiares são preservados.

## Inventário e destino

| Função existente | Origem | Destino V1 / decisão |
|---|---|---|
| Resultado econômico, cobertura, previsões congeladas e revisão por pedido (`EconomicCoveragePanel`) | Financeiro > análises estratégicas | **Gestão exclusiva**; atalho substitui painel analítico anterior. Filtros por data do pedido, produto contido, canal e número; não apropria total do pedido a um produto. |
| Custos de venda / frete, vínculo de repasse, atribuições B6/B7 (`SalesCostCoveragePanel`) | Embutido no resultado econômico anteriormente | **Gestão exclusiva**; seção logística e canais. Mantém o recorte explícito de todos os pedidos visíveis; não confunde baixa registrada com caixa. |
| Evidências industriais e prioridades por componente (`IndustrialEvidencePanel`) | Financeiro > análises; Produção > Real (administrador) | **Ambos**, gestão e consulta contextual no Real; o mesmo componente. Retirar a terceira exibição nas análises financeiras e encaminhar por atalho. |
| Referências de custo e margem (`ProductCostMarginIntelligenceDialog`, `ProductCostEditor`, `ProductVariantsPanel`) e BOM | Produtos, Estoque, Fabricação | **Ambos para consulta**, mesma visualização B1 no produto selecionado; origem exclusiva para editor e BOM. Não copiar editor para o painel. |
| Observações B2/B3, embalagem e volume, tempo de separação (`PreparationObservationPanel`, `SeparationEconomicPreview`) | Separação | **Origem exclusiva da gravação**; não alterar operador. Consulta rápida permanece. |
| Métricas B2/B3 (`PreparationMetricsPanel`) | Separação | **Ambos** para administrador; agregar apenas amostra de pedidos que a tela declarou. Não preencher falta de amostra com zero. |
| Deslocamento por pedido (`OrderDispatchCostPanel`) e frete (`OrderFreightCostPanel`) | Pedido/Separação | **Ambos por finalidade**: detalhe na origem; gestão mensal de deslocamento pelo mesmo leitor financeiro e cobertura comercial. Não dividir mês por pedido. |
| Estrutura e ocorrências (`StructuralEvidencePanel`) | Financeiro > análises | **Gestão exclusiva da análise econômica**, com atalho. Obrigações e ocorrências permanecem na origem. Período por vencimento explícito; ocorrências são todos os períodos. |
| Patrimônio / estoque (`PatrimonialStockEvidence`) | Financeiro > posição estratégica | **Ambos**: posição estratégica mantém patrimônio; Gestão de Custos usa mesma evidência como insumo para avaliar B9, sem converter saldo em capital médio. |
| Motor Shopee V2 e diálogo de reconciliação (`ShopeeEconomicMotor`, `EconomicReconciliationDialog`) | Financeiro > Motor Shopee | **Gestão exclusiva do simulador** com atalho no local anterior; comportamento e rotinas de gravação preexistentes preservados. Não ativa piloto E06.7. |
| Valores / precificação genérica V2 (`PricingManagerV2`) e legado V1 | Financeiro > Valores | **Preservar por ora**. Contratos de parâmetros/canais/campos/simulações salvas distintos do Motor B1–B9. Avaliar equivalência e destino comercial antes de mover ou remover. |
| Cadastros de canais/lojas, pedidos CRM, recebíveis, repasses, extratos, pagamentos, notas, categorias e obrigações | CRM / Operações / Financeiro / Integrações | **Origem exclusiva da escrita**; o painel gerencial consome as evidências já existentes. Financeiro mantém propriedade do ciclo B5 e das regras monetárias. |
| MRP, carência de estoque, fila de separação, produção diária, calendário e KPIs de operação (`OperationalIntelligencePanel`) | Operações | **Origem exclusiva**; não transferir indicadores de execução para uma tela de custos. |

## Padrão reutilizável

1. Identificar a finalidade: lançamento/execução, cadastro/fonte, consulta contextual, decisão gerencial.
2. Uma fonte por fato, um cálculo por contrato. Compartilhar o componente ou leitor; nunca duplicar tabelas, gravações ou regras.
3. Centralizar relatórios detalhados e simuladores; manter atalhos nos locais de origem para preservar jornadas.
4. Manter visão contextual quando ela ajuda a decisão durante a operação, com escopo e unidade explícitos.
5. Filtros conforme a natureza da fonte: data do pedido, data do pagamento e vencimento não são o mesmo período econômico. Simulações não são vendas. Valores parciais versus confirmados e não apurados são distintos.
6. Eliminar redundância somente após prova de equivalência e manutenção dos acessos. Não remover função histórica pela aparência semelhante.

## Limites e próximos refinamentos

- B1–B7: cobertura e observações por pedido, não margem homologada; ausência de previsão congelada não impede operação. Métricas/industrial permanecem amostrais ou referenciais. B4 mensal é deslocamento pago pela data de movimento; B5 sem duplicar a frente financeira. B8 por vencimento é candidato, sem absorção homologada. B9 não apurado sem base média, taxa e período.
- Auditoria adiada do consumo real de caixa, fita, quantidade de volumes e tempo, custo real de fabricação e vínculos de lote, contraprovas naturais E05/E06.7 e B4, critérios B8/B9 e prova financeira por canal seguem registradas, sem criação de fatos artificiais.
- O painel não altera compras, estoque, pedidos, lançamentos, RLS, schema ou parâmetros vigentes. O simulador já existente mantém seus controles explícitos; entrar na tela não grava previsões.
- Posteriormente: após contraprovas e homologações, ampliar cobertura gerencial por canal/produto/período, rentabilidade comparável e auditoria de precificação. Só depois considerar retirar os atalhos de transição e reaplicar o padrão em outros módulos.
