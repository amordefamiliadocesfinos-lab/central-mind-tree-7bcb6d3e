# E2.7 — Autoridade restrita Core e pré-voo GCP
01/12/2026 | PR #1384 | decisão #1373 commit 5ae7559c79281a8a127f506a207e93d97718e0b4.
CI 46737091062 quatro jobs success, job 142963801230 step 7 build dedicated public receiver and verify default-off isolation success. Core Lovable SELECT: postgres, PG17.6, schema shopee_push_private ausente; RLS habilitada em channel_accounts e shopee_oauth_connections. Supabase MCP get_project id xkskyutmtlhivvpfxkjg retornou permission denied; não contornar. 
Delta SQL 309b5c522f33046539c48448673734be8c826deb: proposta não aplicada, dois papéis NOLOGIN, owner não superuser/nobypassrls, sessão direta runtime executa exclusivamente wrapper privado com verificação session_user e partner 2047685, allowlist vazia default deny, ACL/RLS explícitas. Wrapper SECURITY DEFINER é exceção restrita com owner próprio e search_path vazio, não RPC JWT. Não criar identidade real nesta etapa. Teste 38d744053065b9970039eda5ea93e6cd9ae6faa0 e CI 319f81b00830e95b76fcf5f01016b59d92fed0d4: SET SESSION AUTHORIZATION em PostgreSQL descartável, não login real. Ainda pendentes: CI, revisar todos os privilégios herdados PUBLIC e políticas existentes (inclusive restritivas) no Core, atomicidade de alterações de associação/escopo, credencial login dedicada e prova TLS/pool/session_user, endpoint HTTPS autenticado HMAC e commit real. Não usar service_role nem secret comercial no receptor, não aplicar SQL sem prova e autorização competente. Nenhum schema, role, grant, login ou edge function produtivo criado.
Pré-voo Cloud Shell somente leitura:
```bash
PROJECT=painel-central-integration-hub
REGION=southamerica-east1
gcloud run services list --project="$PROJECT" --region="$REGION" --format='table(metadata.name,status.url)'
gcloud run services describe integration-hub --project="$PROJECT" --region="$REGION" --format='yaml(metadata.name,status.latestReadyRevisionName,status.traffic,spec.template.spec.serviceAccountName,spec.template.spec.containerConcurrency)'
gcloud services list --enabled --project="$PROJECT" --filter='config.name:(run.googleapis.com OR cloudtasks.googleapis.com OR artifactregistry.googleapis.com OR secretmanager.googleapis.com OR cloudbuild.googleapis.com)' --format='value(config.name)'
gcloud artifacts repositories list --project="$PROJECT" --location="$REGION" --format='table(name,format)'
```
Não acessar valores de segredos. Sem custo novo contratado. Próxima ação: validar CI, conferir preflight, resolver autoridade/endpoint com acesso oficial, reconciliar merge. Nenhuma implantação ou ativação Live Push.