# FIN-UX14 — Mapa fechado: indicadores acionáveis e Gestão bancária

**Data:** 17/12/2026. **Autoridade:** aprovação expressa do proprietário nesta conversa. **Especialista:** UX/UI 5.
**Situação:** escopo de interface aprovado para execução; homologação de uso real posterior é independente.

## Intenção e resultado esperado
O gestor deve clicar nos quatro indicadores da visão geral e alcançar o destino correto. Deve gerir contas bancárias diretamente na área central, com leitura clara de situação, comparação de saldos na mesma data, filtros, prioridades e ações existentes sem modal gigante, rolagem aninhada, SQL novo ou alteração de lógica financeira.

## Mudanças fechadas
1. Os indicadores Saldo registrado, A receber, A pagar e Diferença nominal são controles completos acessíveis por teclado, com destino respectivamente em Caixas e bancos, Receber, Pagar e Gráficos nominais. O último valor é nominal, não lucro ou caixa.
2. O destino canônico bancário é a aba já existente **Caixas e bancos**. A Gestão bancária passa a ser seção principal dessa aba, e o atalho de conferência aponta para ela. Preservar as operações de AccountsManager na mesma aba, sem duplicar cadastros ou escritores.
3. Usar a RPC de leitura atual list_fin_bank_account_management: status de comparação, número de observações, saldo atual, observado, interno na data, diferença, histórico. Exibir KPIs de contas, comparáveis sem divergência, comparáveis divergentes, parciais e sem comparação, barras comparativas quando houver dados elegíveis, busca e filtros por status.
4. Reaproveitar salvar posição com contrato atual record_fin_bank_account_observation; manter validação, bloqueio de escrita duplicada e recarregamento após confirmação. Registrar posição e histórico são detalhes contextuais.
5. Exibir diferença somente para comparison_status=comparable com valores numéricos válidos. Não inferir diferença de posições parciais, mistura de datas, de observações ausentes ou de drift. Indicadores e barras representam observações históricas por conta, nunca prova de conciliação bancária ou disponibilidade de caixa.
6. Reaproveitar importação de extratos, integridade e movimentações via callbacks existentes, sem novos writers nem telas equivalentes. O Financeiro pessoal/familiar e a UI mobile empresarial atual ficam fora do recorte.
7. Não modificar tabelas, SQL, migrations, RLS, RPCs, lançamentos, valores, pagamentos, operações bancárias, identidade/tema global ou negócio.

## Aceite
- Teclado e clique nos quatro cards levam ao destino, sem botões aninhados.
- A aba Caixas e bancos mostra o painel de gestão e operações originais, sem modal grande.
- O dashboard bancário lista somente a resposta autorizada existente, tem estados carregando/erro/vazio, e filtro/busca atualizam o conjunto visual.
- Uma diferença só é classificada se a comparação for válida; parcial e sem baseline têm estado informativo correto. Barras têm valores acessíveis em texto.
- Registrar posição mantém os contratos e exige ação explícita; somente leitura de dashboard não grava nada.
- CI do Financeiro E1, FIN-MC E01 e inspeção de código. Merge, publicação e UAT autenticada são provas diferentes.
- UAT humana em desktop; ajuste pontual apenas se houver falha real, sem reconstruir o mapa.

**Fonte:** observação e prints do proprietário 17/12/2026; método NUC-RE V1.0 FROZEN, KDG e MET1/GitHub First; código canônico de Financeiro, FinancialIllustratedOverview e BankAccountsManagement.
