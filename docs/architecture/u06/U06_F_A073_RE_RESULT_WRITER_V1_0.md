# U06-F — A07.3-RE V1.0 | Alimentação canônica do resultado pelo Chat normal
Data: 30/11/2026. Autoridade: proprietário, [decisão #1037/7294679661](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1037#issuecomment-7294679661). Adendo incremental ao procedimento transversal V1.0 de 27/11; não reabre NUC-RE, não amplia AC-02 JWT, não promove modelos de comandos ou FM/AC01.

## Resultado esperado
Especialista registra necessidade e expectativa recuperadas, resultado observado e evidências diretamente por Chat normal, sem Work nem repasse manual, com o mesmo registro M3 que alimenta Núcleo e Visão do gestor.

## Contrato
Invocar pelo conector oficial Lovable Cloud, após confirmar owner/projeto oficial e autorização real no GitHub. `nucleo_u06f_private.register_m3_result(p_request uuid,p_workstream uuid,p_module text,p_code text,p_expected_updated_at timestamptz,p_before jsonb,p_after jsonb,p_decision text)`.
- Somente canal administrativo Nível 3 (postgres, sem UID humano), SECURITY INVOKER, schema privado e sem grants para app. Não alegar resistência a superusuário deliberadamente malicioso. A referência é metadado de auditoria; o operador deve consultar a decisão no GitHub e confirmar escopo, não apenas a sintaxe.
- Alvo existente frente/subfrente, raiz módulo e código conferidos, não concluído e avaliação não avaliado. Sem criação, remoção ou alteração de status, avaliação, evidência M4, responsável ou próximas ações.
- p_before e p_after são objetos integrais com cinco chaves string: user_need, expected_result, result_source, achieved_result, result_evidence. Ler p_before e updated_at da frente antes de escrever. Preenchimento inicial exige necessidade, expectativa e URL de fonte oficial GitHub verificável; expectativa existente (incluindo fonte e necessidade) é imutável neste canal. Mudança de intenção permanece no editor autenticado.
- Resultado e evidência vazios juntos ou preenchidos juntos; nova observação preserva evidência anterior e acrescenta parágrafo separado por duas quebras de linha. Não apagar resultado existente; alteração do resultado exige evidência nova. Lacunas não são preenchidas por inferência. Avaliação humana e encerramento reservados.
- CAS de timestamp e cinco campos anteriores, trava por request e frente, delta mínimo, before/after, origem administrativo_lovable, UID humano nulo. Reenvio exato devolve evento anterior, sem restaurar estado posterior; divergência e no-op não gravam. Confirmar leitura independente após cada ato. Não modificar schema por rotina documental.
- Checkpoints continuam no register_m3_checkpoint; usar ambos somente quando delta autorizado; não substituir campos por texto em checkpoint. ASS1 exclusivamente consultivo não grava; CHK1 segue autoridade existente. MAP1 preserva a intenção e menor diferença.
- A evidência de resultado é observação, não homologação nem classificação M4. Não promover dados privados, valores ou operações de domínio. Reconciliar a fonte, registrar no histórico e verificar reflexo nas interfaces por leitura. UI usa os mesmos campos; não requer nova estrutura/frontend para os dados.
## Contraprova
CI PostgreSQL descartável: regressões do checkpoint e NUC-RE, alvo/raiz, CAS, replay, conflito, imutabilidade, evidência acumulada, no-op, avaliação e ACL. Piloto FIN-N1-N2, fontes #1037/7171254205 e 7176022438. Não criar compra, obrigação, pagamento ou movimento; estado em validação e avaliação não avaliado preservados. A prova visual da cadeia financeira e aceite permanecem com o especialista/proprietário.


## Adendo de descoberta — 01/12/2026
O escritor de resultado continua restrito a frentes existentes. Para criação de frente nova sob módulo existente, exclusivamente mediante decisão expressa específica, consultar [U06-F A07.3-CREATE V1.0](U06_F_A073_CREATE_WORKSTREAM_V1_0.md). Confirmar implantação e autoridade antes de uso; não altera o contrato deste escritor, ASS1 consultivo ou avaliação humana.
