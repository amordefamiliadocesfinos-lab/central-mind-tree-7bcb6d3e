# FIN-UX14.2 — Mapa fechado: painel analítico compacto e dinâmico

**Data:** 17/12/2026 — **Autoridade:** proprietário — **Especialista:** UX/UI 5.
**Método:** Núcleo/MAP1, GitHub First, concretização do resultado esperado; continuidade FIN-UX14 e FIN-UX14.1.

## Resultado solicitado e posição obrigatória
Na Gestão bancária empresarial desktop, inserir **um único painel analítico compacto imediatamente abaixo da faixa com os cinco KPIs, começando por Contas consultadas**. O painel é a segunda seção principal. Não aumentar o tamanho dos cards bancários existentes.

## Interface fechada
- Linha de título "Movimentações por categoria" + período de movimentação (herdado do Financeiro).
- Linha compacta de filtros: Conta (Todas ou uma), Tipo (Todas/Entradas/Saídas), Categorias (multisseleção com Todas como ausência de filtro), apresentação (Ambos/Barras/Rosca).
- Na opção Ambos, barras e pizza/rosca lado a lado, com altura visível ~200–230px, adaptável em telas menores sem rolagem lateral. Tooltip e legendas, com números e contagens em texto.
- Card individual ganha ação secundária "Analisar" que seleciona sua conta e desloca a página ao mesmo painel, sem novo modal ou página duplicada.
- Uma única visualização alimenta tanto a visão geral quanto a individual. Sem gráfico expandido por conta.

## Fonte e contratos
- Consulta **somente leitura** de `financial_movements` e categoria via `financial_entries`, reutilizando `scopeBusinessQuery`, `readFinancialPages`, filtro de `movement_date` e o contexto empresarial atual, como `AccountsManager`.
- Filtrar movimentações pelas IDs de contas retornadas no conjunto autorizado de `list_fin_bank_account_management`, evitando caixas/cartões fora da visão de contas bancárias. Não usar saldo registrado como movimento.
- Categorias observadas nas movimentações, incluindo "Sem categoria" explícita; não inventar dados ou categorias. Entradas = movimentos com `entry.type=receber`, saídas = `entry.type=pagar`, valores realizados; incluídas transferências internas eventualmente classificadas, por isso não é lucro.
- Não inferir dados quando consulta falhar, houver vínculo de lançamento ausente ou página incompleta. Marcar erro e permitir recarga; dados vazios mostrados como vazios.
- O seletor de categoria admite várias seleções e atualiza os dois gráficos juntos. A rosca usa magnitude bruta das categorias, nunca diferença líquida; totais de entrada/saída apresentados separadamente.
- Preservar FIN-UX14.1, RPCs de posição, forms, histórico, paleta, controles originais e acessibilidade. Não escrever dados financeiros.

## Critérios de aceite
1. Indicadores primeiro e painel gráfico imediatamente em segundo; distribuição de situações e ranking apenas depois do gráfico.
2. Com todos os filtros, a visão geral utiliza somente movimentos de contas bancárias retornadas pela RPC; escolher conta troca os valores/gráficos sem navegar.
3. Seleções tipo, categoria e modo de gráfico mudam o que está visível, inclusive empty state; não alteram registros.
4. Sem comparação de saldos de datas diferentes, sem inferência de saldo reconciliado, sem denominador inválido; 0 não vira ausente.
5. Estados loading, erro, zero, inconsistência e atualização manual claros. Paginação completa e escopo empresarial.
6. Desktop compacto, largura responsiva; não alterar Financeiro pessoal/familiar ou mobile empresarial.
7. Financeiro E1, FIN-MC E01, TypeScript e build aprovados; merge + sincronização + publicação executados; UAT visual autenticada permanece prova separada.

**Escopo:** somente frontend, testes e documentação. Não utilizar migration, SQL, RLS ou Builder.
