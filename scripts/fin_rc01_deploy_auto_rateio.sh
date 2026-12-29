#!/usr/bin/env bash
# FIN-RC01: Existing Cloud Run service + finance tag; no gateway, D11, IAM or push changes.
# Run only after the migration (disabled by default) and Core Edge are installed.
(
set -euo pipefail
P=painel-central-integration-hub
R=southamerica-east1
S=integration-hub
TAG=fin-wallet-261223
REV=fin-wallet-auto-261229
JOB=fin-rc01-auto-rateio
OLD=integration-hub-fin-wallet-dedup-261228
SHA="${1:?Informe o SHA integrado na main.}"
REPO="${HOME}/central-mind-tree-7bcb6d3e"
[[ "$SHA" =~ ^[0-9a-f]{40}$ ]]
SRC="$(mktemp -d)"
trap 'rm -rf "$SRC"' EXIT
service(){ gcloud run services describe "$S" --project="$P" --region="$R" --format=json; }
state(){ service | jq -cer --arg t "$TAG" '[.status.traffic[] | select(.tag!=$t and ((.tag//"")!="" or (.percent//0)>0)) | {revisionName,percent,tag,url}] | sort_by(.tag,.revisionName)'; }
target(){ service | jq -er --arg t "$TAG" '.status.traffic[] | select(.tag==$t and (.percent//0)==0) | .revisionName'; }
active(){ gcloud api-gateway gateways describe integration-hub-oauth --location=us-east1 --project="$P" --format='value(apiConfig)'; }
A=f81cb160-badf-4382-863e-b8fd78bdfe7a,8a8ad166-0317-4597-8be6-e43fb46b4d1b,b4027369-5abf-4ac1-ab24-862334fae892,d26c7a30-aa4a-4441-8012-600d70453689
scope_ok(){ gcloud run revisions describe "$1" --project="$P" --region="$R" --format=json | jq -e --arg a "$A" 'any(.status.conditions[]; .type=="Ready" and .status=="True") and ([.spec.containers[0].env[] | select(.name=="SHOPEE_FINANCE_EVIDENCE_ACCOUNTS" or .name=="SHOPEE_FINANCE_EVIDENCE_ENABLED" or .name=="SHOPEE_FINANCE_WALLET_ENABLED") | {key:.name,value:.value}] | from_entries | .SHOPEE_FINANCE_EVIDENCE_ACCOUNTS==$a and .SHOPEE_FINANCE_EVIDENCE_ENABLED=="true" and .SHOPEE_FINANCE_WALLET_ENABLED=="true")' >/dev/null; }
BEFORE="$(state)"; G="$(active)"
[[ "$G" == */oauth-fin-wallet-261223-v1 && "$(target)" == "$OLD" ]]
[[ "$(service | jq -er '.status.latestCreatedRevisionName')" == "$OLD" ]]
jq -e '([.[]|select((.percent//0)>0)|{revisionName,percent}]==[{"revisionName":"integration-hub-shof12a4-261218","percent":100}]) and any(.[];.tag=="fin-escrow-261221" and .revisionName=="integration-hub-fin-read-4lojas-261223")' <<< "$BEFORE" >/dev/null
scope_ok "$OLD"
# Reuse the existing private Scheduler identity; never grant permissions.
gcloud run services get-iam-policy "$S" --project="$P" --region="$R" --format=json > "$SRC/iam.json"
jq -e '[.bindings[]?.members[]? | select(.=="allUsers" or .=="allAuthenticatedUsers")]|length==0' "$SRC/iam.json" >/dev/null
for loc in "$R" us-east1; do
 gcloud scheduler jobs list --project="$P" --location="$loc" --format=json > "$SRC/jobs-$loc.json"
done
SA="$(jq -ser '[.[][] | select((.httpTarget.uri//"")|contains("/internal/shopee/d11/cycle/run")) | .httpTarget.oidcToken.serviceAccountEmail | select(type=="string")] | unique | if length==1 then .[0] else error("identidade Scheduler D11 nao identificada de modo unico") end' "$SRC/jobs-$R.json" "$SRC/jobs-us-east1.json")"
[[ "$SA" == *@*.iam.gserviceaccount.com ]]
jq -e --arg j "$JOB" 'all(.[];((.name//"")|endswith("/"+$j))|not)' "$SRC/jobs-$R.json" >/dev/null
# Remove inspection files from the build context.
rm "$SRC"/iam.json "$SRC"/jobs-*.json
git -C "$REPO" fetch origin main
git -C "$REPO" merge-base --is-ancestor "$SHA" origin/main
git -C "$REPO" archive "$SHA" services/integration-hub supabase/functions/_shared/shopee-protocol.mjs | tar -xf - -C "$SRC"
IMAGE="$R-docker.pkg.dev/$P/cloud-run-source-deploy/integration-hub:$REV"
jq -n --arg img "$IMAGE" '{steps:[{name:"gcr.io/cloud-builders/docker",args:["build","-f","services/integration-hub/Dockerfile","-t",$img,"."]}],images:[$img]}' > "$SRC/build.json"
gcloud builds submit "$SRC" --project="$P" --region="$R" --config="$SRC/build.json" --quiet
[[ "$(state)" == "$BEFORE" && "$(active)" == "$G" && "$(target)" == "$OLD" && "$(service | jq -er '.status.latestCreatedRevisionName')" == "$OLD" ]]
gcloud run deploy "$S" --project="$P" --region="$R" --image="$IMAGE" --revision-suffix="$REV" --timeout=180s --no-traffic --update-env-vars=SHOPEE_FINANCE_AUTO_ENABLED=true --quiet
scope_ok "$S-$REV"
gcloud run revisions describe "$S-$REV" --project="$P" --region="$R" --format=json | jq -e 'any(.spec.containers[0].env[]; .name=="SHOPEE_FINANCE_AUTO_ENABLED" and .value=="true") and ((.spec.timeoutSeconds // 300)|tonumber)>=150' >/dev/null
[[ "$(state)" == "$BEFORE" && "$(active)" == "$G" && "$(target)" == "$OLD" ]]
gcloud run services update-traffic "$S" --project="$P" --region="$R" --update-tags="$TAG=$S-$REV" --quiet
[[ "$(state)" == "$BEFORE" && "$(active)" == "$G" && "$(target)" == "$S-$REV" ]]
URL="$(service | jq -er --arg t "$TAG" '.status.traffic[]|select(.tag==$t)|.url')"
AUD="$(service | jq -er '.status.url')"
gcloud scheduler jobs create http "$JOB" --project="$P" --location="$R" \
 --schedule='17 */2 * * *' --time-zone='America/Sao_Paulo' \
 --uri="$URL/internal/finance/shopee/rateio/run" --http-method=POST \
 --oidc-service-account-email="$SA" --oidc-token-audience="$AUD" \
 --attempt-deadline=150s --max-retry-attempts=0 --quiet
gcloud scheduler jobs run "$JOB" --project="$P" --location="$R"
[[ "$(state)" == "$BEFORE" && "$(active)" == "$G" && "$(target)" == "$S-$REV" ]]
echo "ROTINA FINANCEIRA INSTALADA; D11, ESCROW E GATEWAY PRESERVADOS. BAIXAS AGUARDAM ATIVAÇÃO SQL."
)
