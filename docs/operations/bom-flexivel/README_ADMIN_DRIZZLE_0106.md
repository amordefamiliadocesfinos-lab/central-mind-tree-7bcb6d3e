# OPE — preparação administrativa 0106 / BOM Flexível (19/12/2026)

## Autoridade e escopo

Método autorizado do proprietário: [issue #1037, comentário 7498568389](https://github.com/amordefamiliadocesfinos-lab/central-mind-tree-7bcb6d3e/issues/1037#issuecomment-7498568389). Uso exclusivo **pelo proprietário**, manualmente no SQL Editor administrativo (More → Database → Manage → SQL editor, papel `postgres`). Não utilizar Lovable Builder. Este documento, scripts e PR **não executam** SQL no banco.

## Estado confirmado por SELECT (19/12/2026)

- Último registro em `drizzle.__drizzle_migrations`: `id 106`, `created_at 1797633443754`, hash `5fc1dbd6184ccab8f645fb98cdd4fcb407071d06447e82f0270bf5c042f13077` (corresponde ao SQL 0103 da main).
- Não há registros `created_at` para 0104 (`1797681600000`), 0105 (`1797681600001`), 0106 (`1797681600002`).
- Funções FIN 0104 e 0105 existem, gatilho FIN 0105 existe; corpo 0105 igual ao SQL e corpo 0104 equivalente quando ignorados apenas espaços e comentários. Histórico não regularizado.
- A tabela e RPC novas da 0106 não existem.

## Sequência e responsáveis

1. **GitHub**: obter revisão e merge desta PR que acrescenta a 0106 ao `drizzle/migrations/meta/_journal.json`, preservar o arquivo `drizzle/migrations/0106_ope_flexible_bom_production.sql` aprovado, conferir sincronização no projeto oficial. Não editar SQL original após calcular hashes.
2. **Especialista Financeiro**: conferir e dar ciência expressa da reaplicação transacional dos SQLs 0104/0105 e do encerramento de seus efeitos; **não alterar financeiras paralelamente**.
3. **Proprietário**: após confirmar a ausência de outros migradores, executar exatamente uma vez `ADMIN_FIN_RC01_C_0104_0105_PREDECESSORES_OWNER.sql`, com um único `Run`; se houver aviso DDL, autorizar conscientemente. Qualquer erro reverte a unidade. Não repetir sem consultar o banco.
4. **Especialista / proprietário**: conferir a presença exata dos dois hashes no ledger e permissões/trigger final. Se diferente, **não executar 0106**.
5. **Proprietário**: executar exatamente uma vez `ADMIN_OPE_0106_BOM_FLEXIVEL_OWNER.sql`, com um único `Run`. O script exige a 0105 registrada e a ausência de estrutura parcial 0106.
6. **Operações**: contraprova independente por SELECT de hash, journal, RLS, grants e objetos; depois homologar operação real de fabricação e estoque, sem inventar evento produtivo.

Cada arquivo SQL administrativo contém o **SQL original integral** das migrations de origem dentro de strings constantes, confirma `sha256(convert_to(payload,'UTF8'))` no PostgreSQL, executa suas instruções originais individualmente na ordem e só após validar os efeitos registra `hash,created_at` em `drizzle.__drizzle_migrations`. Como os SQLs originais 0104/0105/0106 não têm marcadores `--> statement-breakpoint`, os scripts administrativos usam deslocamentos estáticos aferidos a partir de parser que respeita `$function$`, literais e comentários. Cada `DO` é uma transação atômica. O `LOCK ... NOWAIT` reduz colisões, mas não substitui coordenação operacional.

## Hashes originais GitHub (`SHA-256` dos bytes UTF-8)

| Migração | `when` | SHA-256 |
|---|---:|---|
| 0103 (predecessor) | 1797633443754 | `5fc1dbd6184ccab8f645fb98cdd4fcb407071d06447e82f0270bf5c042f13077` |
| 0104 | 1797681600000 | `5a99b08454db254ddf1b98846695dee32fd304516c85972f27b6f1a1e428181f` |
| 0105 | 1797681600001 | `d625067960817cdca62b8a3e33b3bc73181e60f1521bd729972f4f6127bf6f42` |
| 0106 | 1797681600002 | `ea8426956684f161eb48ba0f3a15c9715b02ece9f5aad0382ff2cc77481863ea` |

## Contraprova de leitura independente

```sql
SELECT id, created_at, hash
FROM drizzle.__drizzle_migrations
WHERE created_at IN (1797633443754,1797681600000,1797681600001,1797681600002)
ORDER BY created_at;

SELECT to_regclass('public.bom_supply_group_links') AS tabela_bom,
  to_regprocedure('public.register_production_fact_flexible(uuid,uuid,numeric,text,jsonb,text,uuid,text,uuid,timestamptz)') AS funcao_fabricacao,
  (SELECT relrowsecurity FROM pg_class WHERE oid='public.bom_supply_group_links'::regclass) AS rls_ativo;

SELECT schemaname, tablename, policyname, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname='public' AND tablename='bom_supply_group_links';
```

**Critério de parada:** divergência nos hashes, alterações novas no journal, registros preexistentes, estruturas parcialmente implantadas, indisponibilidade do papel administrativo ou erro do SQL Editor. Não editar/excluir ledger para forçar êxito. Sem contraprova real não declarar fabricação/estoque homologados.

**Atenção à segurança:** a primeira aplicação da 0106 pelo proprietário foi revertida pelo controle final: no backend, privilégios padrão de funções dão EXECUTE explicitamente a `anon`, e a migration revogava apenas de `PUBLIC`. Na correção desta PR, o SQL original da 0106 (ainda não implantado) passa a revogar também de `anon` antes de conceder a `authenticated`; o SHA-256 administrativo foi recalculado. A função `SECURITY DEFINER` e a política RLS para usuários autenticados exigem contraprova e revisão do modelo de autorização antes da liberação operacional.
