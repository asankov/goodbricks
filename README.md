# LEGO Tracker

A React board and wishlist backed by a Cloudflare Worker and D1. The Worker
serves the Vite build and handles `GET` and `PUT /api/collection`. Each
Cloudflare Access email has a separate collection. The Worker reads the
identity from the runtime Access context and rejects requests without an email.

## Local development

Use Node.js 24 LTS and npm.

```sh
npm ci
npm run dev
```

Open the Vite URL (normally http://localhost:5173). Vite proxies API calls
to Wrangler on port 8787. The dev script applies local migrations before
starting both servers. Wrangler simulates the developer identity configured
in `wrangler.jsonc`. Keep the development servers local. Local data lives
under `.wrangler/state` and is separate from the remote database.

If this browser has a collection from the old version on the same origin,
choose **Import into my account** before adding any sets. This option is
available only before the account's first save. The old browser copy stays
intact. Card display preferences remain local.

Edits autosave after a short pause. Wait for **Saving…** to clear before
closing the tab. Each write replaces both lists atomically and must match
the last loaded revision. If another tab saves first, export your edits
before reloading and reconcile them manually. The API limits the serialized
request to 1,900,000 bytes per collection.

## Checks

```sh
npm run lint
npm test
npm run build
npx wrangler deploy --dry-run
```

Tests use isolated Miniflare databases. The build regenerates Worker types,
checks TypeScript and builds the frontend. Run `npm run preview` after building
to serve the production bundle through local Wrangler.

## Automated deployment

GitHub Actions checks pull requests without Cloudflare credentials. Pushes
to main and manual runs on main also provision and deploy production. Runs
are serialized. Rerun **CI and deploy** on main to retry a failed release.

The two repository Actions secrets are `CLOUDFLARE_ACCOUNT_ID` and
`CLOUDFLARE_API_TOKEN`. Scope the token to the target account with Workers
Scripts, D1 and Access Apps and Policies edit permissions. The account
needs a workers.dev subdomain and a Zero Trust organization with login
configured. The Access policy admits Cloudflare account members only.

Terraform provisions the goodbricks Worker, goodbricks D1 database,
Goodbricks Access application and Goodbricks - account members policy.
Reserve these names for this repository. On each fresh runner Terraform
imports exact name matches and creates missing resources. State stays on
the disposable runner. Renaming a resource can create a new one and leave
the original behind. Keep wrangler.jsonc valid JSON because Terraform and
the deployment script also read it.

The deploy step binds the database UUID in the runner checkout, applies
pending D1 migrations, then publishes the Worker and built site with
Wrangler. Keep migrations compatible with the previous Worker until the
new deployment succeeds. Never commit credentials or Terraform state.
