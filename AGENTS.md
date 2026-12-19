# AGENTS.md - poc-plattform-kit

## Agent rules (read first)

Read `.cursor/rules/00-baseline.mdc` and `.cursor/rules/review-lessons.mdc`
before starting.

- Never rebase.
- Never force-push (including `--force-with-lease`).
- Bring in `origin/main` with `git merge` only.
- One commit and one push per round, at most 3 rounds.
- Never `[skip ci]`, `--no-verify` or `SKIP_PREPUSH`.
- Agents never add or remove labels. Run the handoff gate only as
  `pnpm pr:gate -- --pr <n> --no-label`.
- Wait for the automatic bot reviews and never post bot commands.
- PR says `Closes #N`.
- Agents never merge, approve or enable auto-merge.

These match `docs/github-source-of-truth.md` §3 and §6.

## Engineering source of truth (read first)

The repository has migrated engineering delivery from ClickUp to GitHub
(tracking issue [#170](https://github.com/singleton-sd/poc-plattform-kit/issues/170)).
**[`docs/github-source-of-truth.md`](docs/github-source-of-truth.md) is the
authoritative policy** for engineering system ownership, the engineering
lifecycle, agent-ready criteria, issue dependency/parallel-execution rules,
issue/branch/worktree/PR relationships, and the public-repository safety
boundary. Read it before starting new engineering work.

**All new engineering work uses the [GitHub-native engineering
workflow](#github-native-engineering-workflow-primary) section below** — it
implements that policy operationally (claiming, branch/worktree naming,
merge/push/PR, parallel-agent and blocked-work rules, review feedback,
completion). GitHub Issues, not ClickUp, are the primary work identifier.

The [Legacy ClickUp workflow](#legacy-clickup-workflow-existing-clickup-tracked-tickets-only)
section further down describes the pre-migration workflow. It remains the
operative mechanics **only** for existing ClickUp-tracked tickets (branches
already named `feature/<clickup-task-id>-...` / `hotfix/<clickup-task-id>-...`)
until the migration issues referenced in `docs/github-source-of-truth.md`
sections 8–9 (`#177`, `#178`) land. Do not start new work through it.

## Repo

- GitHub: `singleton-sd/poc-plattform-kit` (`git@github.com:singleton-sd/poc-plattform-kit.git`)
- Local: `C:\00Personal\singleton-sd\plattform-kit\repo` (parent workspace `plattform-kit\` also holds `worktrees\` - see Worktrees)

## GitHub-native engineering workflow (primary)

This section implements [`docs/github-source-of-truth.md`](docs/github-source-of-truth.md)
sections 3, 5, and 6 operationally. Read the policy document for the full rules;
this is the "how" for day-to-day agent execution. Nothing here reads from or
writes to ClickUp.

### Finding and claiming work

1. Work is a **GitHub Issue** in `singleton-sd/poc-plattform-kit`. The issue
   number (`#N`) is the work's identity — do not invent a parallel id.
2. An issue is **agent-ready** only when it meets every condition in
   `docs/github-source-of-truth.md` section 4 (clear goal, scope, acceptance
   criteria, stated constraints, no unresolved open questions) **and** has no
   unresolved `Depends on:` line (section 5). An issue lacking any of that is
   discovery/refinement work, not implementation work — do not start coding
   from it.
3. **Claiming is implicit and exclusive by construction:** an agent claims an
   issue simply by creating a branch/worktree for it and opening a PR against
   it. There is no separate claim-token step. Before starting, check the
   issue for an existing linked open PR (search `is:pr is:open <issue-number>
   in:body` or look for "linked pull requests" on the issue page) — if one
   exists, that work is already claimed; do not start a second, competing
   implementation. If you must abandon claimed work, close your PR (or leave
   a comment saying so) so the issue reads as unclaimed again.
4. Check `Depends on:` / `Blocks:` / `Parent:` lines on the issue (see
   `docs/github-source-of-truth.md` section 5):
   - An unresolved `Depends on: #N` (issue `#N` not yet closed) means **do
     not start** — the issue is not agent-ready yet.
   - Issues with no dependency relationship between them may be worked
     concurrently in separate worktrees/branches, provided their expected
     file sets do not substantially overlap (see **Shared hub files**
     below).
   - Never build on another agent's unmerged branch unless the issue
     explicitly declares that dependency. Always start from `origin/main`.
   - A `Parent: #N` issue is a tracking/umbrella issue, not itself a unit of
     implementation — its children are the actual work.

### Branch naming

```text
<type>/<issue-number>-<kebab-title>
```

Examples: `docs/174-github-native-orchestration-instructions`,
`feat/184-support-ticket-api`, `fix/211-login-redirect`.

`<type>` is a conventional-commit-style prefix (`feat`, `fix`, `docs`,
`chore`, `refactor`, `test`, etc.) matching the primary nature of the
change. Do not use a ClickUp id in a new branch name.

### Worktree bootstrap (required)

**Layout (locked):** open a **parent workspace** folder in your editor, not
the git clone.

```text
<parent>/                      <-- Open this folder
  repo/                        <-- git clone; stays on main
  worktrees/
    <issue-number>-<kebab-slug>/ <-- one worktree per issue
```

Example: `~/dev/singleton-sd/plattform-kit/repo` +
`~/dev/singleton-sd/plattform-kit/worktrees/174-github-native-orchestration-instructions`.

- Worktree folder name = `<issue-number>-<kebab-title>` (branch name without
  the `<type>/` prefix).
- Create every worktree from `origin/main` only, via the helper (do not
  invent sibling `*-wt-*` paths or in-repo `.worktrees/`):

```powershell
pnpm worktree:add -- -Issue 174 -Type docs -Slug github-native-orchestration-instructions
```

macOS / Linux / Docker / Cloud:

```bash
./scripts/add-worktree.sh --issue 174 --type docs --slug github-native-orchestration-instructions
```

(`add-worktree.sh` is plain bash and runs unchanged on macOS; Alpine-based
containers need `apk add bash` first since the script uses bash arrays, not
available under `sh`/`dash`.) `--task-id`/`-TaskId` and `--hotfix`/`-Hotfix`
remain as aliases for legacy ClickUp-tracked worktrees only — see
**Legacy ClickUp workflow** below.

- Then bootstrap dependencies once (the helper runs this unless
  `-SkipBootstrap`/`--skip-bootstrap`):

```bash
pnpm bootstrap:worktree
pnpm bootstrap:worktree -- -QuickCheck   # optional quick check
```

Rationale: worktrees do not share dependencies reliably on Windows;
installing per worktree prevents child-agent stalls from missing
`node_modules`. Do not use manual cross-worktree `node_modules` symlinks.

- Every implementer subagent must use its own worktree.
- Never share a dirty `main` working tree across parallel agents.
- Remove the worktree when the PR is merged or the run is abandoned:

```bash
git worktree remove ../worktrees/<issue-number>-<kebab-slug>
git worktree prune
```

### Repository workflow (fetch, merge, push, PR)

Per `docs/github-source-of-truth.md` section 6:

1. Never work directly on `main`.
2. `git fetch origin` before starting.
3. Create the branch/worktree from `origin/main` (above).
4. Implement. Do not incorporate another agent's unmerged branch unless the
   issue explicitly declares that dependency.
5. Before pushing completed implementation:
   - `git fetch origin`
   - `git merge origin/main` (never rebase; see the conflict playbook below)
   - resolve conflicts
   - run the relevant test suite
6. Push normally. Never force-push, including `--force-with-lease`.
7. Open/update the PR with a GitHub closing keyword linking the issue:

   ```text
   Closes #174
   ```

   Use `Closes`/`Fixes`/`Resolves`, not a plain `#174` reference, so merging
   closes the issue automatically.
8. If `origin/main` changes while CI/review is running and branch
   protection or mergeability requires it, `git fetch origin`, then
   `git merge origin/main` again and push (counts toward the 3-push limit).
9. Humans merge. Agents never approve or merge their own PRs (GitHub
   forbids self-approval on a solo identity anyway). Agents never enable
   auto-merge.

### Review feedback

Connected review bots (CodeRabbit, Cursor Bugbot; ChatGPT Codex Connector where enabled) review
PRs on GitHub; humans may also comment. This is unchanged by the ClickUp
migration — it was already tracker-neutral:

1. After pushing, watch required CI in-session (`gh pr checks --watch`).
2. `pr-hygiene.yml` reactively labels the PR: `needs-rebase` (merge
   conflict), `ci-failed` (required lint/test/build failed), `has-feedback`
   (Bugbot/Copilot/human comment), `preview-blocked` (SWA/ACA/Chromatic
   infra — not a code bounce). Filter with `gh pr list --label <name>`.
   These labels are set by automation. Agents read them and never add or
   remove labels.
3. Address `needs-rebase` via the conflict playbook, `ci-failed` by fixing
   and pushing, `has-feedback` by fetching issue + review comments and
   replying in-thread once resolved.
4. Once none of those three labels apply, run the handoff gate to confirm
   and mark readiness:

   ```bash
   pnpm pr:gate -- --pr <pr-number> --no-label
   ```

   It reports whether the PR is mergeable, required CI is green and no
   review threads are unresolved. Agents run it with `--no-label` and
   report the result in the PR; they never apply `ready-for-human`. See
   the "Enforced PR handoff gate" section of [`docs/pr-pipelines.md`](docs/pr-pipelines.md).
5. Never post `@coderabbitai` or other bot commands. CodeRabbit is
   optional: never wait on its review. For each thread it leaves, fix a
   real defect in the next round, or reply with a short reason, then
   resolve. At most 2 review rounds, within the 3-push limit.
6. Keep the Human Review Brief current: `node scripts/upsert-pr-review-brief.mjs --pr <n>`.
7. Bot or human feedback that requires code changes: fetch the PR tip and
   all feedback, make the change, push (within the push limit), and re-run
   the gate with `--no-label`. There is no separate ticket status to move
   — the labels and the PR itself are the state.

### Completion

Merging the PR (with `Closes #N`) closes the linked issue automatically.
There is no separate "mark complete" step and no ClickUp status write — see
the "Issue closure" section of [`docs/pr-pipelines.md`](docs/pr-pipelines.md)
(GitHub-native).

## Legacy ClickUp workflow (existing ClickUp-tracked tickets only)

Everything in this section applies **only** to tickets already tracked in
ClickUp Delivery (branches named `feature/<clickup-task-id>-...` /
`hotfix/<clickup-task-id>-...`). Do not use it to start new engineering
work — use **GitHub-native engineering workflow** above. This section is
retired by [#177](https://github.com/singleton-sd/poc-plattform-kit/issues/177)
/ [#178](https://github.com/singleton-sd/poc-plattform-kit/issues/178) per
`docs/github-source-of-truth.md` section 8.

- **ClickUp ticket titles:** keep names concise, sentence case, action-first,
  and human-readable. Never append repository identifiers or routing
  metadata to the task name. This is a single-repo workspace
  (Delivery/Ideas & Discovery/Human & Operations all scope to
  `singleton-sd/poc-plattform-kit`), so tickets and their descriptions do
  not need a repository marker at all.

### ClickUp (locked)

Workspace `90161394355`, space PoC, Plattform Kit folder. Use exactly these workflow lists - do not create Web/API/Marketing/pillar-specific lists (those are task classifications: Area / Pillar / Work Type / Execution).

| List | ID | Purpose |
| --- | --- | --- |
| **Delivery** | `901616287298` | Approved implementation work; **claim / AI loop / PR handoff queue** |
| **Ideas & Discovery** | `901616397764` | Unresolved ideas, spikes, design questions |
| **Human & Operations** | `901616397767` | Standalone manual gates (portal setup, billing, human-entered secrets, etc.) |

- **Delivery (claim queue):** https://app.clickup.com/90161394355/v/li/901616287298
- **Architecture Doc:** https://app.clickup.com/90161394355/docs/2kz0kcnk-1416
- **Docs folder:** https://app.clickup.com/90161394355/v/f/901610744236/90165834867 (`folder_id=901610744236`)
- Do not create a separate Platform Kit space or extra workflow lists.
- **Custom fields** on Delivery `901616287298` (claim/handoff):

| Field | Type | UUID | Usage |
| --- | --- | --- | --- |
| **Claim Token** | text | `50a8d70c-e3a6-4bd7-8e3d-7661eaf6e6c7` | Exclusive agent lock: empty = available; non-empty = claimed by that session |
| **Preview URL** | website/link | `978d43d5-e404-4262-98a2-0193ade4736d` | PR / SWA / API preview link when available |
| **Token Estimate** | number | `ab22f8d4-df04-435e-849a-9ca6c23489be` | Set when the task is planned |
| **Token Spent** | number | `be7b08e9-b094-4578-bd0a-49f20af85f3c` | Set when the task is finished |

- **Access (locked):** use REST via [`scripts/clickup.ps1`](scripts/clickup.ps1) (Windows) or [`scripts/clickup.sh`](scripts/clickup.sh) (Linux / Cursor Cloud) + env `CLICKUP_API_TOKEN`. Default `-ListId` is Delivery; pass `-ListId 901616397764` or `901616397767` when creating/listing Ideas & Discovery or Human & Operations. Do not use ClickUp MCP for routine list/get/claim/status/comment - MCP burns a shared rate budget and can lock the workspace for ~10h. On HTTP 429, stop ClickUp calls in that chat (no retries/spin). Custom field writes must use Set Custom Field Value (`.../task/{id}/field/{field_id}`), not Update Task. Bootstrap Claim Token field: [`scripts/ensure-claim-token-field.ps1`](scripts/ensure-claim-token-field.ps1).

### ClickUp statuses

**Delivery** (`901616287298`) - AI claim/handoff:

| Group | Statuses |
| --- | --- |
| Not started | `BACKLOG`, `TO DO` (prefer `BACKLOG` for new unrefined work; `TO DO` retained for compatibility) |
| Active | `IN PROGRESS`, `READY FOR AI` |
| Done | `READY FOR REVIEW`, `READY FOR HUMAN` |
| Closed | `COMPLETE` |

`READY FOR HUMAN` means AI review + PR hygiene passed and a human should merge (or give final approval). It is not a bucket for standalone manual work - put those on **Human & Operations**.

**Ideas & Discovery** / **Human & Operations** use a simpler set only: `TO DO`, `IN PROGRESS`, `COMPLETE`. Do not invent Delivery statuses on those lists.

### AI loop (mandatory)

Agents often share one ClickUp identity (`assignees: ["me"]`), so assignee alone is not a lock. Use **Claim Token** for exclusive pickup. Claim before deep research, planning, or coding (including Plan mode when the user asks to pick up a task).

#### Exclusive claim protocol

**Delivery list only.** Never claim Ideas & Discovery or Human & Operations tasks.

1. Filter candidates via REST: `powershell -File scripts/clickup.ps1 list -Status "READY FOR AI"`. On Linux/Cloud: `./scripts/clickup.sh list "READY FOR AI"`. Script already drops rows with a Claim Token. Prefer oldest / unassigned.
2. Generate `claimToken` = Cursor chat/session id, or `agent-<uuid>` if unknown.
3. Claim: `powershell -File scripts/clickup.ps1 claim -TaskId <id> -ClaimToken <claimToken> -Status "IN PROGRESS"` (implementer). Linux/Cloud: `./scripts/clickup.sh claim <id> <claimToken> "IN PROGRESS"`. Prefer Claim Token only (default); add `-AssignMe` only when an owner must show. Optionally set **Token Estimate** with `field`.
4. `claim` refuses a nonempty foreign Claim Token, then re-fetches and verifies; on mismatch it throws - abort and pick another ticket.
5. Only then read description, plan, and implement (`get` returns description + custom fields).
6. On handoff: `powershell -File scripts/clickup.ps1 status -TaskId <id> -Status "READY FOR REVIEW" -ClearClaim` (Linux: `./scripts/clickup.sh status <id> "READY FOR REVIEW" --clear-claim`). Set **Token Spent** / **Preview URL** via `field` / `preview` when applicable. Prefer **Preview URL** over a ClickUp comment when the only payload is the PR link.

**Browse != claim.** Listing or reading tickets for triage must not set Claim Token, assignee, or status.

**Stale claims.** If a ticket is **IN PROGRESS** with a Claim Token older than ~4h and no PR comment, steward/human may clear the token. Agents must not clear another session's token unless the user asks.

1. **Implementer** runs the exclusive claim protocol on **READY FOR AI** -> implement in a **git worktree** -> open PR -> run **PR hygiene (implementer)** -> set **Preview URL** (PR) -> clear **Claim Token** -> set **READY FOR REVIEW**.
2. **Review bots** (for example Cursor Bugbot or ChatGPT Codex Connector) review the PR on GitHub. Agents do not claim **READY FOR REVIEW** tickets or review other agents' work.
3. Bot or human feedback that needs implementation returns the ticket to **READY FOR AI** for an agent to claim and address.
4. **Human only** reviews the test plan, comments, merges the PR, and sets **COMPLETE**.
5. Agents never approve or merge PRs. No self-review / self-approve (GitHub forbids it on solo identity).
6. **Claim Token + assignment = claiming work.** Never set Claim Token or assignee when merely browsing. Only claim when starting implementation work.

#### PR hygiene (mandatory)

Agents do not get push notifications for conflicts, Bugbot/human PR comments, or CI. After a PR is open, watch required CI in-session (`gh pr checks --watch`) and upsert the **Human Review Brief**. Labels from `pr-hygiene.yml`: `needs-rebase`, `ci-failed`, `has-feedback`, `preview-blocked` (filter with `gh pr list --label ...`). `ci-failed` is required lint/test/build only. `preview-blocked` is SWA/ACA/Chromatic infra and does not bounce ClickUp. Hygiene workflows set labels only — they do not post status comments. Bounce agent-fixable issues to **READY FOR AI**; leave **READY FOR HUMAN** only when mergeable + required checks green + no open actionable feedback. See `docs/pr-pipelines.md`.

##### Implementer (before READY FOR REVIEW)

After push / PR open:

1. `gh pr checks --watch` (or loop-on-ci) until required lint/test/build checks green (or document skip-only failures). Preview/Chromatic red is infra — put it on the brief, do not treat it as a code defect.
2. `gh pr view --json mergeable,mergeStateStatus` -> must be `MERGEABLE` / not `DIRTY`.
3. If dirty: follow **Shared hub files / conflict playbook** below (`git merge origin/main` then `pnpm resolve:conflicts`), push, re-check CI.
4. Upsert the Human Review Brief (`node scripts/upsert-pr-review-brief.mjs --pr <n>`). Do not post hygiene/status comments.
5. Handoff only with `./scripts/clickup.sh handoff <task-id> <pr-number> "READY FOR REVIEW" <claim-token>`. Raw `status` transitions are forbidden for PR-backed work. The CLI gate requires required CI, mergeability, and no unresolved review threads, then upserts the brief and sets Preview URL.
6. Own green CI before handoff; after conflict fixes or follow-up commits, re-run CI before re-handing off. Env/Entra blockers (e.g. AADSTS700213): one ClickUp blocker comment and stop - do not spin. Prefer current Node pin (24); do not default to `ACTIONS_ALLOW_USE_UNSECURE_NODE_VERSION`[+23995 bytes at .content[1].resource.text]
## Engineering rules

The full agent rules live in https://github.com/singleton-sd/engineering (private); read its `AGENTS.md` first.
The baseline rule `.cursor/rules/00-baseline.mdc` is a synced copy: edit `templates/00-baseline.mdc` there, not here.
