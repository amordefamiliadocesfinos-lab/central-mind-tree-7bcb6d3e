# FIN-UX14.1 — Mapa fechado: compactação e leitura dos cards bancários

**Data:** 17/12/2026. **Autoridade:** solicitação expressa do proprietário nesta conversa. **Origem:** FIN-UX14 integrado (PR #1804). **Especialista:** UX/UI 5.
**Natureza:** exclusivamente UX/UI do Financeiro empresarial desktop. Sem SQL, migration, Edge, novos dados ou alterações de contratos financeiros.

## Intenção e resultado verificável
Ao abrir Caixas e bancos, o gestor identifica de imediato cada conta e seus dois saldos principais, sem precisar percorrer textos longos. O card fica compacto e usa a paleta existente; explicações e origem ficam sob o controle de ajuda (?). Uma coluna exibe o mini-histórico real das observações bancárias e outra exibe barras de valores com qualificações explícitas.

## Escopo fechado
1. Lista de cards em linhas compactas (uma conta por faixa), com nome legível em destaque, status discreto e botão (?) acessível por teclado. Não transformar valores em comandos financeiros.
2. Destacar **Saldo registrado atual** e **Último saldo informado pelo banco** com tipografia e contraste maiores. Distinguir posições de datas diferentes; não calcular a diferença entre esses dois saldos por aparência.
3. Levar para popover de ajuda: semântica dos saldos, situação de comparabilidade, origem da posição, datas, saldo interno da mesma data, diferença válida quando existir e interpretação das visualizações. Histórico completo continua em detalhe expansível.
4. Mini gráfico somente com posições reais da conta retornadas por `list_fin_bank_account_management`; exibir últimos pontos cronológicos válidos, sem fabricar pontos ou interpolar tempo; estados insuficiente/sem dados são neutros. Não confundir sequência de leituras com evolução de fluxo de caixa.
5. Duas barras proporcionais: quando a posição é **comparável**, usar **Banco x saldo interno Core da mesma data**; caso contrário, usar **saldo registrado atual x último saldo informado** apenas como magnitudes ilustrativas de datas potencialmente distintas. Manter valores textuais exatos, inclusive negativos/zero, e qualificação para que nenhuma barra comunique conciliação.
6. Preservar busca, filtros, distribuição por status, ranking de divergências, ações oficiais `record_fin_bank_account_observation`, importação de extrato, integridade e movimentações. Formulário e histórico continuam sob ação explícita, com escrita e carregamento originais.
7. Não alterar `Financeiro.tsx` ou outras rotas, contexto pessoal/familiar, backend, RPC, RLS, saldos, valores e cálculo, registros ou temas globais.

## Aceite
- O card mantém nome + dois valores + status à primeira vista, com texto maior e ajuda (?) operável.
- A ajuda abre e fecha com teclado e expõe datas, origem e interpretações técnicas existentes, sem ocupar permanentemente o card.
- Mini gráfico não aparece como tendência quando há menos de 2 posições válidas; dados negativos e série constante não provocam NaN.
- Barras contêm rótulos e números visíveis; somente dados comparáveis são representados como comparação Banco × Core na mesma data.
- Histórico e formulário continuam acessíveis por conta, sem submissão por leitura.
- Responsividade sem rolagem horizontal indevida, CI Financeiro E1/FIN-MC E01 e validação visual autenticada pós-publicação separada de merge.
- Preservar FIN-UX14 original e evitar redesenho de áreas não autorizadas.

**Critério humano:** proprietário observa se consegue identificar conta e valores rapidamente, entender ícones e distinguir posições parciais de comparáveis.
**Método:** NUC-RE, MAP1 V2.1, MET1/GitHub First, KDG; continuidade por diferença.
