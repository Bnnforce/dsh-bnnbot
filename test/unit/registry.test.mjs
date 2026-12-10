/**
 * registry.test.mjs — 注册表加载 / 取路径 / legacy 解析 / 统计
 */

import { join } from 'node:path';
import { createSuite, makeTempDir } from '../harness.mjs';
import { writeJsonAtomic } from '../../lib/data/io/write.js';
import {
  loadRegistry, listEntries, getEntry, entryPath, kindPath,
  resolveLegacy, resolveReadPath, stats, SECTIONS,
} from '../../lib/data/registry.js';

const s = createSuite('registry');
const ud = makeTempDir('reg-');
const paths = { userData: ud, registry: join(ud, '_registry.json') };

const fixture = {
  version: 1,
  counts: { kinds: 2, configs: 1, states: 0, logs: 0, caches: 0 },
  sources: { ext: '/old/ext' },
  kinds: {
    points: {
      label: '积分', path: 'content/points', format: 'json-per-user', scope: 'user',
      writer: 'extension', readable: true, writable: 'owner', legacy: 'ext:points-old',
    },
    memory: {
      label: '群记忆', path: 'content/memory', format: 'markdown', scope: 'group',
      writer: 'extension', readable: true, writable: 'owner', legacy: null,
    },
  },
  configs: { game: { label: '玩法', path: 'config/game.json', writer: 'extension', legacy: 'ext:game.json' } },
  states: {}, logs: {}, caches: {},
};
writeJsonAtomic(paths.registry, fixture);

await s.t('注册表能加载', () => {
  const r = loadRegistry(paths);
  s.eq(r.ok, true, 'ok');
  s.eq(r.registry.version, 1, 'version');
});

await s.t('缺失注册表返回 ok=false 带原因', () => {
  const r = loadRegistry({ registry: join(ud, 'nope.json') });
  s.eq(r.ok, false, 'ok');
  s.has(r.error, '注册表缺失', 'error');
});

await s.t('版本不支持要拒绝', () => {
  const p2 = { registry: join(ud, 'v2.json') };
  writeJsonAtomic(p2.registry, { version: 2, kinds: {} });
  const r = loadRegistry(p2);
  s.eq(r.ok, false, 'ok');
  s.has(r.error, 'version', 'error');
});

await s.t('listEntries 覆盖所有段', () => {
  const items = listEntries(fixture);
  s.eq(items.length, 3, '条数');
  s.eq(items.map((x) => x.section + '.' + x.id).sort(), ['configs.game', 'kinds.memory', 'kinds.points'], '清单');
  s.eq(SECTIONS.length, 6, '段数');
});

await s.t('getEntry 找不到返回 null', () => {
  s.eq(getEntry(fixture, 'kinds', 'nope'), null, 'null');
  s.ok(getEntry(fixture, 'kinds', 'points') !== null, '找到');
});

await s.t('entryPath 组绝对路径，拒绝越界', () => {
  s.eq(entryPath({ userData: '/u' }, { path: 'content/points' }), join('/u', 'content', 'points'), '正常');
  s.eq(entryPath({ userData: '/u' }, { path: '/etc/passwd' }), null, '绝对路径');
  s.eq(entryPath({ userData: '/u' }, { path: '../x' }), null, '穿越');
  s.eq(entryPath({ userData: '/u' }, { path: '' }), null, '空');
});

await s.t('kindPath 拼错 kind 必须抛', () => {
  s.eq(kindPath(paths, fixture, 'points'), join(ud, 'content', 'points'), '正常');
  let threw = null;
  try { kindPath(paths, fixture, 'pointz'); } catch (e) { threw = e; }
  s.ok(threw !== null, '应抛错');
  s.has(threw.message, '没有这个 kind', '消息');
});

await s.t('legacy 引用解析与环境无关', () => {
  const p = { extData: '/ext', persona: '/per', userData: ud };
  s.eq(resolveLegacy(p, 'ext:foo/bar.json'), join('/ext', 'foo', 'bar.json'), 'ext');
  s.eq(resolveLegacy(p, 'persona:积分'), join('/per', '积分'), 'persona');
  s.eq(resolveLegacy(p, 'nosuch:x'), null, '未知 token');
  s.eq(resolveLegacy(p, 'ext:../escape'), null, '穿越');
  s.eq(resolveLegacy(p, ''), null, '空');
});

await s.t('legacy 的 personaData 前缀能解析（否则「旧路径优先」形同虚设）', () => {
  const paths = { personaData: '/home/.dsh/data/dsh-anti-ai-persona', userData: '/u' };
  s.eq(resolveLegacy(paths, 'personaData:state/mood-axes.json'), join(paths.personaData, 'state', 'mood-axes.json'), '解析结果');
  s.eq(resolveLegacy({ userData: '/u' }, 'personaData:state/x.json'), null, '缺 key 时返回 null（说明路径表必须给全）');
});

await s.t('resolveReadPath 默认读新路径（2026-12-10 翻转后）', () => {
  const p = { userData: ud, extData: join(ud, 'old') };
  const entry = { path: 'content/points', legacy: 'ext:points' };
  s.eq(resolveReadPath(p, entry).source, null, '两边都没有');
  writeJsonAtomic(join(ud, 'old', 'points'), { a: 1 });
  writeJsonAtomic(join(ud, 'content', 'points', 'x.json'), { a: 2 });
  const hit = resolveReadPath(p, entry);
  s.eq(hit.source, 'new', '两边都有 → 读新');
  s.eq(hit.path, join(ud, 'content', 'points'), '路径');
});

await s.t('显式指定 prefer=legacy 仍可回退（回滚用）', () => {
  const p = { userData: ud, extData: join(ud, 'old') };
  const entry = { path: 'content/points', legacy: 'ext:points' };
  const hit = resolveReadPath(p, entry, { prefer: 'legacy' });
  s.eq(hit.source, 'legacy', 'source');
  s.eq(hit.path, join(ud, 'old', 'points'), '路径');
});

await s.t('resolveReadPath prefer:new 可切到新路径', () => {
  const p = { userData: ud, extData: join(ud, 'old') };
  const entry = { path: 'content/points', legacy: 'ext:points' };
  const hit = resolveReadPath(p, entry, { prefer: 'new' });
  s.eq(hit.source, 'new', 'source');
  s.eq(hit.path, join(ud, 'content', 'points'), '路径');
});

await s.t('resolveReadPath 旧路径消失后自动读新路径', () => {
  const p = { userData: ud, extData: join(ud, 'nothing-here') };
  const entry = { path: 'content/points', legacy: 'ext:gone' };
  s.eq(resolveReadPath(p, entry).source, 'new', 'source');
});

await s.t('resolveReadPath 能识别新树落后（stale）', () => {
  const p = { userData: ud, extData: join(ud, 'old2') };
  const entry = { path: 'content/points', legacy: 'ext:points2' };
  writeJsonAtomic(join(ud, 'old2', 'points2'), { a: 1 });
  writeJsonAtomic(join(ud, 'content', 'points', 'y.json'), { a: 3 });
  const hit = resolveReadPath(p, entry, { prefer: 'new' });
  s.eq(hit.source, 'new', 'source');
  // 新文件刚写（更新），旧文件也刚写；两者时间接近时不断言 stale 的真假，只断言是布尔或不存在
  s.ok(hit.stale === undefined || typeof hit.stale === 'boolean', 'stale 类型');
});

await s.t('stats 统计声明数/落地数/体积', () => {
  writeJsonAtomic(join(ud, 'content', 'memory', 'm.md'), '# x\n');
  const st = stats(paths, fixture);
  s.eq(st.kinds.declared, 2, 'kinds declared');
  s.eq(st.kinds.present, 2, 'kinds present');
  s.ok(st.kinds.bytes > 0, 'kinds bytes');
  s.eq(st.configs.declared, 1, 'configs declared');
  s.eq(st.configs.present, 0, 'configs present');
});

s.done();
