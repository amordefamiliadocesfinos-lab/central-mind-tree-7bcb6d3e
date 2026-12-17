# FIN-UX14.3 — Mapa fechado: saldo registrado atual primeiro na análise bancária

**Data:** 17/12/2026. **Autoridade:** solicitação expressa do proprietário na conversa. **Especialista:** UX/UI 5.
**Origem:** FIN-UX14.2 PR #1808 + acabamento PR #1809. **Diretrizes:** MAP1 V2.1, GitHub First, NUC-RE, U06.

## Resultado esperado
O gestor abre `Caixas e bancos`, encontra os cinco indicadores de Gestão bancária e, na segunda seção, **enxerga primeiro o saldo registrado atual total e por conta**. Seleciona uma conta pelo marcador contendo nome e valor, ou pela barra do gráfico, e vê os gráficos de movimentações filtrados pela mesma conta. Não precisa navegar até os cards da conta para descobrir os valores.

## Hierarquia e ocupação
1. Manter a seção analítica imediatamente depois dos cinco indicadores e antes de Distribuição por situação.
2. Iniciar o painel por uma faixa compacta **Saldo atual registrado** (total conhecido ou saldo da conta selecionada; cobertura explícita quando parcial ou ausente).
3. Exibir **barras horizontais do saldo registrado por conta** e **marcadores clicáveis com nome e saldo**, com opção Todas. Barras e chips sincronizam o mesmo seletor já utilizado pela análise FIN-UX14.2.
4. Em seguida mostrar os filtros de movimentações e os gráficos Barras/Rosca já homologados. Filtro de tipo/categoria/período altera somente as movimentações e não altera saldo registrado. Seleção de conta altera tanto a posição quanto os fluxos exibidos.
5. Não duplicar dashboard nem aumentar os cards compactos individuais; preservar o botão Analisar e a ajuda (?).

## Dados e integridade
- **Única fonte de saldos:** `current_balance` já retornado por `list_fin_bank_account_management`, da mesma consulta autorizada de Gestão bancária. Repassar como propriedade; **nenhuma consulta extra** para o saldo.
- `null`, vazio, não-numérico ou inválido não equivalem a zero. Total parcial deve ser identificado como soma somente de contas com saldo conhecido, incluindo saldos negativos; sem nenhum válido mostrar `Não informado`.
- A soma inclui valores negativos pelo sinal; não omitir conta negativa da visão, e escala do gráfico é pela magnitude, com cor identificadora de valor abaixo de zero. Contagem de contas com saldo conhecido deve acompanhar a soma.
- Chamar o indicador de **Saldo registrado no Painel**, não de dinheiro disponível, saldo conciliado ou confirmado pelo banco. As posições podem ter cortes e datas diferentes.
- As barras e chips são seleção, não iniciam lançamento, conciliação ou gravação. Categoria, tipo e período afetam **somente** as movimentações do período.

## Restrições e aceite
- Nenhuma migration, SQL, DDL, RLS, Edge, novo escritor, alteração de dados/posições/cálculos ou alteração em Financeiro pessoal/familiar.
- Estados: todas, uma, sem saldo, saldo zero válido, negativo, total parcial e atualização da conta. Abas de movimentos e cards continuam funcionando.
- Testes automatizados de resumo de saldos, nulos/zero/negativos, layout da primeira seção, sincronização seleção conta, contratos de leitura. Gates Financeiro E1 e FIN-MC E01 antes do merge, confirmação GitHub+Lovable e deploy direto. Homologação autenticada é prova independente de CI.
