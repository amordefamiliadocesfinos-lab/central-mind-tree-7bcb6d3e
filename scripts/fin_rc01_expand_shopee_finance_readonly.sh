#!/usr/bin/env bash
# FIN-RC01-D/E: expandir exclusivamente as duas rotas financeiras de leitura.
(
set -euo pipefail
PROJECT=painel-central-integration-hub
REGION=southamerica-east1
SERVICE=integration-hub
API=integration-hub-oauth
ESCROW_TAG=fin-escrow-261221
WALLET_TAG=fin-wallet-261223
ESCROW_OLD=integration-hub-fin-escrow-detail-261223
WALLET_OLD=integration-hub-fin-wallet-261223
REV_SUFFIX=fin-read-4lojas-261223
REV="$SERVICE-$REV_SUFFIX"
ACCOUNTS=f81cb160-badf-4382-863e-b8fd78bdfe7a,8a8ad166-0317-4597-8be6-e43fb46b4d1b,b4027369-5abf-4ac1-ab24-862334fae892,d26c7a30-aa4a-4441-8012-600d70453689
gcloud_service() { gcloud run services describe "$SERVICE" --project="$PROJECT" --region="$REGION" --format=json; }
gateway() { gcloud api-gateway gateways describe "$API" --project="$PROJECT" --location=us-east1 --format='value(apiConfig)'; }
other_traffic() { gcloud_service | jq -cer --arg e "$ESCROW_TAG" --arg w "$WALLET_TAG" '[.status.traffic[] | select(.tag!=$e and .tag!=$w and ((.tag//"")!="" or (.percent//0)>0)) | {revisionName,percent,tag,url}] | sort_by(.tag,.revisionName)'; }
target() { gcloud_service | jq -er --arg t "$1" '.status.traffic[] | select(.tag==$t and (.percent//0)==0) | .revisionName'; }
old_gw="$(gateway)"
old_other="$(other_traffic)"
[[ "$old_gw" == */oauth-fin-wallet-261223-v1 ]]
[[ "$(target "$ESCROW_TAG")" == "$ESCROW_OLD" && "$(target "$WALLET_TAG")" == "$WALLET_OLD" ]]
[[ "$(gcloud_service | jq -er '.status.latestReadyRevisionName')" == "$ESCROW_OLD" ]]
[[ "$(jq -r '[.[] | select((.percent//0)>0) | .percent] | add == 100' <<< "$old_other")" == true ]]
DIGEST="$(gcloud run revisions describe "$ESCROW_OLD" --project="$PROJECT" --region="$REGION" --format='value(status.imageDigest)')"
BASE_IMAGE="$REGION-docker.pkg.dev/$PROJECT/cloud-run-source-deploy/integration-hub"
case "$DIGEST" in
 "$BASE_IMAGE"@sha256:*|"$BASE_IMAGE":fin-escrow-detail-261223@sha256:*) IMAGE="$BASE_IMAGE@${DIGEST##*@}" ;;
 sha256:*) IMAGE="$BASE_IMAGE@$DIGEST" ;;
 *) echo "ABORTADO: imagem imutável da revisão homologada não identificada." >&2; exit 1 ;;
esac
[[ "$IMAGE" =~ @sha256:[0-9a-f]{64}$ ]]
# Verificar que não houve alteração concorrente antes de implantar.
[[ "$(gateway)" == "$old_gw" && "$(other_traffic)" == "$old_other" && "$(target "$ESCROW_TAG")" == "$ESCROW_OLD" && "$(target "$WALLET_TAG")" == "$WALLET_OLD" ]]
# Mesmo container homologado. Herdar segredos, identidade, IAM e demais variáveis.
# O delimitador @ mantém a lista de UUIDs como um único valor.
gcloud run deploy "$SERVICE" --project="$PROJECT" --region="$REGION" --image="$IMAGE" --revision-suffix="$REV_SUFFIX" --no-traffic \
 --update-env-vars="^@^SHOPEE_FINANCE_EVIDENCE_ENABLED=true@SHOPEE_FINANCE_WALLET_ENABLED=true@SHOPEE_FINANCE_EVIDENCE_ACCOUNTS=$ACCOUNTS" --quiet
[[ "$(gateway)" == "$old_gw" && "$(other_traffic)" == "$old_other" && "$(target "$ESCROW_TAG")" == "$ESCROW_OLD" && "$(target "$WALLET_TAG")" == "$WALLET_OLD" ]]
# Ready da revisão isolada pode ser True/Retired antes de receber uma tag.
# latestReadyRevisionName do serviço pode continuar na revisão anterior.
# Confirmar somente os três parâmetros públicos de escopo, sem ler/exibir segredos.
gcloud run revisions describe "$REV" --project="$PROJECT" --region="$REGION" --format=json |
 jq -e --arg accounts "$ACCOUNTS" 'any(.status.conditions[]; .type=="Ready" and .status=="True") and ([.spec.containers[0].env[] | select(.name=="SHOPEE_FINANCE_EVIDENCE_ACCOUNTS" or .name=="SHOPEE_FINANCE_EVIDENCE_ENABLED" or .name=="SHOPEE_FINANCE_WALLET_ENABLED") | {key:.name,value:.value}] | from_entries | .SHOPEE_FINANCE_EVIDENCE_ACCOUNTS==$accounts and .SHOPEE_FINANCE_EVIDENCE_ENABLED=="true" and .SHOPEE_FINANCE_WALLET_ENABLED=="true")' >/dev/null
# Manter URLs das duas tags e todos os percentuais de tráfego padrão.
gcloud run services update-traffic "$SERVICE" --project="$PROJECT" --region="$REGION" --update-tags="$ESCROW_TAG=$REV,$WALLET_TAG=$REV" --quiet
[[ "$(gateway)" == "$old_gw" && "$(other_traffic)" == "$old_other" && "$(target "$ESCROW_TAG")" == "$REV" && "$(target "$WALLET_TAG")" == "$REV" ]]
echo "FINANCEIRO 4 LOJAS: $REV; ESCROW E WALLET 0% DE TRÁFEGO PADRÃO; D11 E GATEWAY INALTERADOS."
)
