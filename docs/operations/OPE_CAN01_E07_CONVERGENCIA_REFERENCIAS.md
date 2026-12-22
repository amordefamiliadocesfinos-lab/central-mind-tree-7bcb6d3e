# OPE-CAN01 E07 — matriz de convergência e salvaguardas

## Recorte
Aproveitar a referência de aquisição de E03 e os builders B1–B9. Não reescrever custos, estoque, preços, composição ou obrigações. A escolha da fonte e o uso econômico do valor são decisões diferentes.

| Consumidor / fonte | Resultado da inspeção | Decisão |
|---|---|---|
| Produtos/Editor e Estoque: ProductCostMarginIntelligenceContent | Já compartilham o componente; para fabricados já usam resolveB1Evidence e composer. | Preservar. Produtos adquiridos usavam precedência local e fallback numérico zero; passam a usar a mesma escolha de referência, sem transformar ausência em zero. |
| ProductVariantsPanel | Usava valor mestre mesmo com unidade física diferente e mostrava zero quando referência estava ausente. | Usar candidatos cadastrais da identidade; rotular como referência cadastrada, sem alterar cadastro ou preços. |
| B1 e B2/B3 | resolveB1Cost e resolveConfiguredComponentCost escolhiam a mesma sequência em implementações duplicadas; mapeamento cadastral também repetido. | Uma seleção central compartilhada, mantendo contratos públicos, fontes e incidências. A referência histórica B1 continua pendente; B2/B3 continuam referências de configuração, não custo observado. |
| Compras, observação B3, produção e cobertura patrimonial | acquisitionReference já compartilhada; reposição negociada é evidência distinta, conversão aproximada não é aquisição direta. | Preservar. Estoque físico não é multiplicado por referência para declarar patrimônio. |
| Opcionais / processos | Editor grava somente tabelas de origem, visão analítica no fabricado exibe opcionais separados e não soma ao B1; fechamento usa fatos de processo; mão de obra B3 estimada não pode ser rateada novamente no B8. | Preservar: sem remover registros, apropriar opcionais sem classificação, nem misturar salário/caixa e custo. |
| Financeiro: simulador genérico V2, V1 legado e ShopeeEconomicMotor | Rota ativa usa V2 genérico e motor Shopee; V1 não é montado pela rota. Simulador genérico usa parâmetros e entradas manuais, não é evidência por pedido. | Não apagar nem substituir sem equivalência de contrato e prova de uso. B5 sob Financeiro; preservar distinção entre simulação, fonte oficial, liquidação e caixa. |
| B4, B6–B9 e previsão E06.7 | Subtotais exigem origem e vínculo; os blocos têm drivers diferentes. | Não duplicar nem promover ausências a custos. Piloto E06.7 mantém sua condição de ativação e contraprova. |

## Teste de equivalência
Candidatos idênticos nos consumidores B1, B2/B3 e referência cadastral: compra válida, override, mestre com unidade compatível, unidade diferente, ausente, não finito. Incidência e tratamento de histórico permanecem por bloco. Testes já existentes de configuração, B1, aquisição, conversão, preparação, cobertura e fonte de edição continuam exigidos.

## Limites e próximos gates
E07 comprova convergência das regras de seleção no recorte descrito; não comprova a supressão de todos os legados. A eventual retirada de simuladores e regras administrativas exige cobertura de contratos e revisão com Financeiro. E08 deve seguir uma compra real -> produto -> fabricação (se aplicável) -> apresentação -> pedido -> separação -> logística -> canal -> Financeiro, distinguindo os fatos disponíveis, métodos pendentes e ausência de prova. Não ativar piloto E06.7, criar pedido/fabricação ou gravar previsão para fabricar contraprova. Auditoria de materiais/tempos e painel gerencial continuam posteriores.
