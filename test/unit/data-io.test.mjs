/**
 * data-io.test.mjs — 原子写 / 安全读 / 文件锁
 */

import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createSuite, makeTempDir } from '../harness.mjs';
import {
  readJson, readText, readJsonl, listFiles, listDirs, isFile, isDir, sizeOf, dirSize,
} from '../../lib/data/io/read.js';
import { writeTextAtomic, writeJsonAtomic, appendLine } from '../../lib/data/io/write.js';
import { withLock } from '../../lib/data/io/lock.js';

const s = createSuite('data-io');
const dir = makeTempDir('io-');

await s.t('原子写文本后能读回，且不留临时文件', () => {
  const f = join(dir, 'a', 'b.txt');
  const w = writeTextAtomic(f, 'hello 世界');
  s.eq(w.ok, true, 'ok');
  s.eq(readText(f), 'hello 世界', '内容');
  const leftovers = readdirSync(join(dir, 'a')).filter((n) => n.endsWith('.tmp'));
  s.eq(leftovers, [], '残留临时文件');
});

await s.t('原子写 JSON 带缩进与末尾换行', () => {
  const f = join(dir, 'j.json');
  s.eq(writeJsonAtomic(f, { a: 1 }).ok, true, 'ok');
  const raw = readFileSync(f, 'utf8');
  s.has(raw, '\n  "a": 1', '缩进');
  s.ok(raw.endsWith('\n'), '末尾换行');
  s.eq(readJson(f), { a: 1 }, '读回');
});

await s.t('写失败返回 ok=false 而不是抛', () => {
  // 目标目录是个文件 → mkdir 失败
  const blocker = join(dir, 'blocker');
  writeTextAtomic(blocker, 'x');
  const w = writeTextAtomic(join(blocker, 'sub', 'f.txt'), 'y');
  s.eq(w.ok, false, 'ok');
  s.ok(typeof w.error === 'string' && w.error.length > 0, '有 error');
});

await s.t('读不存在 / 损坏的文件走 fallback', () => {
  s.eq(readJson(join(dir, 'nope.json'), { d: 1 }), { d: 1 }, '缺失 fallback');
  const bad = join(dir, 'bad.json');
  writeTextAtomic(bad, '{oops');
  s.eq(readJson(bad, null), null, '损坏 fallback');
  s.eq(readText(join(dir, 'nope.txt'), 'x'), 'x', '文本 fallback');
});

await s.t('JSONL 破损行被跳过并计数', () => {
  const f = join(dir, 'x.jsonl');
  writeTextAtomic(f, '{"a":1}\n\n{bad}\n{"a":2}\n');
  const r = readJsonl(f);
  s.eq(r.items, [{ a: 1 }, { a: 2 }], 'items');
  s.eq(r.skipped, 1, 'skipped');
});

await s.t('appendLine 自动建目录并追加', () => {
  const f = join(dir, 'deep', 'dir', 'log.txt');
  s.eq(appendLine(f, 'one').ok, true, 'ok1');
  s.eq(appendLine(f, 'two').ok, true, 'ok2');
  s.eq(readText(f), 'one\ntwo\n', '内容');
});

await s.t('listFiles / listDirs / isFile / isDir / sizeOf / dirSize', () => {
  const d = join(dir, 'ls');
  mkdirSync(join(d, 'sub'), { recursive: true });
  writeTextAtomic(join(d, 'b.txt'), '12');
  writeTextAtomic(join(d, 'a.txt'), '123');
  s.eq(listFiles(d), ['a.txt', 'b.txt'], 'listFiles 排序');
  s.eq(listDirs(d), ['sub'], 'listDirs');
  s.eq(isFile(join(d, 'a.txt')), true, 'isFile');
  s.eq(isDir(join(d, 'sub')), true, 'isDir');
  s.eq(sizeOf(join(d, 'a.txt')), 3, 'sizeOf');
  s.eq(dirSize(d), 5, 'dirSize');
});

await s.t('文件锁：并发读改写不丢更新', async () => {
  const f = join(dir, 'counter.txt');
  writeTextAtomic(f, '0');
  const bump = () => withLock(f, async () => {
    const n = Number(readText(f, '0'));
    await new Promise((r) => setTimeout(r, 5));
    writeTextAtomic(f, String(n + 1));
  });
  await Promise.all(Array.from({ length: 10 }, bump));
  s.eq(readText(f), '10', '结果');
  s.eq(existsSync(join(dir, '.counter.txt.lock')), false, '锁文件已释放');
});


await s.t('文件锁：目标目录不存在时也能加锁（自动建目录）', async () => {
  const f = join(dir, 'deep-lock', 'sub', 'x.txt');
  const out = await withLock(f, async () => {
    writeTextAtomic(f, 'ok');
    return 'done';
  });
  s.eq(out, 'done', '返回值');
  s.eq(readText(f), 'ok', '文件已写');
  s.eq(existsSync(join(dir, 'deep-lock', 'sub', '.x.txt.lock')), false, '锁已释放');
});

await s.t('文件锁：拿不到锁会超时报错', async () => {
  const f = join(dir, 'held.txt');
  writeTextAtomic(f, 'x');
  let release;
  const holding = withLock(f, () => new Promise((r) => { release = r; }), { staleMs: 60000 });
  await new Promise((r) => setTimeout(r, 40));
  await s.throws(
    () => withLock(f, () => 'never', { staleMs: 60000, timeoutMs: 120, retryMs: 10 }),
    '等锁超时',
    '第二次加锁',
  );
  release();
  await holding;
});

s.done();
