import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  lockfilePackageIds,
  storeDirPackageId,
  unpinnedStoreDirs,
} from './check-deploy-lockfile.mjs';

const LOCKFILE = `lockfileVersion: '9.0'

importers:

  apps/api:
    dependencies:
      '@nestjs/core':
        specifier: ^10.4.15
        version: 10.4.22(@nestjs/common@10.4.22)

packages:

  '@rollup/pluginutils@5.4.0':
    resolution: {integrity: sha512-x}

  string_decoder@1.3.0:
    resolution: {integrity: sha512-y}

snapshots:

  '@nestjs/core@10.4.22(@nestjs/common@10.4.22)(rxjs@7.8.2)':
    dependencies:
      tslib: 2.8.1

  string_decoder@1.3.0: {}
`;

test('lockfilePackageIds reads packages and snapshots keys, not importers', () => {
  const ids = lockfilePackageIds(LOCKFILE);
  assert.ok(ids.has('@rollup/pluginutils@5.4.0'));
  assert.ok(ids.has('string_decoder@1.3.0'));
  assert.ok(ids.has('@nestjs/core@10.4.22'));
  assert.ok(!ids.has('apps/api'));
  assert.ok(!ids.has('tslib@2.8.1'));
});

test('storeDirPackageId maps virtual-store directory names to name@version', () => {
  assert.equal(storeDirPackageId('@rollup+pluginutils@5.6.1'), '@rollup/pluginutils@5.6.1');
  assert.equal(storeDirPackageId('string_decoder@1.3.0'), 'string_decoder@1.3.0');
  assert.equal(
    storeDirPackageId('@nestjs+core@10.4.22_@nestjs+common@10.4.22_re_wv7sonobpk6cc2m3n6ev6bfqdu'),
    '@nestjs/core@10.4.22',
  );
  assert.equal(storeDirPackageId('@poc-plattform-kit+db@file+packages+db_prisma@5.22.0'), null);
  assert.equal(storeDirPackageId('node_modules'), null);
  assert.equal(storeDirPackageId('lock.yaml'), null);
});

test('unpinnedStoreDirs flags a version the lockfile does not pin (#424)', () => {
  assert.deepEqual(
    unpinnedStoreDirs(LOCKFILE, [
      '@rollup+pluginutils@5.6.1',
      '@nestjs+core@10.4.22_@nestjs+common@10.4.22',
      'string_decoder@1.3.0',
      'node_modules',
    ]),
    ['@rollup+pluginutils@5.6.1'],
  );
});

test('unpinnedStoreDirs passes a tree that only holds lockfile versions', () => {
  assert.deepEqual(
    unpinnedStoreDirs(LOCKFILE, ['@rollup+pluginutils@5.4.0', 'string_decoder@1.3.0']),
    [],
  );
});
