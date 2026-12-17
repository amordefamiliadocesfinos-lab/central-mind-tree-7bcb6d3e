# FIN-UX14.4 — Mapa fechado | Uma única área de visualização bancária

**Data:** 17/12/2026. **Autoridade:** aprovação expressa do proprietário, UX/UI 5. **Método:** MAP1 V2.1; GitHub First; NUC-RE, continuidade por diferença sobre FIN-UX14.2/14.3.

## Resultado de uso verificável
- A seção gráfica continua **imediatamente abaixo dos cinco indicadores** de Gestão bancária.
- Ela vira **um único painel Análise bancária**, com um cabeçalho e um controle global **Visualização: Ambos | Barras | Rosca**. Não podem existir dois blocos gráficos autônomos de saldos e de movimentações.
- O **Saldo atual registrado** permanece a primeira informação gerencial dentro da área unificada, mantendo o valor grande, explicação de posição não conciliada e marcadores das contas já aprovados.
- No modo **Ambos**, exibir saldo atual + barras de saldos por conta + barras de movimentação por categoria + rosca de categorias.
- No modo **Barras**, exibir saldo atual + barras de saldos por conta + barras por categoria. Não renderizar rosca.
- No modo **Rosca**, manter saldo atual e marcadores de contas como resumo compacto, ocultar apenas a coluna redundante de barras por conta e apresentar rosca de categorias aproveitando a largura disponível. Não renderizar barras de categorias.
- Um único seletor global de modo controla toda a área (não apenas a seção de movimentações), preservando seleção de conta e filtros. **Trocar modo não recalcula nem altera saldos.**
- Filtros Conta, Tipo e Categorias aplicam-se às movimentações conforme FIN-UX14.2; chips/barras e botão Analisar definem a mesma conta. Em ausência de movimentos, saldo atual continua visível.
- Reaproveitar os componentes de saldo, os gráficos Recharts existentes, `current_balance` autorizado e consulta paginada de movimentos sem nenhum writer/consulta extra.

## Refinamentos visuais pontuais
- Remover moldura externa redundante do quadro Saldo atual registrado; substituir por hierarquia de seção interna e divisória suave, sem mudar a composição do resumo, barras e chips.
- Mover **Visualização** para o cabeçalho único com Atualizar; reduzir cabeçalhos repetidos, preservar textos de escopo separados para posição e fluxo.
- Priorizar responsividade: modos e chips acessíveis por teclado, mobile empilha sem overflow global; listas podem ter scroll interno local.

## Restrições e aceite
- **Sem SQL, migration, Edge, novas escritas, alterações nos saldos, datas, negócios, autorizações ou cálculos.**
- Não alterar FIN-UX14.1, contextos pessoal/familiar, cards de contas ou outros módulos.
- Testes: posição após KPIs; existência de um controle de modo; três modos e condicionais de gráficos; saldo continua visível em todos; leitura de saldos independente do período/tipo/categoria; seleção de conta única; preservação de integração read-only; TypeScript/build; FIN-MC E01; sincronização e deploy Lovable; validação visual autenticada separada.
