# FIN-UX12 — Mapa fechado e implementação das análises financeiras

**Autoridade:** Proprietário do Painel Central — Amor de Família
**Escopo:** análise interativa do caixa realizado e navegação gerencial desktop
**Estado:** mapa de planejamento encerrado; CI, merge, deploy e contraprova independentes.
**Referência:** imagens de Categoria/Contato enviadas pelo proprietário.

## Decisões implementadas
1. Barras horizontais como gráfico padrão para grupos nominais; pizza permanece opcional.
2. Top 10 por padrão, Top 20 ou Todos. Grupos restantes agregados em Outros apenas na apresentação, sem mudar valores originais.
3. Clique na barra para selecionar o agrupamento e filtrar a lista de movimentos; limpar grupo restaura a listagem.
4. Agrupamentos mais usados Categoria, Contato, Conta e Canal visíveis; Loja, Tipo e Status em Mais dimensões.
5. Busca e tipo de movimento preservados; seletor inerte de métrica removido em favor de texto Valor efetivado.
6. Ranking detalhado recolhido por padrão e consultável por grupo.
7. Apenas uma área principal das análises completas aberta por vez, iniciando pelo Caixa realizado.

## Segurança e limites
- Fonte de dados e cálculos originais preservados; valores baseados em caixa realizado, não lucro.
- Transferências internas podem compor os movimentos; não interpretar como nova receita econômica.
- Nenhum writer, SQL, migration, conciliação, pagamento, recebimento ou saldo modificado.
- Padrão visual FIN-UX05.3 mantido, mobile adiado.
- Interações dos gráficos somente leitura. Sem telemetria individualizada.

## Contraprova para homologação
1. Verificar barras horizontais de Categoria e Contato com nomes legíveis e tooltip completo.
2. Testar Top 10, Top 20 e Todos mantendo a soma original (Outros agrega o restante).
3. Clicar em Fornecedores: lista e ranking devem mostrar somente aquele grupo; limpar grupo restaura o recorte.
4. Exibir pizza e retornar a barras; nenhuma modificação financeira.
5. Trocar entre seções gerenciais e confirmar que somente uma permanece aberta.
6. Conferir Financeiro E1 e FIN-MC, merge e publicação separadamente da UAT autenticada.

## Itens não autorizados
- Novos cálculos de lucro, disponibilidade, conciliação ou reclassificação automática.
- Mudanças mobile, temas ou redefinição de contratos financeiros.