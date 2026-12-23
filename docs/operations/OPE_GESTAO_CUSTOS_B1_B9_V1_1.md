# Painel de Gestão de Custos B1–B9 — organização V1.1
Continuidade OPE-CAN01 mapa V1.3 (#1788); V1 (#1871), paridade E07-R1
(#1872), jornada E06.7-R (#1873) e interface B5-R (#1874).
O objetivo é organizar por finalidade e aproveitar as ferramentas existentes,
sem reimplementar precificação, controles financeiros ou funções de operação.

## Decisão de posicionamento
| Funcionalidade | Local definitivo V1.1 | O que preservamos |
|---|---|---|
| Precificação manual V2 | Gestão de Custos > Simulação e precificação > Precificação manual por canal | O componente integral, canais/lojas e parâmetros manuais, histórico, cenários salvos (+10/20/30%), CSV, edição e contrato de dados. |
| Motor Econômico Shopee | Gestão de Custos > Simulação e precificação > Motor Econômico Shopee | Regras versionadas, oferta/apresentação, previsão, repasse, PMR/TCE-BE, reconciliação e consulta de escrow sob controles existentes. |
| Financeiro > Valores e Motor Shopee | Atalhos para as duas ferramentas na mesma Gestão | Mantidos nomes e acessos anteriores; não montar segundo simulador. |
| Pedidos e cobertura | Gestão > Pedidos e cobertura | Indicadores de previsão, observações e lacunas com filtros atuais; atalho a partir da simulação. |
| Logística e canais | Gestão > Logística e canais | Referências, deslocamento, B5 documental e vínculos; atalho a partir da simulação. |
| Produtos, estoque, fabricação, separação e lançamentos financeiros | Módulos de origem; consulta contextual e gestão conforme V1 | Mesmas fontes, gravações, acessos, evidências e responsáveis. |

A área de simulação tem dois acessos claros, com navegação por URL e seletor
visível. Monta **apenas a ferramenta selecionada**, sem iniciar consultas
desnecessárias da outra. O link anterior do Motor Shopee
`/financeiro?custos=1&area=simulation` permanece válido. O acesso manual
é `/financeiro?custos=1&area=simulation&simulador=manual`.
O endereço inicial continua Pedidos e cobertura, seis áreas e nove blocos
preservados. A Gestão é exclusivamente empresarial; não invadir rotas
familiares/pessoais. No mobile, o ingresso Gestão de Custos existente oferece
as mesmas opções responsivas, sem duplicar ferramenta.

## Contratos inalterados
E07-R1 provou que margem sobre a venda bruta unitária (manual V2) e margem
sobre repasse (cenário Shopee) são bases diferentes. Os rótulos descrevem a
diferença; um simulador não substitui o segundo. Valores simulados não
comprovam faturamento, custo realizado ou caixa. Não se somam resultados
de simulações. Não migrar tabelas; preservar cenários salvos e controles de
gravação existentes. Precificação manual continua hipotética inclusive
para canais sem integração. A falta de B2/B3 medido ou B8/B9 homologado
continua marcada; não criar metodologia pela UI. A área B5 consome as
evidências do Financeiro, não assume repasse.

## Verificações
- Rotas, links anteriores, modo manual explícito, default Shopee e isolamento
  de contextos pessoais, conservação das seis áreas/nove blocos.
- Renderização descartável do JSX real da Gestão com router estático e
  componentes financeiros identificados por marcadores inertes: cada rota
  monta apenas o simulador esperado, default monta cobertura. Sem login,
  internet ou dados reais.
- Testes de paridade de margens, evidências, ciclo do pedido e build;
  nenhum cálculo de domínio novo. Componentes de simulação e seus cálculos
  permanecem intactos. Não confundir render descartável com homologação no
  uso real.

Fase posterior: auditoria de materiais e métricas B1–B9, metodologia B8/B9,
prova natural de fatos operacionais e homologação integral por canal.
A organização V1.1 pode servir de padrão aos demais módulos, mas não
autoriza movê-los nesta entrega. Nenhuma alteração em preços reais,
pedidos, estoque, registros financeiros ou política de acesso.
