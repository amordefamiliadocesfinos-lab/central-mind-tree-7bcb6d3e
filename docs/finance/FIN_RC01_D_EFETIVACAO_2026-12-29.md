# FIN-RC01-D — efetivação pelo crédito registrado
## Caso real homologado em leitura
- Viviane, saque 263609816436446558, PagBank CPF Viviane, 28/12/2026, R$ 337,18.
- PED-00682 / 261220CASRJ3WM: previsão R$ 27,99, líquido atribuído R$ 15,61, escrow oficial R$ 15,61. Diferença de previsão R$ 12,38. Residual do crédito R$ 321,57. Nova entrada de caixa R$ 0,00.
- A #1935 confirmou a preparação em produção. Não houve baixa.

## Entrega 0128: confirmação do proprietário
A autorização de aplicação da migração e publicação não efetiva uma baixa. O botão **Confirmar baixa usando crédito existente** só aparece com a capacidade financeira do proprietário. A detecção, composição e consulta de escrow são automáticas; o primeiro lançamento é uma confirmação consciente dos valores observados. Não existe job automático e não há permissão de escrita para o cliente não proprietário. O servidor revalida identidades, saldo, coorte, conta, movimentos, unicidade, vínculo e conservação do caixa; a evidência de provedor é confirmada pelo proprietário na tela, ainda não assinada/verificada por um escritor server-side autônomo.

O Core reutiliza entradas, movimentos e repasses existentes. Reclassifica apenas a parte correspondente a novos recebíveis em aberto; preserva pedido, valor comercial, vencimento previsto e diferença original em auditoria privada. A alteração do recebível é para seu principal líquido e não inventa taxa nem cria despesa. O residual retém a identidade bancária, com imagem lógica da entrada e movimento originais no grupo. O total de movimentos e saldo bancário permanecem iguais; não reimportar extrato. Proteções contra replay, reaproveitamento de identidade de importação e mutação direta de grupo. Reversão explícita restaura o crédito e previsão anteriores; não altera estado operacional. Fatos históricos sem recebível continuam preservados.

A leitura gerencial inclui os grupos efetivados e reconhece o crédito rateado pela leitura validada do Core, não por hash artificial em um novo movimento. O resumo separa crédito original, parcela baixada e residual. A confirmação/reversão atualiza o panorama.

## Validação direcionada
`FIN_RC01_D_ALOCACAO_0128_CHECK.mjs`: ambiente descartável com contrato estrutural e triggers de saldo/baixa representativos, PGlite. Cenário de R$ 337,18, alocação R$ 15,61, residual R$ 321,57; saldo invariável, divergência rejeitada, replay sem efeito, reimportação/alteração direta rejeitadas, leitura de grupo e reversão. Teste também de alocação integral com residual zero. Não é homologação do Core real e não escreve no banco oficial.

## Implantação a autorizar
Aplicar migration 0128 com método oficial de migrations do projeto, verificar função/capacidade e publicar a revisão. O proprietário confirma apenas o primeiro grupo real revisado pela interface. Nenhuma operação histórica e nenhuma modificação D11, Hub, gateway ou OAuth. Somente após confirmação real e readback considerar o lançamento concluído. A automação sem intervenção exige validar observações oficiais no servidor, em vez de confiar nos valores enviados pelo cliente; a regra transacional já fica preparada, mas não é disparada automaticamente nesta entrega.
