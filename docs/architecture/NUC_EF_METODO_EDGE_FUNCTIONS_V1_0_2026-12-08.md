# NUC-EF — Método operacional Edge Functions V1.0
08/12/2026. Resultado experimental aprovado com ressalvas, conforme relatório Work e repasse [oficial](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1037#issuecomment-7535004293). Consolidação autorizada pelo proprietário. Não equivale a homologação em produção ou autorização de implantação produtiva.
## Escopo e evidências
TESTES MT 864ced4a-32ea-4aad-8491-181eba297291; backend enfekhgcsbzovxtqdlwh; [repo independente](https://github.com/amordefamiliadocesfinos-lab/painel-central-testes-mt), main. Commit final dd65909bbae09ec6077a15e0f7ae30e9877e2f9b confirmado pelo Núcleo. Execução reportada pelo Work (não reexecutada pelo Núcleo).
| Experimento | Deployments | Resposta/resultado | Commit |
|---|---|---|---|
| EF-03A Git motor | 6→6 | A no editor; runtime original | 9cce1d64fc395db720d0ec7c6e98b4badaa9802f |
| EF-03B Save motor | 6→7 | B executado, commit automático | 73838970aae06e04588eecb8ec5085fa54aac03a |
| EF-04a Git nova | ausente | arquivo sincronizado; NOT_FOUND | 0f4fa7a3c6525a28a3f64520ec60332d2678adf1 |
| EF-04b Save nova | nova 0→1; motor 7→8 | EF04_SAVE_864ced4a após propagação; motor B | 8e94486d54c75d20aff07563988c2e4fb45edf28 |
| EF-03C Git reversão | motor 8 | original na fonte; runtime B | 738a56a2d348d64c0f8723946a99331fd51e3da1 |
| EF-03C Save nova | nova 1→2; motor 8→9 | EF04_GIT_864ced4a; motor original | dd65909bbae09ec6077a15e0f7ae30e9877e2f9b |
A=EF03A_GIT_864ced4a, B=EF03B_SAVE_864ced4a. Contadores acumulados, não IDs de pacotes. Motor restaurado; função diagnóstica preservada. Sem Builder, publicação geral, SQL, alteração de Secrets, Auth, RLS ou produção, conforme relatório.
## Método mínimo
1. Desenvolver/revisar pelo GitHub. Para criar, adicionar supabase/functions/<nome>/index.ts; criação pelo menu de pasta não disponível no teste. Confirmar projeto, branch, sincronização e conteúdo integral.
2. **Save pode implantar outras funções.** Revisar deltas pendentes do backend, funções e módulos compartilhados e coordenar trabalhos paralelos antes de salvar. Não presumir deploy seletivo; não introduzir gate burocrático ou autorizar produção por analogia.
3. Salvar alteração real e revisada no editor manual; conferir commit automático, inclusive formatação, e resposta efetiva de cada função afetada. Para restaurar, recuperar fonte conhecida e validar runtime após Save. Não presumir Save sem diferença suficiente.
4. Se histórico sincronizado mas arquivo antigo, reabrir Código e pesquisar novamente. NOT_FOUND logo após Save pode ser propagação: consultar versão e endpoint antes de repetir.
## Limites
Sincronização de fonte não é implantação. Último conteúdo sincronizado prevaleceu em sequência sem concorrência; conflitos simultâneos, alcance universal do Save, implantação seletiva, equivalência produtiva e economia financeira não aferidos. Aplicar na próxima missão produtiva autorizada somente após verificar seus deltas reais; não repetir T01 ou criar teste produtivo artificial. Migrations Drizzle permanecem regidas pelo precedente FM-10 V5/V6; SQL não participou deste deploy.
## Continuidade
EF-02 a EF-05 concluídos no recorte experimental reportado; EF-06 FM-10 V7 e índice KDG V1.2; EF-07 recuperação pelo ASS1 existente. Preservar V6 e seu conteúdo; fonte integral deste complemento neste documento e repasse. Não reabrir FIN-OP02. Fechamento experimental após integração, publicação e conferência, com ressalvas.
