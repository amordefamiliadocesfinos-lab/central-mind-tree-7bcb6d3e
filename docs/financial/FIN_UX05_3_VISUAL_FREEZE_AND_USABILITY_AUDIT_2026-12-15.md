# FIN-UX05.3 — Congelamento visual e prioridades de usabilidade | 15/12/2026

**Autoridade:** Proprietário do Painel Central — Amor de Família.
**Responsável técnico:** Especialista UX/UI 4.
**Estado:** PADRÃO VISUAL CONGELADO para FINANCEIRO DESKTOP, com base nos prints homologados pelo proprietário em 15/12/2026.
**Não equivale à homologação funcional integral nem à aprovação do mobile.**

## 1. Baseline visual canônica

Identidade e disposição da FIN-UX05.3, implementadas por PRs #1727, #1729, #1730, #1731 e #1734:
- Base da Biblioteca do Núcleo: azul primário `#1a73e8`, azul claro `#e8f0fe`, fundo `#f6f9ff`, cartões brancos e tipografia escura.
- Cabeçalho ilustrado e acessível; navegação por finalidade à esquerda; quatro indicadores financeiros com fontes rotuladas.
- Gráfico de compromissos: barras por faixas semanais quando o recorte contém um único mês; linha/área nominal mensal quando há vários meses, sem simular saldo bancário.
- Donut nominal Receber × Pagar, agenda de compromissos, operações rápidas em blocos coloridos.
- Análises financeiras anteriores preservadas em `details`; ferramentas tradicionais e gestão de cartões/bancos também expansíveis; filtros do período acessíveis.
- Desktop: telas e recortes aprovados visualmente pelos prints do proprietário; mobile expressamente adiado.
- Fontes principais: `src/pages/Financeiro.tsx`, `src/components/financial/FinancialIllustratedOverview.tsx`, `src/styles/financialIllustratedOverview.css`, `src/styles/financialNucleoDesktop.css`.

**Regra de mudança:** não redesenhar paleta, hierarquia, identidade, navegação ou componentes sem evidência de problema funcional e autorização do proprietário. Correções de acessibilidade, semântica, legibilidade, performance, segurança e comportamento real não são bloqueadas pelo congelamento, mas devem preservar a identidade aprovada.

**Proteções:** não alterar mobile sem autorização; nunca trocar dados reais por demonstrações; não confundir saldo registrado, obrigação nominal, fluxo realizado, lucro ou disponibilidade conciliada. Não modificar writers, pagamentos, conciliações, SQL, RLS, migrations e contratos em tarefas puramente UX.

## 2. Inventário operacional confirmado em código (não é teste funcional em produção)

| Jornada existente | Implementação consultada | Observação |
| --- | --- | --- |
| Visão geral e indicadores | `FinancialIllustratedOverview.tsx` + `FinancialDashboard.tsx` | Dados de `useFinancial`, análises antigas acessíveis |
| Contas a receber / pagar | `Financeiro.tsx` + `FinancialEntriesList.tsx` | Navegação separada, busca, status, filtros e novo lançamento |
| Transferir / caixas e bancos | `AccountsManager` em `Financeiro.tsx` | Atalho preservado, não executar transferência durante UAT |
| Importar extrato | `StatementImporter.tsx` | Pré-visualização e classificações `nova/duplicada/ja_importada/legado/ignorada/erro` |
| Conferir integridade | `FinancialIntegrityDialog` | Acesso existente, inspeção sem mudança de dados |
| Gestão de contas bancárias | `BankAccountsManagement.tsx` | Consulta comparativa e registro de observações bancárias, operação de escrita somente mediante autorização |
| Gestão de cartões | `CreditCardsManagement.tsx` | Consulta de faturas/limites e registro de observações, operação de escrita somente mediante autorização |
| Marketplace/repasses | `MarketplaceSettlementDialog`, `ShopeeReceiptAssistDialog` | Ferramentas existentes em seção adicional |

## 3. Auditoria de usabilidade estática — problemas constatados no código

### P0 — remover affordances enganosas ANTES de uso prioritário massivo

- **UX-P0-01 — Filtrar limpa filtros:** em `FinancialEntriesList.tsx`, o botão lateral rotulado **Filtrar** tem `onClick={clearFilters}`. Isto remove restrições ativas ao invés de aplicá-las. Corrigir rótulo para **Limpar filtros** ou ligar o botão à ação legítima, com contraprova de efeito. Não alterar consultas financeiras sem revisão.
- **UX-P0-02 — Exportar representado por lixeira:** o botão junto à busca com ícone `Trash2` dispara `onExport`, aumentando o risco de interpretação como exclusão. Substituir apenas por ícone `Download`/`FileDown` e `aria-label="Exportar CSV"`, mantendo callback.
- **UX-P0-03 — Botões sem ação:** há botão de impressão com ícone `Printer` e sem `onClick`, botão **Período customizado** sem callback, e comandos laterais **Imprimir agrupado** / **Gerar recibos** sem callback. Retirar/indicar indisponibilidade até existir função, ou implementar com frente autorizada; não simular impressão ou recibos.

### P1 — facilitar trabalho cotidiano e reduzir inconsistência

- **UX-P1-01 — Dois períodos:** `Financeiro.tsx` controla `filters.startDate/endDate` e `FinancialEntriesList.tsx` mantém `periodStart/periodEnd` inicializado independentemente no mês atual. A tela pode exibir recortes distintos e totais pouco óbvios. Propor alinhamento de escopo/rotulagem dos filtros, com contraprova em meses diferentes. Preservar restrições de leitura e semântica de data.
- **UX-P1-02 — Busca versus promessa:** campo de busca da lista promete **nome, e-mail, CPF/CNPJ ou histórico**, mas `filteredEntries` busca apenas `entry.description` e `entry.contact?.name`. Ajustar placeholder ao comportamento efetivo como correção mínima; ampliar busca requer definição de fontes/permissões e teste.
- **UX-P1-03 — Inspeção de lançamento:** lista oferece **Editar** sem opção explícita de **Visualizar detalhes**, conforme UAT de FIN-UX03. Criar acesso somente leitura para reduzir entrada indevida em formulário mutável; sem mudança de writes.
- **UX-P1-04 — Status/seleção:** painel permite `Baixar selecionados` e ações individuais de baixa; exige confirmação orientada a efeito real, readback pós-ação e atenção a duplicações. Qualquer mudança aqui deve ser tratada como requisito financeiro, não alteração cosmética.

### P2 — ferramentas de gestão e controles avançados

- **UX-P2-01 — Painel de prioridades do dia:** priorizar ação a partir dos compromissos *verdadeiramente abertos*, separados por vencidos, hoje e próximos, com navegação para a lista filtrada; usar somente fontes confiáveis já disponíveis. Não inferir pagamento confirmado por anotação.
- **UX-P2-02 — Atalhos de conferência:** tornar verificações bancárias, faturas e importações mais fáceis de descobrir, preservando a distinção entre posição observada, valor do extrato, saldo interno e divergência.
- **UX-P2-03 — Indicadores de completude:** após correção dos itens prioritários, avaliar fluxo de pendências de classificação, sem conta vinculada, importação pendente e duplicatas, sem executar ajustes automáticos.

## 4. Ordem executiva recomendada

1. **Lote U1 — uso correto, exclusivamente UI:** UX-P0-01, UX-P0-02, UX-P0-03 e UX-P1-02. Corrigir rótulos, affordances e comandos inertes de modo mínimo. Exigir testes E1 e contraprova desktop.
2. **Lote U2 — consulta e filtros:** UX-P1-01 e UX-P1-03; harmonizar expectativa de período e leitura dos detalhes, sem escritores financeiros.
3. **Lote U3 — produtividade gerencial:** UX-P2-01 e UX-P2-02, apoiado nas posições bancárias e compromissos existentes, sem cálculos arbitrários.
4. **Lote U4 — eventuais operações de alta consequência:** UX-P1-04/UX-P2-03 somente com escopo específico de especialista Financeiro, testes transacionais e autorização do proprietário.

## 5. Critérios de aceite da próxima execução

- Identidade desktop FIN-UX05.3 intacta e mobile intocado.
- Cada elemento clicável cumpre o texto/ícone apresentado; nenhum botão falso ou inerte aparenta estar disponível.
- Busca, período, status, conta e canal mostram exatamente o recorte aplicado.
- Navegação de atalhos não altera dados sem intenção expressa e confirmação adequada.
- CI, merge, publicação e teste visual/funcional em produção declarados separadamente.
- `Não comprovado` quando a interface não puder ser exercitada; nunca presumir homologação só porque o código compila.

## 6. Escopo deste registro

Este documento **congela a referência visual e registra diagnóstico estático**, não modifica interfaces nem regras de negócio. A implantação de qualquer lote requer PR específica e testes. O congelamento permanece até autorização explícita para alterar o design.
