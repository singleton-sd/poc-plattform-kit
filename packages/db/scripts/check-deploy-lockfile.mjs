#!/usr/bin/env node
// Fails when a `pnpm deploy` tree holds a package version that pnpm-lock.yaml
// does not pin. Used by apps/api/Dockerfile after `pnpm deploy --prod` so the
// API image only ships lockfile versions (#424: pnpm 9 deploy with
// node-linker=hoisted ignored the lockfile and pulled a broken new release).
//
// Usage: node scripts/check-deploy-lockfile.mjs <pnpm-lock.yaml> <deploy node_modules/.pnpm>

import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** `name@version` keys of the lockfile's packages/snapshots sections. */
export function lockfilePackageIds(lockfileText) {
  const ids = new Set();
  for (const match of lockfileText.matchAll(/^ {2}'?(@?[^@\s'(]+@[^\s'(:]+)/gm)) {
    ids.add(match[1]);
  }
  return ids;
}

/**
 * `name@version` of a pnpm virtual-store directory, or null for entries that
 * are not registry packages (workspace `file:` / `link:` injections, pnpm's own
 * `node_modules` and `lock.yaml`).
 */
export function storeDirPackageId(dirName) {
  const match = dirName.match(/^((?:@[^+@]+\+)?[^@]+)@([^_]+)/);
  if (!match) return null;
  const [, name, version] = match;
  if (version.startsWith('file+') || version.startsWith('link+')) return null;
  return `${name.replace('+', '/')}@${version}`;
}

/** Store directories whose package version is not pinned in the lockfile. */
export function unpinnedStoreDirs(lockfileText, storeDirNames) {
  const ids = lockfilePackageIds(lockfileText);
  return storeDirNames.filter((dir) => {
    const id = storeDirPackageId(dir);
    return id !== null && !ids.has(id);
  });
}

function main() {
  const [, , lockfilePath, storeDir] = process.argv;
  if (!lockfilePath || !storeDir) {
    console.error(
      'Usage: node scripts/check-deploy-lockfile.mjs <pnpm-lock.yaml> <deploy node_modules/.pnpm>',
    );
    process.exitCode = 1;
    return;
  }
  const dirs = readdirSync(storeDir);
  const unpinned = unpinnedStoreDirs(readFileSync(lockfilePath, 'utf8'), dirs);
  if (unpinned.length > 0) {
    console.error(
      `Deploy tree has versions not pinned in ${lockfilePath}:\n  ${unpinned.join('\n  ')}`,
    );
    process.exitCode = 1;
    return;
  }
  console.log(`All ${dirs.length} entries in ${storeDir} match ${lockfilePath}`);
}

const isCliInvocation = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isCliInvocation) {
  main();
}
