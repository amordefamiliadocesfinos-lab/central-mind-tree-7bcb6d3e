#!/usr/bin/env bash
set -euo pipefail
test "$CRM_P2_DISPOSABLE_ONLY" = YES
test -z "${SUPABASE_ACCESS_TOKEN:-}"
test -z "${SUPABASE_DB_URL:-}"
test -z "${SUPABASE_PROJECT_REF:-}"
test -z "${SUPABASE_SERVICE_ROLE_KEY:-}"
WORKSPACE="$(mktemp -d /tmp/crm-p2-disposable-XXXXXXXX)"
export CRM_P2_WORKSPACE="$WORKSPACE"
trap 'cd "$WORKSPACE" && supabase stop --no-backup >/dev/null 2>&1 || true; rm -rf "$WORKSPACE"' EXIT
cd "$WORKSPACE"
supabase --version
supabase init --yes >/dev/null
sed -i 's/^project_id = .*/project_id = "crm-p2-isolated-lab"/' supabase/config.toml
grep -q '^project_id = "crm-p2-isolated-lab"$' supabase/config.toml
supabase start >"$WORKSPACE/start.private" 2>&1 || { echo 'Local stack startup failed; no remote fallback'; exit 1; }
supabase status -o env > "$WORKSPACE/status.private"
chmod 600 "$WORKSPACE/status.private"
python3 "$GITHUB_WORKSPACE/supabase/tests/crm_p2_disposable_http.py"
if [ "${CRM_P3_LAB_ONLY:-}" = YES ]; then
  node "$GITHUB_WORKSPACE/supabase/tests/crm_p3_connected.test.mjs"
fi

if [ "${CRM_P35_LAB_ONLY:-}" = YES ]; then
  test "${CRM_P3_LAB_ONLY:-}" = YES
  cd "$GITHUB_WORKSPACE/supabase/tests/crm_p3_browser_lab"
  node review-connected.test.mjs
fi

if [ "${CRM_PRE_P4_INBOUND_LAB_ONLY:-}" = YES ]; then
  test "${CRM_P3_LAB_ONLY:-}" = YES
  node "$GITHUB_WORKSPACE/supabase/tests/crm_pre_p4_inbound.test.mjs"
fi
