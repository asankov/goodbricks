# LEGO Tracker

Open the app to track sets without signing in. Guest builds and wishlists
use this browser's local storage. Choose **Log in** to sign in or create a
Goodbricks account. Usernames are case-insensitive. Passwords must be
12–128 characters. There is no password recovery flow.

By default, signing in moves guest sets into the account. You can opt out
or choose which copy wins for duplicates within each list. The guest copy
is removed only after D1 confirms the save. Logging out revokes the session
and switches back to local storage.

The Worker stores salted scrypt password hashes and hashed 30-day session
tokens in D1. The browser receives a secure HttpOnly cookie. Collections
belong to generated account IDs. Previous Cloudflare Access email collections
remain in D1 and are not linked to self-registered accounts.

## Profiles and friends

Each account has a profile at `/@username`. The username is public. By
default only accepted friends and the owner see the sets on the build board.
Use **My profile** to make those sets public or switch back to friends only.
Notes stay private. Wishlist items are shared only by invitation.

Open **Friends** and enter an exact username to send a request. This page
also lists incoming requests, sent requests and accepted friends. **Timeline**
shows friends’ completed sets, newest first. Moving a build out of Done or
removing it removes its post. Editing notes leaves the post in place.
Existing completed sets use their last update time as an approximation
of completion time. Refresh the timeline to see new activity.

## Building together

Choose **Build together** on a build or wishlist card to invite one friend.
Pending invitations appear above the board and wishlist. Accepting shares
the set and lets both builders update its status once it is on the board.
The owner manages the card and moves wishes to the board. The other
builder sees a shared card in the matching column or wishlist. Shared cards
count toward collection totals but stay out of personal exports.
Accepted partners appear on the owner's profile for friends and on the
owner's timeline posts. Public visitors do not see partner names.

Either person can end the link. Removing a set or ending the friendship
also ends the link. Open boards and wishlists refresh shared activity
every 30 seconds and on focus. Simultaneous edits can cause a revision
conflict, so export unsaved edits before reloading if prompted.

## Local development

Use Node.js 24 LTS and npm.

```sh
npm ci
npm run dev
```

Open the Vite URL (normally http://localhost:5173). Vite proxies API calls
to Wrangler on port 8787. The dev script applies local migrations before
starting both servers. Register a local account to test syncing. Local D1
data lives under `.wrangler/state` separately from production.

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
configured. Production is public. Cloudflare Access is scoped to the
Worker's preview deployments only. Preview URLs are disabled by default.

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
