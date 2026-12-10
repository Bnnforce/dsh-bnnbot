/**
 * paths.test.mjs — 路径解析与路径表
 */

import { join } from 'node:path';
import { createSuite, makeTempDir } from '../harness.mjs';
import { normalizeConfig } from '../../lib/config.js';
import { resolvePaths, resolveWorkspaceRoot } from '../../lib/paths/resolve.js';
import { PATH_TABLE, PATH_KEYS, DATA_ROOTS } from '../../lib/paths/table.js';

const s = createSuite('paths');

await s.t('显式配置优先于环境变量', () => {
  const ws = makeTempDir('ws-');
  const cfg = normalizeConfig({ workspaceRoot: ws, userDataRoot: join(ws, '自定义数据') });
  const p = resolvePaths(cfg);
  s.eq(p.workspace, ws, 'workspace');
  s.eq(p.userData, join(ws, '自定义数据'), 'userData');
  s.eq(p.bot, join(ws, 'Bot'), 'bot');
});

await s.t('六个数据子目录都在 userData 下', () => {
  const ws = makeTempDir('ws-');
  const p = resolvePaths(normalizeConfig({ workspaceRoot: ws }));
  for (const key of DATA_ROOTS) {
    s.eq(p[key].startsWith(p.userData + '/'), true, key + ' 不在 userData 下');
  }
  s.eq(p.registry, join(p.userData, '_registry.json'), 'registry');
});

await s.t('dataRoot 未指定时落在 Bot/dshqqbot', () => {
  const ws = makeTempDir('ws-');
  const p = resolvePaths(normalizeConfig({ workspaceRoot: ws }));
  s.eq(p.dataRoot, join(ws, 'Bot', 'dshqqbot'), 'dataRoot');
  s.eq(p.extData, join(ws, 'Bot', 'dshqqbot', '.qqbot-extensions', 'data'), 'extData');
});

await s.t('环境的 QQBOT_DATA_ROOT 覆盖推导值', () => {
  const prev = process.env.QQBOT_DATA_ROOT;
  process.env.QQBOT_DATA_ROOT = '/tmp/other-data-root';
  try {
    const p = resolvePaths(normalizeConfig({ workspaceRoot: '/tmp/ws' }));
    s.eq(p.dataRoot, '/tmp/other-data-root', 'dataRoot');
  } finally {
    if (prev === undefined) delete process.env.QQBOT_DATA_ROOT;
    else process.env.QQBOT_DATA_ROOT = prev;
  }
});

await s.t('探测函数能找到候选工作区根', () => {
  const ws = resolveWorkspaceRoot({ workspaceRoot: '' }, (p) => p === '/opt/work');
  s.eq(typeof ws, 'string', '返回值类型');
  s.ok(ws.length > 0, '非空');
});

await s.t('路径表必须有 personaData（注册表 legacy 要用）', () => {
  const ws = makeTempDir('ws-');
  const p = resolvePaths(normalizeConfig({ workspaceRoot: ws }));
  s.ok(typeof p.personaData === 'string' && p.personaData.length > 0, 'personaData 存在');
  s.ok(p.personaData.includes('dsh-anti-ai-persona'), '指向人格插件目录');
});

await s.t('路径表 key 唯一且覆盖核心路径', () => {
  s.eq(new Set(PATH_KEYS).size, PATH_KEYS.length, 'key 唯一');
  for (const must of ['userData', 'registry', 'content', 'logs', 'dataRoot', 'persona']) {
    s.ok(PATH_KEYS.includes(must), '缺 key ' + must);
  }
});

await s.t('锚点类 key 一律不可写', () => {
  const bad = PATH_TABLE.filter((x) => x.kind === 'anchor' && x.writable);
  s.eq(bad.map((x) => x.key), [], '可写的锚点');
});

s.done();
