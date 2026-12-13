#!/usr/bin/env bash
set -euo pipefail

: "${CLOUDFLARE_API_TOKEN:?Set the CLOUDFLARE_API_TOKEN repository secret}"
: "${CLOUDFLARE_ACCOUNT_ID:?Set the CLOUDFLARE_ACCOUNT_ID repository secret}"
export TF_VAR_account_id="$CLOUDFLARE_ACCOUNT_ID"

# Avoid deploying a queued rerun of an older commit.
if [[ "${GITHUB_ACTIONS:-}" == true ]]; then
  head=$(git ls-remote --exit-code origin refs/heads/main | cut -f1)
  if [[ "$head" != "$GITHUB_SHA" ]]; then
    echo "Skipping superseded revision."
    exit 0
  fi
fi

terraform -chdir=infra apply -input=false -auto-approve
database_id=$(terraform -chdir=infra output -raw database_id)
node scripts/bind-db.mjs "$database_id"
npm run db:migrate:remote
npx --no-install wrangler deploy
