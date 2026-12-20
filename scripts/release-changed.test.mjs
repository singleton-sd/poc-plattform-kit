import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { CLIENT_CHANGELOG_TARGETS } from './client-changelog.mjs';
import {
  collectTagsToReconcile,
  deriveIncrement,
  nextVersion,
  resolveNextVersion,
  versionFromTag,
  watchPathsFor,
} from './release-changed.mjs';

const workflowUrl = new URL('../.github/workflows/release.yml', import.meta.url);
const scriptUrl = new URL('./release-changed.mjs', import.meta.url);
const setupUrl = new URL('../SETUP.md', import.meta.url);

test('deriveIncrement maps conventional commits to semver bumps', () => {
  assert.equal(deriveIncrement(['fix: patch the parser']), 'patch');
  assert.equal(deriveIncrement(['perf: speed up list']), 'patch');
  assert.equal(deriveIncrement(['feat: add dark mode']), 'minor');
  assert.equal(deriveIncrement(['feat(api): add webhook']), 'minor');
  assert.equal(deriveIncrement(['feat!: drop legacy route']), 'major');
  assert.equal(
    deriveIncrement(['feat: add option\n\nBREAKING CHANGE: new required field']),
    'major',
  );
  assert.equal(deriveIncrement(['chore: Release package versions [skip ci]']), null);
  assert.equal(deriveIncrement(['chore(release): Release package versions [skip ci]']), null);
  assert.equal(deriveIncrement(['docs: update readme']), null);
  assert.equal(deriveIncrement(['fix: a', 'feat: b']), 'minor');
});

test('nextVersion increments from the tag baseline', () => {
  assert.equal(nextVersion('0.25.0', 'patch'), '0.25.1');
  assert.equal(nextVersion('0.25.0', 'minor'), '0.26.0');
  assert.equal(nextVersion('0.25.0', 'major'), '1.0.0');
  assert.equal(nextVersion('not-a-version', 'patch'), '0.0.1');
});

test('versionFromTag parses @scope/name@version tags only', () => {
  assert.equal(versionFromTag('@poc-plattform-kit/api', '@poc-plattform-kit/api@0.25.0'), '0.25.0');
  assert.equal(versionFromTag('@poc-plattform-kit/api', '@poc-plattform-kit/web@0.17.0'), null);
  assert.equal(versionFromTag('@poc-plattform-kit/api', '@poc-plattform-kit/api@nope'), null);
  assert.equal(versionFromTag('@poc-plattform-kit/api', null), null);
});

test('resolveNextVersion uses the max of package.json and last git tag', () => {
  const exists = () => false;
  const fromTag = resolveNextVersion(
    '@poc-plattform-kit/api',
    '@poc-plattform-kit/api@0.25.0',
    'minor',
    '0.1.0',
    exists,
  );
  assert.deepEqual(fromTag, {
    base: '0.25.0',
    next: '0.26.0',
    tag: '@poc-plattform-kit/api@0.26.0',
  });

  const fromPackage = resolveNextVersion(
    '@poc-plattform-kit/api',
    '@poc-plattform-kit/api@0.25.0',
    'minor',
    '0.26.0',
    exists,
  );
  assert.deepEqual(fromPackage, {
    base: '0.26.0',
    next: '0.27.0',
    tag: '@poc-plattform-kit/api@0.27.0',
  });

  const untagged = resolveNextVersion('@poc-plattform-kit/config', null, 'patch', '0.0.0', exists);
  assert.deepEqual(untagged, {
    base: '0.0.0',
    next: '0.0.1',
    tag: '@poc-plattform-kit/config@0.0.1',
  });
});

test('resolveNextVersion skips tags that already exist', () => {
  const existing = new Set(['@poc-plattform-kit/api@0.26.0']);
  const resolved = resolveNextVersion(
    '@poc-plattform-kit/api',
    '@poc-plattform-kit/api@0.25.0',
    'minor',
    '0.25.0',
    (tag) => existing.has(tag),
  );
  assert.equal(resolved.next, '0.27.0');
  assert.equal(resolved.tag, '@poc-plattform-kit/api@0.27.0');
});

test('watchPathsFor cascades api/web onto shared packages', () => {
  assert.deepEqual(
    watchPathsFor({ name: '@poc-plattform-kit/api', path: '/repo/apps/api' }).filter(
      (p) => p === 'packages' || p === 'pillars',
    ),
    ['packages', 'pillars'],
  );
  assert.ok(
    watchPathsFor({ name: '@poc-plattform-kit/web', path: '/repo/apps/web' }).includes('packages'),
  );
});

test('getLastTag lists tags via execFile args (no shell interpolation)', async () => {
  const script = await readFile(scriptUrl, 'utf8');
  assert.match(script, /run\('git', \['tag', '--sort=-v:refname', '-l',/);
  assert.doesNotMatch(script, /git tag -l "/);
  assert.doesNotMatch(script, /git tag -l `/);
  assert.doesNotMatch(script, /execSync/);
});

test('collectTagsToReconcile unions extras, HEAD tags, and latest tags', () => {
  const tags = collectTagsToReconcile(
    [' @poc-plattform-kit/api@0.26.0 ', '', '@poc-plattform-kit/web@0.18.0'],
    {
      tagsAtHead: ['@poc-plattform-kit/api@0.26.0', '@poc-plattform-kit/config@0.3.0'],
      latestTags: ['@poc-plattform-kit/web@0.17.0', null],
    },
  );
  assert.deepEqual(tags, [
    '@poc-plattform-kit/api@0.26.0',
    '@poc-plattform-kit/config@0.3.0',
    '@poc-plattform-kit/web@0.17.0',
    '@poc-plattform-kit/web@0.18.0',
  ]);
});

test('release-changed.mjs bumps, changelogs, commits, and pushes HEAD:main', async () => {
  const script = await readFile(scriptUrl, 'utf8');
  assert.match(
    script,
    /RELEASE_SUBJECT = 'chore\(release\): Release package versions \[skip ci\]'/,
  );
  assert.match(script, /RELEASE_TAGS=/);
  assert.match(script, /RELEASE_SHA=/);
  assert.match(script, /Release commit and tags pushed/);
  assert.match(script, /HEAD:main/);
  assert.match(script, /pushReleaseCommit/);
  assert.match(script, /updateChangelog/);
  assert.match(script, /bumpPackageVersion/);
  assert.match(script, /--reconcile-tags/);
  assert.doesNotMatch(script, /tagToken/);
  assert.doesNotMatch(script, /AUTHORIZATION: bearer/);
  assert.doesNotMatch(script, /github-automation-pat/);
  assert.doesNotMatch(script, /chore\/release-package-versions/);
  assert.doesNotMatch(script, /execSync/);
});

/** Split `release.yml` into its top-level job blocks (`  <id>:` under `jobs:`). */
function jobBlocks(workflow) {
  const jobs = workflow.slice(workflow.indexOf('\njobs:\n'));
  const blocks = {};
  let current = null;
  for (const line of jobs.split('\n')) {
    const header = line.match(/^ {2}([A-Za-z0-9_-]+):$/);
    if (header) {
      current = header[1];
      blocks[current] = '';
      continue;
    }
    if (current) blocks[current] += `${line}\n`;
  }
  return blocks;
}

/** The `run: |` script of the step named `name`, de-indented. */
function stepScript(workflow, name) {
  const lines = workflow.split('\n');
  const start = lines.findIndex((line) => line.trim() === `- name: ${name}`);
  assert.notEqual(start, -1, `step ${name} not found`);
  const runAt = lines.findIndex((line, i) => i > start && /^\s+run: \|$/.test(line));
  const indent = lines[runAt].match(/^\s+/)[0].length + 2;
  const body = [];
  for (const line of lines.slice(runAt + 1)) {
    if (line !== '' && line.match(/^\s*/)[0].length < indent) break;
    body.push(line.slice(indent));
  }
  return body.join('\n');
}

test('release.yml splits prepare (repo code) from push (App token, no repo code)', async () => {
  const workflow = await readFile(workflowUrl, 'utf8');
  const jobs = jobBlocks(workflow);
  assert.deepEqual(Object.keys(jobs), ['prepare', 'push', 'dispatch']);

  // prepare: installs and runs the release script with read-only credentials.
  assert.match(jobs.prepare, /permissions:\n\s+contents: read\n/);
  assert.doesNotMatch(jobs.prepare, /id-token|secrets\.|app-token|actions: write/);
  assert.match(jobs.prepare, /pnpm install --frozen-lockfile/);
  assert.match(
    jobs.prepare,
    /node scripts\/release-changed\.mjs --prepare "\$\{RUNNER_TEMP\}\/release-plan"/,
  );
  assert.match(jobs.prepare, /persist-credentials: false/);

  // push: the only job with id-token: write; runs no repo or dependency code.
  assert.match(jobs.push, /id-token: write/);
  assert.doesNotMatch(jobs.dispatch, /id-token/);
  for (const forbidden of [
    /\bpnpm\b/,
    /\bnode\b(?! scripts)/,
    /node scripts/,
    /\bnpx\b/,
    /npm /,
    /scripts\//,
    /- uses: \.\//,
  ]) {
    assert.doesNotMatch(jobs.push.replace(/^\s*#.*$/gm, ''), forbidden);
    assert.doesNotMatch(jobs.dispatch.replace(/^\s*#.*$/gm, ''), forbidden);
  }
  assert.match(jobs.push, /uses: singleton-sd\/\.github\/actions\/release-app-token@v1/);
  assert.match(jobs.push, /repositories: \$\{\{ github\.event\.repository\.name \}\}/);
  assert.match(jobs.push, /key-vault-name: \$\{\{ vars\.AZURE_RELEASE_KEY_VAULT_NAME \}\}/);
  assert.doesNotMatch(workflow, /actions\/create-github-app-token/);
  assert.ok(
    jobs.push.indexOf('Verify the release bundle') < jobs.push.indexOf('release-app-token@v1'),
    'the App token is minted only after the bundle is verified',
  );
  assert.match(jobs.push, /push --atomic --no-verify origin "\$\{RELEASE_SHA\}:refs\/heads\/main"/);
  assert.match(jobs.push, /::add-mask::/);
  assert.doesNotMatch(workflow, /https:\/\/x-access-token:/);
  assert.doesNotMatch(workflow, /AUTHORIZATION: bearer/);
  assert.match(jobs.push, /Reconcile GitHub Releases/);
  assert.match(jobs.push, /gh release create "\$tag" --generate-notes/);

  // dispatch: job GITHUB_TOKEN with actions: write, tags from the verified push.
  assert.match(jobs.dispatch, /actions: write/);
  assert.match(jobs.dispatch, /needs\.push\.outputs\.tags/);
  assert.match(jobs.dispatch, /gh workflow run "\$workflow"/);
  assert.match(jobs.dispatch, /release_tag=/);
  assert.match(jobs.dispatch, /release_sha=/);
  assert.doesNotMatch(jobs.dispatch, /actions\/checkout/);

  assert.match(workflow, /!contains\(github\.event\.head_commit\.message, '\[skip ci\]'\)/);
  assert.match(workflow, /!startsWith\(github\.event\.head_commit\.message, 'chore\(release\):'\)/);
  assert.doesNotMatch(workflow, /persist-credentials: true/);
  assert.match(workflow, /actions\/checkout@11bd71901bbe5b1630ceea73d27597364c9af683/);
  assert.doesNotMatch(workflow, /github\.actor/);
  assert.doesNotMatch(workflow, /github-actions\[bot\]/);
  assert.doesNotMatch(workflow, /github-automation-pat/);
  assert.doesNotMatch(workflow, /workflow_run:/);
});

test('release.yml push job allows the client changelog paths release-changed writes', async () => {
  const verify = stepScript(await readFile(workflowUrl, 'utf8'), 'Verify the release bundle');
  for (const [name, target] of Object.entries(CLIENT_CHANGELOG_TARGETS)) {
    assert.ok(
      verify.includes(`${name}) md=${target.markdown} data=${target.data}`),
      `verify step allows ${name} changelog files`,
    );
  }
});

/**
 * Builds a repo with two workspace packages, runs `--prepare`-style output
 * (plan.json, release.bundle, reconcile-tags.txt) with one mutation, then
 * runs release.yml's verify step against it.
 */
function runVerify(verify, mutation) {
  const dir = mkdtempSync(join(tmpdir(), 'release-verify-'));
  writeFileSync(join(dir, 'verify.sh'), verify);
  const fixture = String.raw`
set -euo pipefail
cd "$DIR"
git init -q -b main repo && cd repo
git config user.name test && git config user.email test@example.com
mkdir -p apps/web/src/content pillars/tenant
printf '{\n  "name": "@poc-plattform-kit/web",\n  "version": "0.19.0",\n  "private": true\n}\n' > apps/web/package.json
printf '{\n  "name": "@poc-plattform-kit/pillar-tenant",\n  "version": "0.8.0"\n}\n' > pillars/tenant/package.json
printf '# Changelog\n\n## 2026-11-23\n\n- old\n' > CHANGELOG.md
echo '{"product":"@poc-plattform-kit/web","releases":[{"version":"0.19.0","changes":[]}]}' > apps/web/src/content/changelog.json
echo other > README.md
git add -A && git commit -q -m "chore: base"
git init -q --bare ../origin.git && git remote add origin ../origin.git && git push -q origin main
if [ "$MUTATION" = not-on-main ]; then echo unreviewed > README.md && git commit -qam "feat: unreviewed"; fi
source=$(git rev-parse HEAD)
git clone -q . ../plan && cd ../plan
git config user.name 'singleton-release[bot]'
git config user.email 'singleton-release[bot]@users.noreply.github.com'
tag='@poc-plattform-kit/web@0.20.0'
version=0.20.0
[ "$MUTATION" = version-down ] && { tag='@poc-plattform-kit/web@0.18.0'; version=0.18.0; }
sed -i "s/\"version\": \"0.19.0\"/\"version\": \"$version\"/" apps/web/package.json
printf '# Changelog\n\n## 2026-12-20\n\n- web\n\n## 2026-11-23\n\n- old\n' > CHANGELOG.md
mkdir -p apps/web/src/content
printf '# web\n\n## %s\n' "$version" > apps/web/CHANGELOG.md
new_entry="{\"version\":\"$version\",\"changes\":[]}"
old_entry='{"version":"0.19.0","changes":[]}'
[ "$MUTATION" = json-rewrite ] && old_entry='{"version":"0.19.0","changes":["edited"]}'
echo "{\"product\":\"@poc-plattform-kit/web\",\"releases\":[$new_entry,$old_entry]}" > apps/web/src/content/changelog.json
msg="chore(release): Release package versions [skip ci]

- $tag
"
case "$MUTATION" in
  extra-file) echo changed > README.md ;;
  pkg-field) sed -i 's/"private": true/"private": false/' apps/web/package.json ;;
  changelog-delete) printf '# Changelog\n\n## 2026-12-20\n\n- web\n' > CHANGELOG.md ;;
  other-package) sed -i 's/0.8.0/0.9.0/' pillars/tenant/package.json ;;
  openapi) mkdir -p packages/api-client && echo '{}' > packages/api-client/openapi.json ;;
  message) msg="chore(release): Release package versions [skip ci]" ;;
  generated) mkdir -p packages/api-client/src/generated && echo 'export {}' > packages/api-client/src/generated/x.ts ;;
esac
git add -A
if [ "$MUTATION" = author ]; then
  git -c user.name=someone -c user.email=someone@example.com commit -q -m "$msg"
else
  git commit -q -m "$msg"
fi
if [ "$MUTATION" = lightweight ]; then git tag "$tag"
elif [ "$MUTATION" = tagger ]; then git -c user.name=someone -c user.email=someone@example.com tag -a "$tag" -m "$tag"
else git tag -a "$tag" -m "$tag"; fi
release=$(git rev-parse HEAD)
mkdir -p "$DIR/out"
refs="refs/tags/$tag"
if [ "$MUTATION" = extra-ref ]; then git tag -a '@poc-plattform-kit/pillar-tenant@0.9.0' -m x; refs="$refs refs/tags/@poc-plattform-kit/pillar-tenant@0.9.0"; fi
git bundle create -q "$DIR/out/release.bundle" $refs "^$source"
printf '%s\n' "$tag" > "$DIR/out/reconcile-tags.txt"
[ "$MUTATION" = bad-reconcile ] && printf 'v1; rm -rf /\n' >> "$DIR/out/reconcile-tags.txt"
plan_release=$release
[ "$MUTATION" = wrong-release ] && plan_release=$source
jq -n --arg s "$source" --arg r "$plan_release" --arg t "$tag" '{source: $s, release: $r, tags: [$t]}' > "$DIR/out/plan.json"
case "$MUTATION" in already-pushed | tagged-off-main)
  [ "$MUTATION" = already-pushed ] && git push -q ../origin.git "$release:refs/heads/main"
  git -C ../repo fetch -q ../plan "refs/tags/$tag:refs/tags/$tag" ;;
esac
cd ../repo
GITHUB_OUTPUT="$DIR/github-output" PLAN_DIR="$DIR/out" bash "$DIR/verify.sh"
`;
  const result = spawnSync('bash', ['-c', fixture], {
    encoding: 'utf8',
    env: { ...process.env, DIR: dir, MUTATION: mutation },
  });
  const output = existsSync(join(dir, 'github-output'))
    ? readFileSync(join(dir, 'github-output'), 'utf8')
    : '';
  rmSync(dir, { recursive: true, force: true });
  return { status: result.status, stderr: result.stderr, output };
}

test('release.yml push job verifies the prepared release bundle', async () => {
  const verify = stepScript(await readFile(workflowUrl, 'utf8'), 'Verify the release bundle');

  const good = runVerify(verify, 'none');
  assert.equal(good.status, 0, good.stderr);
  assert.match(good.output, /^released=true$/m);
  assert.match(good.output, /^tags=@poc-plattform-kit\/web@0\.20\.0$/m);

  // A re-run after the push landed and a later step failed: skip the push,
  // still reconcile and dispatch.
  const rerun = runVerify(verify, 'already-pushed');
  assert.equal(rerun.status, 0, rerun.stderr);
  assert.match(rerun.output, /^pushed=true$/m);
  assert.match(rerun.output, /^released=true$/m);

  const refusals = {
    'tagged-off-main': 'is tagged but not on main',
    'extra-file': 'must not change README.md',
    'pkg-field': 'changes more than its version',
    'changelog-delete': 'CHANGELOG.md must only gain lines',
    'other-package': 'must not change pillars/tenant/package.json',
    openapi: 'must not change packages/api-client/openapi.json',
    message: 'Unexpected release commit message',
    author: 'not by singleton-release[bot]',
    lightweight: 'is not an annotated tag',
    'extra-ref': 'exactly the planned tags',
    'version-down': 'is not above 0.19.0',
    'bad-reconcile': 'reconcile-tags.txt has an invalid tag',
    'wrong-release': 'is not on the planned release commit',
    'not-on-main': 'is not on main',
    tagger: 'is not tagged by singleton-release[bot]',
    'json-rewrite': 'changes earlier releases',
    generated: 'must not change packages/api-client/src/generated/x.ts',
  };
  for (const [mutation, message] of Object.entries(refusals)) {
    const result = runVerify(verify, mutation);
    assert.notEqual(result.status, 0, `${mutation} must be refused`);
    assert.ok(
      result.stderr.includes(message),
      `${mutation}: expected "${message}" in:\n${result.stderr}`,
    );
    assert.doesNotMatch(result.output, /released=true/, `${mutation} must not report a release`);
  }
});

test('Reconcile GitHub Releases fails when tag collection fails', () => {
  const result = spawnSync(
    'bash',
    [
      '-c',
      [
        'set -euo pipefail',
        'reconcile_tags=$(node -e "process.exit(1)")',
        'while IFS= read -r tag; do echo "got $tag"; done <<< "$reconcile_tags"',
        'echo reached',
      ].join('\n'),
    ],
    { encoding: 'utf8' },
  );
  assert.notEqual(result.status, 0);
  assert.doesNotMatch(result.stdout, /reached/);
});

test('production deploys trigger on tagged dispatch only, not tag push or every Release', async () => {
  const deployApi = await readFile(
    new URL('../.github/workflows/deploy-api.yml', import.meta.url),
    'utf8',
  );
  const deployWeb = await readFile(
    new URL('../.github/workflows/deploy-web.yml', import.meta.url),
    'utf8',
  );
  const pages = await readFile(new URL('../.github/workflows/pages.yml', import.meta.url), 'utf8');
  for (const workflow of [deployApi, deployWeb, pages]) {
    assert.doesNotMatch(workflow, /workflow_run:/);
    assert.match(workflow, /release_tag:/);
    assert.match(workflow, /release_sha:/);
    assert.match(workflow, /workflow_dispatch:/);
    assert.doesNotMatch(workflow, /'@poc-plattform-kit\/(?:api|web)@\*'/);
  }
  for (const workflow of [deployApi, deployWeb]) {
    assert.match(workflow, /resolve-release-tag\.mjs/);
    assert.match(workflow, /Check out the tagged commit/);
    assert.doesNotMatch(workflow, /branches: \[main\]/);
    assert.match(
      workflow,
      /github\.event\.inputs\.release_tag \|\| github\.event\.inputs\.release_sha \|\| github\.sha/,
    );
  }
  assert.match(pages, /branches: \[main\]/);
  assert.match(deployApi, /APP_VERSION/);
  assert.match(deployWeb, /NEXT_PUBLIC_APP_VERSION/);
  assert.match(pages, /@poc-plattform-kit\/marketing@/);
  for (const workflow of [deployApi, deployWeb, pages]) {
    assert.match(workflow, /actions\/checkout@11bd71901bbe5b1630ceea73d27597364c9af683/);
  }
});

test('SETUP documents singleton-release App bypass and PAT removal after merge', async () => {
  const setup = await readFile(setupUrl, 'utf8');
  assert.match(setup, /singleton-release/);
  assert.match(setup, /RELEASE_APP_ID/);
  assert.match(setup, /RELEASE_APP_PRIVATE_KEY/);
  assert.match(setup, /ruleset bypass/i);
  assert.match(setup, /github-automation-pat/);
  assert.doesNotMatch(setup, /tag-only/i);
  assert.doesNotMatch(setup, /copy release\.yml \(or the PAT-read steps\)/);
});

test('production deploy workflows disable checkout credential persistence', async () => {
  for (const name of ['deploy-api.yml', 'deploy-web.yml']) {
    const workflow = await readFile(
      new URL(`../.github/workflows/${name}`, import.meta.url),
      'utf8',
    );
    assert.match(workflow, /persist-credentials: false/);
  }
});
