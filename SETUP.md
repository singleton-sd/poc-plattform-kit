# SETUP - human checklist

## 1. GitHub

- [x] Repo exists: `https://github.com/singleton-sd/poc-plattform-kit` (SSH: `git@github-personal:singleton-sd/poc-plattform-kit.git`; personal remotes use the `github-personal` SSH host alias)
- [x] Push `main` from `C:\00Personal\singleton-sd\poc-plattform-kit`
- [ ] Branch protection on `main` (solo-repo policy - see below)
- [ ] Optional ruleset for `feature/*` branch naming (see below)
- [ ] Connect repo in [Cursor Integrations](https://cursor.com/dashboard/integrations)

### Solo-repo branch protection (locked)

This is a solo GitHub identity repo. GitHub forbids self-approve, so do not require approving reviews.

**Protect `main`:**

1. Open the repo -> **Settings** -> **Rules** -> **Rulesets** (or classic **Branches**).
2. Require a pull request before merging; **require status checks** (CI workflows) to pass.
3. Do not require approving reviews (blocks the same human/AI identity that authored the PR).
4. Block force pushes and deletions; disallow direct pushes to `main`.
5. **Human merge only** - agents never merge or review other agents' work. Connected review bots leave PR comments; the human validates the test plan and merges.

**Committed releases via the `singleton-release` GitHub App (ruleset bypass):**

Protected default branches block `GITHUB_TOKEN` pushes on Free orgs (GitHub
Actions integration bypass is unavailable). `release.yml` bumps per-package
`package.json` versions, updates `CHANGELOG.md`, commits
`chore(release): Release package versions [skip ci]`, tags, and pushes that commit to
`main`. Authentication is a **dedicated GitHub App** (`singleton-release`)
whose installation is on the default-branch ruleset **bypass list**. It
replaces the `github-automation-pat` machine-user bypass. After this
workflow is on `main`, remove the PAT owner from the bypass list. The PAT
secret may remain in org devtools Key Vault `ssd-devtools-kv-prod-ae` for
other repos until they migrate; this repo’s OIDC principal no longer needs
Key Vault Secrets User on that vault for release.

| Artifact | Name | Scope |
| --- | --- | --- |
| Workflow | `release.yml` | On merge to `main`: `prepare` bumps changed packages, commits and tags locally (no credentials); `push` checks that and pushes main + tags atomically, reconciles GitHub Releases; `dispatch` starts deploys only for tagged packages |
| GitHub App | `singleton-release` | Installed on `singleton-sd`; **Contents** read/write (commits, tags, Releases), **Actions** read/write (`workflow_dispatch`), **Metadata** read |
| Variable | `RELEASE_APP_ID` | Numeric GitHub App id (repository or org Variable) |
| Variables | `AZURE_RELEASE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`, `AZURE_RELEASE_KEY_VAULT_NAME` | Key Vault over GitHub OIDC (main only) for the App private key, read by `singleton-sd/.github/actions/release-app-token@v1` (singleton-sd/.github#110) |
| Secret | `RELEASE_APP_PRIVATE_KEY` | Transition fallback only, used when all four Azure variables are empty. Never a PAT |
| Loop skip | commit message | Skip `[skip ci]` / `chore(release):` only — **not** by `github.actor` |
| Deploy version | git tag + bumped `package.json` | `deploy-api.yml` / `deploy-web.yml` set `APP_VERSION` / `NEXT_PUBLIC_APP_VERSION` from the tag and check out that commit |

The App key never shares a job with repo or dependency code
(singleton-sd/.github#118). `prepare` (`contents: read`, no secrets, no
`id-token`) runs `pnpm install` and `release-changed.mjs --prepare`, which
bumps, refreshes the OpenAPI client after an API bump, writes the changelogs,
commits and tags locally, and uploads `plan.json`, a git bundle and the tags
that still lack a GitHub Release. `push` (`id-token: write`) runs no repo
code: it checks the bundle with bash, git and jq (one release commit by
`singleton-release[bot]` on the prepared commit, the exact message, annotated
tags for exactly the planned packages, package.json changes limited to the
version, the prepared commit already on `main`, `CHANGELOG.md` and the client
changelog Markdown only gaining lines, the client changelog JSON only gaining
a first entry for the new version, and after an API bump `openapi.json`
changing only `info.version`; nothing else may change), then mints the App
token (`contents: write`, this repository only), pushes main and the tags in
one atomic push and creates missing GitHub Releases. `dispatch` runs no repo code: the job `GITHUB_TOKEN`
(`actions: write`) `workflow_dispatch`es production deploys for tagged
packages only; they do not trigger on tag push. The workflow **never** falls
back to `GITHUB_TOKEN` for the push to `main` or for tags. Checkout uses
`persist-credentials: false`. If `push` fails after a newer merge (non
fast-forward), the queued run releases that newer `main`; if that merge was
a `[skip ci]` commit, run Release from **Actions → Release → Run workflow**
on `main`. If `push` fails after its push landed (for example while
reconciling Releases), use **Re-run failed jobs**: `push` sees the planned
tags already on the release commit on `main`, skips the push, and still
reconciles Releases and dispatches deploys.

**One-time App + ruleset setup:**

1. Create org GitHub App `singleton-release` (owner `singleton-sd`) with
   Contents R/W, Actions R/W, Metadata R. Install it on this repository.
2. Set repository Variable `RELEASE_APP_ID` and Secret
   `RELEASE_APP_PRIVATE_KEY`.
3. **Settings → Rules → Rulesets** → default-branch ruleset → **Bypass
   list → Add bypass** → select the **GitHub App** `singleton-release` →
   **Always bypass**.
4. After merge, remove the `github-automation-pat` machine user from the
   same bypass list.

**Tags vs branch rulesets:** existing rulesets target `branch` /
`~DEFAULT_BRANCH` / `refs/heads/main`. Do **not** apply branch rulesets to
tags, and do not add a tag ruleset that requires a pull request. If you add a
tag ruleset, allow GitHub Actions to create tags and only block force-updates
or deletions.

Live release notes: GitHub Releases plus root `CHANGELOG.md` (CI prepends
each bump).

### Branch naming (agents + optional GitHub rules)

**Convention (primary - agents follow the "GitHub-native engineering workflow" section of `AGENTS.md`):**

```
<type>/<issue-number>-<kebab-title>
```

Example: `feat/184-support-ticket-api`. `<type>` is a conventional-commit
prefix (`feat`, `fix`, `docs`, `chore`, `refactor`, `test`, etc.).

**Workspace layout (locked):** open a parent folder in Cursor that contains the clone and issue worktrees:

```text
plattform-kit/                 <-- Open this
  repo/                        <-- git clone (main only)
  worktrees/<issue-number>-<kebab-slug>/
```

Create worktrees with `pnpm worktree:add -- -Issue <n> -Type <type> -Slug <kebab>` (Windows/PowerShell) or `./scripts/add-worktree.sh --issue <n> --type <type> --slug <kebab>` (macOS / Linux / Docker / Cloud - see `AGENTS.md`). The parent folder can live anywhere on any OS, e.g. `~/dev/singleton-sd/plattform-kit/` on macOS or `/workspace/plattform-kit/` in a container. Do not create `poc-plattform-kit-wt-*` siblings next to other projects.

Legacy ClickUp-tracked tickets (existing `feature/<clickup-task-id>-...` /
`hotfix/<clickup-task-id>-...` branches only): `-TaskId <id>` /
`--task-id <id>` remain as aliases - see the "Legacy ClickUp workflow" section of `AGENTS.md`.
workflow. Do not use them for new work.

**Where to click in GitHub (optional enforcement):**

1. Open the repo -> **Settings** -> **Rules** -> **Rulesets**.
2. **Protect `main`:** as above (CI + human merge; no required approvals).
3. **Optional branch-name pattern:** New ruleset targeting
   `refs/heads/{feat,fix,docs,chore,refactor,test}/*`. Prefer documenting the
   convention in `AGENTS.md` and using rulesets as a safety net.
4. Ensure PRs into `main` come from those branches only (agents never merge; humans merge).

## 2. GitHub Issues (primary) and legacy ClickUp - locked locations

Engineering work is tracked in **GitHub Issues** in this repo - see
`docs/github-source-of-truth.md` and the "GitHub-native engineering workflow" section of `AGENTS.md`
workflow. The GitHub Project view (issue tracking board) is set up per
[#172](https://github.com/singleton-sd/poc-plattform-kit/issues/172).

The ClickUp locations below remain real for **business/commercial
planning** (per `docs/github-source-of-truth.md` section 1) and for finishing out
tickets already tracked in ClickUp Delivery until
[#177](https://github.com/singleton-sd/poc-plattform-kit/issues/177) /
[#178](https://github.com/singleton-sd/poc-plattform-kit/issues/178) land.
Do not file new engineering work in ClickUp Delivery.

- Existing workflow lists only (space PoC, folder Plattform Kit — do **not** create a new space/list):
  - **Delivery** (implementation / AI loop): https://app.clickup.com/90161394355/v/li/901616287298 (`901616287298`)
  - **Ideas & Discovery** (unresolved ideas, briefs, spikes): https://app.clickup.com/90161394355/v/li/901616397764 (`901616397764`)
  - **Human & Operations** (real manual actions): https://app.clickup.com/90161394355/v/li/901616397767 (`901616397767`)
- `scripts/clickup.ps1` / `scripts/clickup.sh` default to Delivery. Use `-ListId` / `--list-id` (or `CLICKUP_LIST_ID`) for the other two.
- **Architecture Doc:** https://app.clickup.com/90161394355/docs/2kz0kcnk-1416
- **Decisions / Docs folder:** https://app.clickup.com/90161394355/v/f/901610744236/90165834867 (`folder_id=901610744236`)
- Delivery statuses: **BACKLOG**, **TO DO**, **IN PROGRESS**, **READY FOR AI**, **READY FOR REVIEW**, **READY FOR HUMAN**, **COMPLETE**
- Ideas & Discovery / Human & Operations statuses: **TO DO**, **IN PROGRESS**, **COMPLETE** only (no Claim Token / AI loop)
- Ticket template includes acceptance criteria, tests (no repository marker needed - single-repo workspace)
- [ ] Connect ClickUp -> Cursor (App Center + Cursor API key); default repo = this GitHub repo

## 3. Agent automations

**GitHub-native (primary):**

- [ ] Implementer: pick an agent-ready GitHub Issue -> branch/worktree + open PR (`Closes #N`) is the claim -> **PR hygiene** (CI + mergeable + feedback labels) -> `pnpm pr:gate -- --pr <n>` applies `ready-for-human`
- [ ] Review bots: inspect open PRs and leave findings on GitHub; agents do not review other agents' work
- [ ] Human: follow the PR test plan, leave feedback, and merge only after CI and actionable bot findings are resolved - merging closes the linked issue automatically
- [ ] PR hygiene labels (`needs-rebase`, `ci-failed`, `has-feedback`, `preview-blocked`, `ready-for-human`) from `.github/workflows/pr-hygiene.yml` - see `docs/pr-pipelines.md` / `AGENTS.md`

**Legacy ClickUp (existing ClickUp-tracked tickets only, see the "Legacy ClickUp workflow" section of `AGENTS.md`):**

- [x] Agents use REST [`scripts/clickup.ps1`](scripts/clickup.ps1) + `CLICKUP_API_TOKEN` (not ClickUp MCP for routine ops)
- [ ] Implementer: pick tickets in **READY FOR AI** -> claim via `scripts/clickup.ps1 claim` -> **IN PROGRESS** -> PR -> **PR hygiene** (CI + mergeable) -> **READY FOR REVIEW**
- [ ] Assignment / Claim Token only when claiming work - not when browsing
- [x] Merge automation: merged ClickUp-tracked branches set ClickUp to **COMPLETE** via OIDC -> Key Vault (`clickup-api-token`) -> ClickUp REST (no-op for GitHub-native branches)

## 4. Azure

**Subscription:** **ssd-poc-plattform-kit** / `7b8343d7-969f-4b71-8864-b7925e7fae30`  
**Tenant:** `9a0e57d7-e58e-4e8b-814d-037cd7d9015c`  
**Resource group:** `rg-poc-plattform-kit` (region `australiaeast`; SWA Free in `eastasia`)  
**IaC:** [`infra/`](./infra/) - `./infra/deploy.sh`

### Locked: cost + naming

- **Cost:** cheapest SKUs that still work - Neon (PoC) / Azure Database for PostgreSQL Flexible Server (shared), Container Apps **Consumption** for production API (`ssd-pocpk-aca-api-dev-ae`, minReplicas **0** / max 2 — scale to zero), SWA **Free** for the product app, GitHub Pages for marketing, Service Bus **Standard** (topics; not Premium), Key Vault **Standard**, App Configuration **Free**, ACR **Basic**, Container Apps **Consumption** (API + web PR previews + OpenFGA).
- **Naming (new resources):** CAF `{org}-{app}-{resource}-{env}-{region}` -> e.g. `ssd-pocpk-kv-dev-ae`, `ssd-pocpk-appcs-dev-ae`, `ssd-pocpk-mkt-dev-ae`. ACR is alphanumeric-only: `ssdpocpkacrdevae`.
- **Legacy live names** (`pocpk-*-si5fhs6dvxiha`) stay as-is (renames recreate). See alias table in [`infra/README.md`](./infra/README.md).

### Custom domains (locked) - DNS in AWS Route53

Public hostnames under `singletonsd.com` (DNS stays in **AWS**; Azure only gets CNAMEs / validation TXT):

| Hostname | Surface | Target |
| --- | --- | --- |
| `plattform-kit.poc.singletonsd.com` | Marketing | GitHub Pages (`singleton-sd.github.io`) |
| `app.plattform-kit.poc.singletonsd.com` | Web app (PWA/SPA) | SWA `pocpk-web-si5fhs6dvxiha` (Free) |
| `api.plattform-kit.poc.singletonsd.com` | Nest API | Container Apps `ssd-pocpk-aca-api-dev-ae` (Consumption; see [`docs/aca-api-cutover-303.md`](./docs/aca-api-cutover-303.md)) |

PR / preview URLs: marketing is `/pr-preview/pr-<n>/` on the Pages custom domain; production web stays on `*.azurestaticapps.net`; API and web PR previews stay on `*.azurecontainerapps.io`. API CORS / Auth.js redirects allow this repo's **app** SWA instance prefix (`https://kind-rock-0f409fe00*.azurestaticapps.net`) plus ACA web preview hosts (`ssd-pocpk-aca-web-pr-<n>-ae`) via `CORS_ORIGINS` / App Config `app:cors:origins` (see [docs/sso.md](./docs/sso.md)). Keycloak Auth.js callback stays on the API host; SPA OIDC redirect URIs need exact preview origins (no wildcard). Marketing Pages previews do not need Keycloak redirects.

#### Route53 checklist (zone `singletonsd.com` or delegated `poc.singletonsd.com`)

After Azure default hostnames are known (see provisioned table / `az` outputs):

| Record | Type | Value |
| --- | --- | --- |
| `plattform-kit.poc` | CNAME | `singleton-sd.github.io` (GitHub Pages — see [`docs/dns-route53.md`](./docs/dns-route53.md)) |
| `app.plattform-kit.poc` | CNAME | web SWA default hostname (e.g. `kind-rock-....azurestaticapps.net`) |
| `api.plattform-kit.poc` | CNAME | ACA FQDN for `ssd-pocpk-aca-api-dev-ae` |
| (as prompted by Azure) | TXT | SWA / ACA domain validation |

Then bind custom domains + managed certs in Azure for **app SWA and API only** (`az staticwebapp hostname set`, Container App hostname bind). Marketing TLS is GitHub Pages. Do not move the zone to Azure DNS.

Exact live CNAME/TXT values and reusable apply scripts:
[`docs/dns-route53.md`](./docs/dns-route53.md) / [`infra/custom-domains.pocpk.json`](./infra/custom-domains.pocpk.json).

```powershell
powershell -File ./scripts/apply-route53-dns.ps1
powershell -File ./scripts/bind-custom-domains.ps1
```

Copy the JSON config to onboard another domain later (see `docs/dns-route53.md`).

### Provisioned (2026-08-04)

| Kind | Name | URL / notes | SKU |
| --- | --- | --- | --- |
| Neon PostgreSQL (PoC) | project `round-union-05852948` / `neondb` | Key Vault `database-url` (+ `database-url-unpooled`); Azure SQL removed ([#292](https://github.com/singleton-sd/poc-plattform-kit/issues/292)) | Neon |
| Container App (API production) | `ssd-pocpk-aca-api-dev-ae` | https://api.plattform-kit.poc.singletonsd.com | Consumption min0/max2 |
| Static Web App (app) | `pocpk-web-si5fhs6dvxiha` | https://app.plattform-kit.poc.singletonsd.com (default: `....azurestaticapps.net`) | Free |
| GitHub Pages (marketing) | `gh-pages` branch in this repo | https://plattform-kit.poc.singletonsd.com (PR previews: `/pr-preview/pr-<n>/`) | Free |
| Static Web App (marketing, leftover) | `ssd-pocpk-mkt-dev-ae` | Delete **after** Pages DNS/TLS cutover — see [`docs/dns-route53.md`](./docs/dns-route53.md) | Free |
| Service Bus | `pocpk-sb-si5fhs6dvxiha` | `pocpk-sb-si5fhs6dvxiha.servicebus.windows.net` | Standard |
| Key Vault | `ssd-pocpk-kv-dev-ae` | https://ssd-pocpk-kv-dev-ae.vault.azure.net/ | Standard |
| App Configuration | `ssd-pocpk-appcs-dev-ae` | https://ssd-pocpk-appcs-dev-ae.azconfig.io | Free |
| Container Apps Env | `ssd-pocpk-cae-dev-ae` | API + web **PR previews** | Consumption |
| Log Analytics | `ssd-pocpk-law-dev-ae` | Required by CAE | PerGB2018 |
| ACR | `ssdpocpkacrdevae` | `ssdpocpkacrdevae.azurecr.io` | Basic |
| Ephemeral ACA | `ssd-pocpk-aca-pr-<n>-ae` | created/deleted by `preview-api.yml` | Consumption |
| Ephemeral ACA (web) | `ssd-pocpk-aca-web-pr-<n>-ae` | created/deleted by `preview-web.yml` | Consumption |

Topics: `tenant.events`, `single-sign-on.events`, `permissions.events`, `subscriptions.events`, `contact.events`, `support.events`, `audit.events`, `reporting.events`, `notifications.events`. Consumers `audit` / `reporting` / `support` / `notifications` on publishing topics; trail consumers `audit` / `reporting` / `support` on `notifications.events`. Queue: `notifications.send` (explicit send commands).

### Secrets + configuration (locked)

| Layer | Store | Rule |
| --- | --- | --- |
| **Secrets** | Azure Key Vault `ssd-pocpk-kv-dev-ae` | Passwords, connection strings, SWA deploy token, ACR admin, Keycloak client secrets, notification provider keys. Never in git or GitHub Actions secrets. |
| **App configuration** | Azure App Configuration `ssd-pocpk-appcs-dev-ae` | Non-secret settings + **Key Vault references** for secret values (not inline secrets). |
| **CI/CD** | GitHub Actions **OIDC** -> Azure (web/API); **GitHub Pages** `GITHUB_TOKEN` (marketing) | Azure-hosted workflows log in with federated creds, then `az keyvault secret show` / App Config at **job runtime**. Marketing Pages (`pages.yml`) is not an Azure resource and deploys with `GITHUB_TOKEN` to `gh-pages`. |

| Layer | Choice |
| --- | --- |
| AuthN + coarse roles | Keycloak OIDC via **SingleSignOn** (e.g. tenant-admin, support-agent) |
| Fine-grained authZ | **Permissions** pillar - `Check(subject, action, resource)` |
| Engine (PoC) | **OpenFGA** (Zanzibar/ReBAC) on **Azure Container Apps Consumption** |
| Avoid unless insisted | Auth0 FGA / Permit.io (extra vendor); flat SQL ACLs alone (harder to scale relationships) |

Other pillars call Permissions (sync HTTP or cache); never embed authZ rules in Contact/etc. Optional permission-denial events -> Audit.

**Key Vault secret names (not values):** `database-url`, `database-url-unpooled`, `servicebus-connection-string`, `swa-deployment-token`, `acr-admin-username`, `acr-admin-password`, `acr-login-server`, `forwardemail-api-key`, `sms-gateway-username`, `sms-gateway-password`, `whatsapp-cloud-access-token`, `appinsights-connection-string`, `auth-secret`, `keycloak-client-secret`, `chromatic-project-token`, `clickup-api-token`, `openfga-database-url`, `openfga-database-url-unpooled`. Leftover `azure-ad-client-secret` / `swa-marketing-deployment-token` may remain until rotated/deleted (manual).

**Org devtools Key Vault** (`ssd-devtools-kv-prod-ae`, subscription Singleton SD — CI/provision only, not app runtime): this repo’s release workflow no longer reads `github-automation-pat`. See **Committed releases via the `singleton-release` GitHub App** above.

**Keycloak / Auth.js (App Config -> Nest env):** plain `app:keycloak:issuer` / `clientId` / `apiAudience` / `swaggerScope`; KV refs `secret:auth-secret` -> `AUTH_SECRET`, `secret:keycloak-client-secret` -> `KEYCLOAK_CLIENT_SECRET`. Do not put these secrets on App Service app settings. Client IDs come from Singleton Auth — never hardcode them.

**Telemetry:** shared App Insights + LAW - see [`docs/telemetry.md`](docs/telemetry.md) / ClickUp Architecture Doc.

**GitHub Actions - allowed identifiers only (repository Variables, not Secrets):**

| Variable | Purpose |
| --- | --- |
| `AZURE_CLIENT_ID` | OIDC app registration application (client) ID |
| `AZURE_TENANT_ID` | Entra tenant ID |
| `AZURE_SUBSCRIPTION_ID` | Azure subscription ID (app resources; OIDC login default) |
| `RELEASE_APP_ID` | `singleton-release` GitHub App id (release.yml; fail if missing) |

**GitHub Actions secret (release only):** `RELEASE_APP_PRIVATE_KEY` — PEM for
the `singleton-release` App. Do not store PATs, SWA tokens, or connection
strings as GitHub Secrets.

App registration: `ssd-pocpk-gha-oidc-dev` with federated credentials. Prefer **ID-form** subjects (`repo:ORG@ORG_ID/REPO@REPO_ID:pull_request` / `:ref:refs/heads/main`); classic `repo:org/repo:...` subjects may remain for compatibility. **FIC subject must match JWT `sub` exactly.** Roles: **Contributor** on RG (ACA API production + API/web preview deploy), **Key Vault Secrets User** on `ssd-pocpk-kv-dev-ae` (app runtime + `acr-admin-*`), **App Configuration Data Reader**. Release uses the `singleton-release` App (not Key Vault Secrets User on `ssd-devtools-kv-prod-ae`). Production ACA Bicep (`infra/container-apps-api-prod.bicep`) also creates MI role assignments on Key Vault + App Configuration — grant the OIDC SP **Role Based Access Control Administrator** (or **User Access Administrator**) scoped to those two resources (Contributor alone cannot `Microsoft.Authorization/roleAssignments/write`), or create those assignments once with a bootstrap Owner identity. ACR push uses OIDC -> KV `acr-admin-*` (not AcrPush / not GitHub Secrets).

**Do not** store `AZURE_STATIC_WEB_APPS_API_TOKEN`, `AZURE_CREDENTIALS`, connection strings, passwords, or deploy tokens in GitHub Secrets.

### Notifications pillar (locked)

| Channel | Provider | Adapter |
| --- | --- | --- |
| Email | [Forward Email API](https://forwardemail.net/en/email-api) | `EmailProvider` |
| SMS | [android-sms-gateway](https://github.com/capcom6/android-sms-gateway) | `SmsProvider` |
| WhatsApp | Meta WhatsApp Cloud API (default; swappable) | `WhatsAppProvider` |

Consumes domain events + queue `notifications.send`; publishes `notification.sent` / `notification.failed` on `notifications.events`. Non-secret App Config: provider base URLs, WhatsApp phone-number-id, Graph API version (secrets only as KV references).

### Marketing connectors (locked)

Decap `/admin` login uses the shared cms-auth gateway at `https://api.singletonsd.com` (`auth_endpoint: v1/cms-auth/auth`). The brochure Contact form uses shared [`PostKit`](https://github.com/singleton-sd/post-kit) through `PUBLIC_POSTKIT_API_BASE_URL`. Platform Kit does not deploy a marketing OAuth or email Function.

| Surface | Rule |
| --- | --- |
| Local | Pull from KV / App Config. Do not commit secrets. `.env` is optional gitignored cache. |
| GitHub Actions | OIDC -> Azure login -> Key Vault / App Config at runtime. |
| App Service / SWA / Container Apps | Prefer App Configuration provider + KV references for secrets. |

- [x] CLI identity can see the subscription
- [x] Core deploy succeeded - App Service, SWA Free, Service Bus Standard (relational DB is Neon / Key Vault `database-url*`, not Azure SQL)
- [x] Key Vault `ssd-pocpk-kv-dev-ae` provisioned; SB/SWA/Neon secrets in KV
