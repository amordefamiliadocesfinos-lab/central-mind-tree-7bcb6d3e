#!/usr/bin/env bash
# FIN-RC01-D: deploy Wallet-only read fix; no new service, route, schema or traffic.
(
set -euo pipefail
P=painel-central-integration-hub
R=southamerica-east1
S=integration-hub
TAG=fin-wallet-261223
REV=fin-wallet-dedup-261228
OLD=integration-hub-fin-wallet-diag-261223
ACCOUNTS=f81cb160-badf-4382-863e-b8fd78bdfe7a,8a8ad166-0317-4597-8be6-e43fb46b4d1b,b4027369-5abf-4ac1-ab24-862334fae892,d26c7a30-aa4a-4441-8012-600d70453689
SHA="${1:?Informe o SHA integrado na main.}"
REPO="${HOME}/central-mind-tree-7bcb6d3e"
[[ "$SHA" =~ ^[0-9a-f]{40}$ ]]
SRC="$(mktemp -d)"
trap 'rm -rf "$SRC"' EXIT
service() { gcloud run services describe "$S" --project="$P" --region="$R" --format=json; }
state() { service | jq -cer --arg t "$TAG" '[.status.traffic[] | select(.tag!=$t and ((.tag//"")!="" or (.percent//0)>0)) | {revisionName,percent,tag,url}] | sort_by(.tag,.revisionName)'; }
target() { service | jq -er --arg t "$TAG" '.status.traffic[] | select(.tag==$t and (.percent//0)==0) | .revisionName'; }
active() { gcloud api-gateway gateways describe integration-hub-oauth --location=us-east1 --project="$P" --format='value(apiConfig)'; }
scope_ok() { gcloud run revisions describe "$1" --project="$P" --region="$R" --format=json | jq -e --arg accounts "$ACCOUNTS" 'any(.status.conditions[]; .type=="Ready" and .status=="True") and ([.spec.containers[0].env[] | select(.name=="SHOPEE_FINANCE_EVIDENCE_ACCOUNTS" or .name=="SHOPEE_FINANCE_EVIDENCE_ENABLED" or .name=="SHOPEE_FINANCE_WALLET_ENABLED") | {key:.name,value:.value}] | from_entries | .SHOPEE_FINANCE_EVIDENCE_ACCOUNTS==$accounts and .SHOPEE_FINANCE_EVIDENCE_ENABLED=="true" and .SHOPEE_FINANCE_WALLET_ENABLED=="true")' >/dev/null; }
BEFORE="$(state)"
G="$(active)"
[[ "$G" == */oauth-fin-wallet-261223-v1 && "$(target)" == "$OLD" ]]
[[ "$(service | jq -er '.status.latestCreatedRevisionName')" == "$OLD" ]]
jq -e '([.[]|select((.percent//0)>0)|{revisionName,percent}]==[{"revisionName":"integration-hub-shof12a4-261218","percent":100}]) and any(.[];.tag=="fin-escrow-261221" and .revisionName=="integration-hub-fin-read-4lojas-261223")' <<< "$BEFORE" >/dev/null
scope_ok "$OLD"
git -C "$REPO" fetch origin main
git -C "$REPO" merge-base --is-ancestor "$SHA" origin/main
git -C "$REPO" archive "$SHA" services/integration-hub supabase/functions/_shared/shopee-protocol.mjs | tar -xf - -C "$SRC"
IMAGE="$R-docker.pkg.dev/$P/cloud-run-source-deploy/integration-hub:$REV"
jq -n --arg img "$IMAGE" '{steps:[{name:"gcr.io/cloud-builders/docker",args:["build","-f","services/integration-hub/Dockerfile","-t",$img,"."]}],images:[$img]}' > "$SRC/build.json"
gcloud builds submit "$SRC" --project="$P" --region="$R" --config="$SRC/build.json" --quiet
[[ "$(state)" == "$BEFORE" && "$(active)" == "$G" && "$(target)" == "$OLD" && "$(service | jq -er '.status.latestCreatedRevisionName')" == "$OLD" ]]
# Deploy new revision without attaching the tag; verify scope before enabling it.
gcloud run deploy "$S" --project="$P" --region="$R" --image="$IMAGE" --revision-suffix="$REV" --no-traffic --quiet
scope_ok "$S-$REV"
[[ "$(state)" == "$BEFORE" && "$(active)" == "$G" && "$(target)" == "$OLD" ]]
gcloud run services update-traffic "$S" --project="$P" --region="$R" --update-tags="$TAG=$S-$REV" --quiet
[[ "$(state)" == "$BEFORE" && "$(active)" == "$G" && "$(target)" == "$S-$REV" ]]
echo "WALLET CORRIGIDA: $S-$REV; ESCROW, D11 E GATEWAY INALTERADOS."
)
