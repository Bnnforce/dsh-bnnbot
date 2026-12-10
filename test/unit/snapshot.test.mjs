/**
 * snapshot.test.mjs — 路径快照幂等性
 */

import { join } from 'node:path';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createSuite, makeTempDir } from '../harness.mjs';
import { writeSnapshot, readSnapshot, samePaths } from '../../lib/paths/snapshot.js';

const s = createSuite('snapshot');
const dir = makeTempDir('snap-');
const file = join(dir, 'state', 'paths.snapshot.json');
const paths = { userData: '/a/用户数据', bot: '/a/Bot', logs: '/a/用户数据/logs' };

await s.t('首次写入落盘', () => {
  const r = writeSnapshot(file, paths);
  s.eq(r.written, true, 'written');
  const got = readSnapshot(file);
  s.eq(got.paths.userData, paths.userData, 'userData');
});

await s.t('内容未变时不重复落盘（幂等）', () => {
  const before = readFileSync(file, 'utf8');
  const r = writeSnapshot(file, paths);
  s.eq(r.written, false, 'written');
  s.eq(r.reason, 'unchanged', 'reason');
  s.eq(readFileSync(file, 'utf8'), before, '文件内容');
});

await s.t('内容变了才写', () => {
  const r = writeSnapshot(file, { ...paths, logs: '/b/logs' });
  s.eq(r.written, true, 'written');
  s.eq(readSnapshot(file).paths.logs, '/b/logs', 'logs');
});

await s.t('空值键被剔除', () => {
  const r = writeSnapshot(join(dir, 's2.json'), { a: '/x', b: '', c: null });
  s.eq(r.written, true, 'written');
  s.eq(Object.keys(readSnapshot(join(dir, 's2.json')).paths), ['a'], 'keys');
});

await s.t('损坏的快照读回 null 且能重写', () => {
  const bad = join(dir, 'bad.json');
  mkdirSync(dir, { recursive: true });
  writeFileSync(bad, '{not json', 'utf8');
  s.eq(readSnapshot(bad), null, 'readSnapshot');
  const r = writeSnapshot(bad, paths);
  s.eq(r.written, true, 'written');
  s.ok(readSnapshot(bad) !== null, '重写后可读');
});

await s.t('samePaths 比较逐键值', () => {
  s.eq(samePaths({ a: '/1', b: '/2' }, { b: '/2', a: '/1' }), true, '同内容');
  s.eq(samePaths({ a: '/1' }, { a: '/1', b: '/2' }), false, '数量不同');
  s.eq(samePaths({ a: '/1' }, { a: '/2' }), false, '值不同');
});

s.done();
