# FIN-RC01-C — segurança do writer e sincronização FM-10 (19/12/2026)

**Estado:** projeto técnico em revisão; sem deploy, merge, execução SQL, grant ou writer ativo.

## Preflight GitHub
- Main observada: `1020f4e81260e770177f8ee486c4ce7eb15f792e`.
- Head da branch antes da correção de segurança: `4d59e1b665f02165423b4b63432192df853fff62`.
- Comparação: branch divergiu (10 commits à frente, 5 atrás); 5 arquivos próprios e 14 arquivos tocados na main após a base comum. Os arquivos modificados na main não se sobrepõem aos cinco arquivos próprios RC01-C.
- **Sincronização ainda não executada**: não forçar ref, não substituir a árvore nem sobrescrever trabalhos paralelos. Efetuar merge não destrutivo de main para branch com Git/GitHub autorizado e confirmar a árvore resultante, journal 0103, e diff restrito aos arquivos RC01-C.

## Segurança do candidato
- Fonte: `docs/fin-rc01-c/candidate-financial-writer.sql` (fora do journal; não executável por migrator).
- Problema identificado: `finance_approved=true` autodeclarado no JSON do chamador não é prova independente.
- Contenção implementada no candidato: removeu confiança no booleano, adicionou `RAISE EXCEPTION fin_rc01_c_independent_finance_approval_not_implemented` antes de qualquer INSERT e substituiu `GRANT EXECUTE TO authenticated` por `REVOKE`.
- Esta é uma **contenção de segurança**, não o writer funcional. Para liberar, projetar registro de aprovação independente, escrito somente por identidade financeira autorizada, com pedido/conta/valor/vencimento/evidência/revisor/data, vínculo transacional e trilha imutável. Não usar payload autodeclarado, `paidAt` ou Push como prova.
- Revisar `SECURITY DEFINER`, ownership, `search_path`, escopo de `auth.uid()`, grants, RLS, concorrência, unicidade e retorno idempotente antes da futura migration.

## Gates
1. Homologação comercial Financeiro/Operações, vencimento e corte.
2. Registro de aprovação confiável, implementação segura e testes de permissões.
3. TESTES MT + CI + contraprovas de invariantes FIN14, D11, Hub, CRM.
4. Numeração sequencial após journal vigente e autorização de merge/implantação.

**Proibido**: criar recebíveis, movimentações bancárias, alterar histórico ou ativar Hub/Push nesta etapa.

## Decisão executiva posterior — 19/12/2026
O proprietário determinou remover a trava temporária e não autoriza bloqueios adicionais nesta etapa. Commit `78320424b3b411f9d82f18f1d9540568981993cc` restaurou o SQL candidato anterior, inclusive sua lógica de evidência declarada e GRANT para `authenticated`. A contenção descrita acima é **histórica e não corresponde ao estado atual**. O SQL permanece somente em documentação, sem migration e sem implantação. A revisão de riscos e homologação funcional continuam necessárias; não interpretar a reversão como aprovação de segurança ou autorização de produção.
