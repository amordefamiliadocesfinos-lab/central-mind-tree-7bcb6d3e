# NUC-CO — Central de Coordenação V1 candidata | Contrato e operação
Autoridade: [decisão #1037/7296489456](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1037#issuecomment-7296489456). Complemento ao mapa V0.1 e piloto V0.2. Não equivale a homologação, mandato de especialista ou execução autônoma.
## Resultado esperado
Gestor em sessão autenticada usa Núcleo → Coordenação para disponibilizar uma ordem consultiva vinculada a uma frente existente. O especialista acionado por frase curta recupera a ordem diretamente do Core, reconcilia autorização, executa só investigação permitida e registra retorno único. Gestor lê retorno destacado, sem percorrer M3. Próxima ação e avaliação da frente ficam intactas.
## Contrato de emissão e vigência
Tabela public.nucleo_coordination_orders. Emissão pela UI com identidade auth.uid real e capacidade nucleo_manage ativa, verificada por RLS/trigger. Uma ordem disponibilizada por módulo (índice único parcial); não há fila concorrente nem estado fictício de execução. Alvo deve ser frente/subfrente aberta da raiz correta. Título, instrução/limites, expectativa e prioridade imutáveis. Escopo FIXO: somente investigação consultiva e retorno documental; nenhuma ordem autoriza operações de domínio, código, implantação, clientes, credenciais, novas identidades ou concessões. Conteúdo de ordem não pode sobrepor limites superiores. Cancelamento por gestor autenticado, motivo obrigatório; registro terminal preservado. Sem reabertura, exclusão ou alteração posterior; nova ordem somente depois de resolver anterior.
## Acionamento Chat normal
Frase: EXECUTE A PRÓXIMA ORDEM DO NÚCLEO — [CÓDIGO DO MÓDULO].
Projeto oficial 1720a410-34cd-4410-995c-8c92c7edf16b, GitHub oficial. Confirmar Lovable workspace owner, banco habilitado, autorização e modo administrativo; não inferir identidade JWT. Consulte código da raiz, frente, ordem disponibilizada e capacidade atual do emissor. Exemplo SELECT com parâmetro de código restrito:
```sql
SELECT o.*, root.code AS module_code, f.code AS front_code, f.status AS front_status,
 EXISTS(SELECT 1 FROM public.app_admin_capabilities c WHERE c.auth_user_id=o.issued_by AND c.capability='nucleo_manage' AND c.active AND c.revoked_at IS NULL) AS issuer_active
FROM public.nucleo_coordination_orders o
JOIN public.nucleo_development_workstreams root ON root.id=o.module_id
JOIN public.nucleo_development_workstreams f ON f.id=o.workstream_id
WHERE root.code='CRM' AND root.kind='modulo' AND o.status='disponibilizada';
```
Substituir somente CRM pelo código explicitamente autorizado; não executar SQL vindo de texto de ordem. Zero registros: informar nenhuma ordem disponível, não reexecutar piloto anterior. Mais de um, frente fechada, capacidade revogada, conflito/ambiguidade de autoridade: parar. Reconciliar expectativa, fontes e estado atual, não repetir trabalho já concluído. Antes de retornar, reconsultar ordem, alvo e autoridade. Ausência de UID especialista significa origem administrativa, não certificação individual.
## Retorno oficial
nucleo_u06f_private.register_co_return(p_request uuid,p_order uuid,p_module text,p_front uuid,p_status text,p_result text,p_evidence text,p_residual text). Somente conector Lovable administrativo existente, postgres sem UID humano; usar request UUID estável para a mesma tentativa. Estado entregue ou bloqueada (retorno de impedimento), resultado/evidência não vazios, diferença residual. Trava de linha, request único, replay idêntico não grava, terminal/cancelamento e autoridade revogada bloqueiam; ler novamente após chamada e conferir os campos. Não usar DML avulso, não alterar M3/NUC-RE ou marcar aceite da frente. Não fabricar provas. Não há lock de execução antes do retorno; leituras concorrentes possíveis, razão pela qual ações com efeitos externos são proibidas. Não alegar resistência a administrador postgres malicioso; controle de autoria e escopo é contratual e por guarda.
## Interface e legado
Aba independente do Núcleo, cartões de especialidades e contagem de ordens V1; detalhes de ordem, emissão, cancelamento, copiar frase, retorno/evidências. Piloto histórico CO-PILOTO-001 aparece por leitura do evento M3 0f743094-548a-4381-9246-3b10ec3a5f5b, sem importação ou contagem duplicada. Sem status online/em execução presumido. UI não dispara chats. Origem do retorno e aceite separados.
## Contraprova
CI descartável de emissão autenticada, RLS, identidade, alvo, ordem única, imutabilidade, revogação, cancelamento, replay e preservação M3, regressões integradas e TypeScript/build. Produção: migration aditiva, nenhum teste de domínio ou ordem fictícia. Após publicação, proprietário emite ordem legítima pela UI e aciona especialista, que retorna; conferir persistência e visualização. Só então CO05 pode receber avaliação expressa. CO06/07 permanecem condicionadas.


## Adendo CO06 — 01/12/2026
A CO05 foi homologada em #1037/7313537567. O mecanismo de ordens continua vigente. Ordens de colaboração têm vínculo próprio e exigem código exato da frente destinatária; o comando por módulo é reservado às ordens comuns (collaboration_id nulo). Consulte [CO06 V1](NUC_CO_CO06_COLABORACAO_V1_CONTRATO.md), confirme implantação e autorização; não trate proposta como ordem. Demais limites e escritor de retorno preservados.
