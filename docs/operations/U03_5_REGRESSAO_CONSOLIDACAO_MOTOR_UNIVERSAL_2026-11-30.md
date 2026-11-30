# U03.5 — Regressão e consolidação do motor universal
Data: 30/11/2026. Proposta em desenvolvimento, não aplicada. PR #1326. Mapa operacional PR #1316; U02 contrato congelado. Não substitui o Mapa Mestre ou AC-01.

## Fonte e prova
- Head anterior d18630cce6174f3b7be4c2110fd37c6466f38f1e: quatro workflows aprovados 46527392021, 46527392020, 46527392075, 46527392063.
- Comparação somente leitura dos corpos de nove funções efetivas do Core com as fontes D11: igualdade após normalização de espaços; não é prova de equivalência de ACL, schema ou ambiente.
- Proposta única: `supabase/proposals/U03_SHOPEE_ENGINE_UNIVERSAL_UNAPPLIED.sql`. 16 seções, fontes e blobs Git registrados no próprio arquivo. Exclui o adaptador inicial de acquire obsoleto. Não mover para supabase/migrations sem decisão U03.6 e preflight.
- CI verifica paridade de conteúdo e executa a proposta inteira em transação descartável P4. A nova prova percorre quatro contas após transições sintéticas autenticadas, checa duplicação de lease, release e recusa do F12 antigo. Não utiliza pedidos reais, tokens ou API da Shopee.
- O F12 utiliza os corpos efetivos de acquire/stage/ack/resume, com o lock de conta antes do lock do F12. Stage e ACK vinculados à lease existente podem drenar em transição; acquire e resume não podem iniciar nova lease. Finalização bloqueada se F12 não estiver idle/sem lease/sem staged pages.

## Inventário do Core antes da consolidação (somente leitura)
Adão: autorização e refresh válidos, acesso expirado; nenhuma política D11, nenhuma linha de ciclo genérico, nenhum registro F12. Viviane: autorização e refresh válidos, acesso expirado; nenhuma política D11, 324 registros históricos de fila, 0 pending. Celivio e Priscila: política rev1 ativa, tokens vigentes, sem halt, leases livres, 0 pendentes. Não alterar histórico.

## Fingerprints do Core para preflight de U03.6
MD5 de pg_get_functiondef, capturado em 30/11; qualquer divergência exige revisão por diferença, não overwrite.
- d11_policy_private.append_revision 50e7fc723afeda920d9d7ca0348da655
- acquire_shopee_cycle 05673999fabd547129da915b51134a47
- acquire_shopee_d11_preflight 55490eadec713fd22e41dfc5f96f224f
- check_shopee_cycle_policy_lease f9bf37a70d21cfe75853a5faafcee8b0
- claim_shopee_cycle_effect a446f35615d6528ca784e4b51cd53689
- commit_shopee_d11_intake 7cbc9db8119a90fc37839247786a00d0
- create_shopee_api_order 330a7966a1c0143d4b9fc82229bf9013
- finish_shopee_d11_discovery 635c5451acbd64d18054b8f9785d439e
- finish_shopee_d11_preflight 4c0905ff7e1ad6d3c44c07383acd9b99
- read_shopee_d11_discovery_scope e37fc1674485a112debec35e61a62fb8
- resolve_shopee_d11_effect 80a52c5709f404401a9a443f21878157
- select_shopee_d11_account 88e9b44fc5a7a0c5f1ac73a60a569279
- acquire_shopee_adao_f12_discovery 38532fc3d246c69fadd8588c42ccfe80
- stage_shopee_adao_f12_discovery c5ac4e9ec14ec4dc158ff49214525660
- ack_shopee_adao_f12_discovery 7f2ba708cb8f13616c9bd2cb20cf5c4a
- resume_shopee_adao_f12_staged 7adbd788d0418446f3a93ae5df6c1e53

## Ordem de publicação a validar — não executar neste checkpoint
1. CI final verde da proposta inteira, regressão existente, revisar diferenças contra main, verificar proprietário, ACL e RLS reais, roles no-login, JWT GoTrue/PostgREST e schema cache. Confirmar capacidade de role/membership do migrator Lovable sem criar concessões a pessoas. Revisar recuperação de claims legados, chamadas diretas, reconsentimento e retorno controlado. CI local não comprova runtime publicado.
2. Preparar versão Hub e Edge compatíveis, sem tráfego novo. Preparar recuperação de versão e configuração, inclusive rollback seguro após efeito externo. Triggers de token e ordem mudam o contrato antigo: **não aplicar SQL com writer antigo ativo**. Não confiar apenas em flags de uma revisão nova ou em um rollback de imagem; o banco passa a exigir novos recibos.
3. Janela coordenada autorizada: interromper/drenar escritores e agendadores concorrentes, inclusive revisões antigas acessíveis por tags, callbacks OAuth e F12. Provar ausência de execução antiga e de requests em voo; conservar Celivio e Priscila, fila e registros. Aplicar somente a migration revisada, publicar Edge/Hub compatíveis e verificar readback, retomar D11 e comprovar alternância das duas contas já ativas. Nenhuma transição de Adão/Viviane nessa fase.
4. U04/U05 separadas: autorizar cada conta, perfil fiscal/logístico, cutoff e política. Drenagem comprovada por verificador independente ainda precisa de implementação operacional e identidade confiável. Não inserir recibo manualmente nem usar fixture, nem finalizar por mero texto. Viviane primeiro, Adão depois, salvo decisão do proprietário.
5. U06: homologar pedido real, 4 contas, justiça e capacidade; desativar redundâncias apenas com contraprova. Retorno deve ser para modo seguro/pausado, sem repetir efeito externo. Não habilitar rollback automático para legado.

## Situação
Preparação técnica e proposta consolidada; a regressão nova precisa de resultado confirmado. Nenhuma migration, grant real, flag, merge, publicação ou ativação. Registro AC-01 no Núcleo pendente.
