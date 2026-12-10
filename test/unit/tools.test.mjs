/**
 * tools.test.mjs — 工具注册与执行（集成）
 *
 * 用临时数据根，不碰真实数据。注册表是自己造的 fixture，
 * 保证测试可独立运行，不依赖部署现场。
 */

import { join } from 'node:path';
import { readFileSync, existsSync } from 'node:fs';
import { createSuite, makeTempDir } from '../harness.mjs';
import { writeJsonAtomic, writeTextAtomic } from '../../lib/data/io/write.js';
import { apply, name as pluginName, inject, Config } from '../../lib/index.js';
import { ALL_TOOL_NAMES, TOOL_MAKERS } from '../../lib/tools/index.js';

const s = createSuite('tools');

const GID = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const UID = '22222222222222222222222222222222';
const OTHER = '11111111111111111111111111111111';

const KINDS = {
  points: { label: '积分', path: 'content/points', format: 'json-per-user', scope: 'user', writer: 'extension', readable: true, writable: 'owner', legacy: null },
  birthday: { label: '生日', path: 'content/birthday', format: 'markdown-per-group', scope: 'group', writer: 'extension', readable: true, writable: 'owner_or_self', legacy: null },
  people: { label: '群友小传', path: 'content/people', format: 'markdown-per-user', scope: 'user', writer: 'extension', readable: true, writable: 'owner', legacy: null },
  memory: { label: '群记忆', path: 'content/memory', format: 'markdown', scope: 'group', writer: 'extension', readable: true, writable: 'owner', legacy: null },
  chronicle: { label: '群史', path: 'content/chronicle', format: 'markdown', scope: 'group', writer: 'extension', readable: true, writable: 'system', legacy: null },
  diary: { label: '日记', path: 'content/diary', format: 'markdown', scope: 'group', writer: 'extension', readable: true, writable: 'owner', legacy: null },
  history: { label: '消息存档', path: 'content/history', format: 'jsonl-per-group', scope: 'group', writer: 'extension', readable: true, writable: 'system', legacy: null },
  life: { label: '生活流', path: 'content/life', format: 'jsonl-per-group', scope: 'group', writer: 'extension', readable: true, writable: 'system', legacy: null },
};

const NL = '\n';

function buildEnv() {
  const ws = makeTempDir('tools-ws-');
  const ud = join(ws, 'Bot', '用户数据');
  const registry = {
    version: 1,
    counts: { kinds: Object.keys(KINDS).length, configs: 0, states: 0, logs: 0, caches: 0 },
    sources: { ext: '/nope' },
    kinds: KINDS,
    configs: {}, states: {}, logs: {}, caches: {},
  };
  writeJsonAtomic(join(ud, '_registry.json'), registry);

  // 积分
  writeJsonAtomic(join(ud, 'content', 'points', UID + '.json'), {
    version: 1, openid: UID, name: '流萤', balance: 7,
    checkin: { lastDate: '2026-12-01', totalDays: 3 },
    fortune: { lastDateKey: '2026-12-01', lastScore: 5 },
  });

  // 生日
  writeTextAtomic(join(ud, 'content', 'birthday', GID, '01-19-欣芷.md'),
    '# 生日-欣芷' + NL + NL + '## Current' + NL + '- 生日：每年 1 月 19 日。' + NL +
    '- openid：FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF。' + NL);
  writeTextAtomic(join(ud, 'content', 'birthday', GID, '07-27-流萤.md'),
    '# 生日-流萤' + NL + NL + '## Current' + NL + '- 生日：每年 7 月 27 日。' + NL);

  // 群友小传
  writeTextAtomic(join(ud, 'content', 'people', UID + '.md'), '常聊星穹铁道角色与抽卡，短句碎片化发言。' + NL);

  // 群记忆
  writeTextAtomic(join(ud, 'content', 'memory', 'groups', GID, 'entities', 'groups', '猫群.md'),
    '# 群-猫群' + NL + NL + '## Current' + NL + '- 群：Bnn的猫群喵。' + NL);
  writeTextAtomic(join(ud, 'content', 'memory', 'groups', GID, 'entities', 'people', '欣芷.md'), '- 喜欢猫。' + NL);

  // 群史
  writeTextAtomic(join(ud, 'content', 'chronicle', 'group_' + GID, 'chronicle.md'), '十一月群里聊得挺热。' + NL);
  writeTextAtomic(join(ud, 'content', 'chronicle', 'group_' + GID, 'events.jsonl'),
    JSON.stringify({ id: 'e1', date: '2026-12-04', msgCount: 8, score: 70, participants: ['a', 'b'] }) + NL +
    JSON.stringify({ id: 'e2', date: '2026-12-06', msgCount: 50, score: 92, participants: ['a', 'b', 'c'] }) + NL);

  // 日记（角色名是变量，群目录用 gid 前 8 位）
  writeTextAtomic(join(ud, 'content', 'diary', '爱莉希雅', GID.slice(0, 8), '2026-12-01.md'), '十二月一日，晴天。' + NL);
  writeTextAtomic(join(ud, 'content', 'diary', '爱莉希雅', GID.slice(0, 8), '2026-12-02.md'), '十二月二日，想画画。' + NL);

  // 消息存档
  writeTextAtomic(join(ud, 'content', 'history', 'group_' + GID, '2026-12-01.jsonl'),
    JSON.stringify({ id: 'm1', s: 'AAAA', n: '欣芷', t: 1796134956924, k: 'text', x: '今天抽卡歪了' }) + NL +
    JSON.stringify({ id: 'm2', s: 'BBBB', n: 'Bnnforce', t: 1796135000000, k: 'text', x: '下次一定' }) + NL +
    JSON.stringify({ id: 'm3', s: 'CCCC', n: '鹤', t: 1796135100000, k: 'image', x: '暂不能查看该消息内容' }) + NL);

  // 生活流
  writeTextAtomic(join(ud, 'content', 'life', 'group_' + GID, 'today.jsonl'),
    JSON.stringify({ at: 1796861046590, hour: 8, activity: 'check_time', detail: '坐了一会儿' }) + NL +
    JSON.stringify({ at: 1796866567121, hour: 9, activity: 'recall', detail: '想起格蕾修' }) + NL);

  return { ws, ud };
}

const env1 = buildEnv();
const registered = [];
const fakeCtx = { tools: { register(t) { registered.push(t); } } };

await s.t('入口四个导出齐全', () => {
  s.eq(pluginName, 'bnnbot', 'name');
  s.eq(inject.includes('tools'), true, 'inject 含 tools');
  s.ok(Boolean(Config), 'Config 存在');
});

await s.t('工具名清单与工厂清单等长（防写了忘记注册）', () => {
  s.eq(TOOL_MAKERS.length, ALL_TOOL_NAMES.length, '数量');
  s.eq(new Set(ALL_TOOL_NAMES).size, ALL_TOOL_NAMES.length, '名字不重复');
});

await s.t('apply 注册全部工具', async () => {
  await apply(fakeCtx, { enabled: true, workspaceRoot: env1.ws, userDataRoot: env1.ud, debug: false, ownerIds: [UID] });
  s.eq(registered.length, ALL_TOOL_NAMES.length, '工具数');
  s.eq(registered.map((t) => t.name).sort(), ALL_TOOL_NAMES.slice().sort(), '工具名');
});

const byName = (n) => registered.find((t) => t.name === n);

await s.t('每个工具都有描述、参数 schema、输出 schema 与 render', () => {
  for (const t of registered) {
    s.ok(typeof t.description === 'string' && t.description.length > 10, t.name + ' description');
    s.eq(t.parameters && t.parameters.type, 'object', t.name + ' parameters.type');
    s.eq(t.output.schema.type, 'object', t.name + ' output.type');
    s.eq(typeof t.output.render, 'function', t.name + ' render');
    s.eq(typeof t.execute, 'function', t.name + ' execute');
  }
});

await s.t('read_points 读到余额与签到', async () => {
  const r = await byName('read_points').execute({ user_id: UID }, {});
  s.eq(r.found, true, 'found');
  s.eq(r.balance, 7, 'balance');
  s.eq(r.name, '流萤', 'name');
  s.eq(r.checkinTotalDays, 3, 'checkinTotalDays');
  s.eq(r.lastCheckinDate, '2026-12-01', 'lastCheckinDate');
});

await s.t('read_points 没记录返回 found=false 而不是抛', async () => {
  const r = await byName('read_points').execute({ user_id: OTHER }, {});
  s.eq(r.found, false, 'found');
  s.ok(typeof r.note === 'string' && r.note.length > 0, 'note');
});

await s.t('read_points 非法 user_id 抛错', async () => {
  await s.throws(() => byName('read_points').execute({ user_id: '../etc' }, {}), 'user_id', '非法 id');
});

await s.t('read_birthday 按日期排序并解析 openid', async () => {
  const r = await byName('read_birthday').execute({ group_id: GID }, {});
  s.eq(r.total, 2, 'total');
  s.eq(r.items.map((x) => x.date), ['01-19', '07-27'], '排序');
  s.eq(r.items[0].name, '欣芷', 'name');
  s.eq(r.items[0].openid, 'FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF', 'openid');
  s.eq(r.items[1].openid, undefined, '没有 openid 的条目');
});

await s.t('read_birthday 按月份筛选', async () => {
  const r = await byName('read_birthday').execute({ group_id: GID, month: 7 }, {});
  s.eq(r.items.map((x) => x.name), ['流萤'], 'items');
  s.eq(r.total, 2, 'total 仍是全部');
});

await s.t('read_birthday 没有生日档的群返回 0 条', async () => {
  const r = await byName('read_birthday').execute({ group_id: OTHER }, {});
  s.eq(r.total, 0, 'total');
  s.eq(r.items, [], 'items');
});

await s.t('read_people 读到小传', async () => {
  const r = await byName('read_people').execute({ user_id: UID }, {});
  s.eq(r.found, true, 'found');
  s.has(r.text, '星穹铁道', 'text');
  s.eq(r.truncated, false, 'truncated');
});

await s.t('read_people 没小传返回 found=false', async () => {
  const r = await byName('read_people').execute({ user_id: OTHER }, {});
  s.eq(r.found, false, 'found');
});

await s.t('read_memory 读到群综合卡与成员数', async () => {
  const r = await byName('read_memory').execute({ group_id: GID }, {});
  s.eq(r.found, true, 'found');
  s.has(r.text, '猫群', 'text');
  s.eq(r.peopleCount, 1, 'peopleCount');
});

await s.t('read_memory 截断参数生效', async () => {
  const r = await byName('read_memory').execute({ group_id: GID, max_chars: 200 }, {});
  s.ok(r.text.length <= 200, '长度');
  s.eq(r.truncated, false, '原文本来就短');
});

await s.t('read_chronicle 读正文与最近事件', async () => {
  const r = await byName('read_chronicle').execute({ group_id: GID }, {});
  s.eq(r.found, true, 'found');
  s.has(r.text, '聊得挺热', 'text');
  s.eq(r.eventCount, 2, 'eventCount');
  s.eq(r.recentEvents.length, 2, 'recentEvents');
  s.eq(r.recentEvents[0].date, '2026-12-06', '最近的在前');
  s.eq(r.recentEvents[0].participants, 3, 'participants 转人数');
});

await s.t('read_chronicle 没有群史返回 found=false', async () => {
  const r = await byName('read_chronicle').execute({ group_id: OTHER }, {});
  s.eq(r.found, false, 'found');
});

await s.t('read_diary 不给日期返回最近一篇', async () => {
  const r = await byName('read_diary').execute({ group_id: GID }, {});
  s.eq(r.found, true, 'found');
  s.eq(r.date, '2026-12-02', 'date');
  s.has(r.text, '想画画', 'text');
  s.eq(r.availableDays, 2, 'availableDays');
});

await s.t('read_diary 指定日期', async () => {
  const r = await byName('read_diary').execute({ group_id: GID, date: '2026-12-01' }, {});
  s.eq(r.date, '2026-12-01', 'date');
  s.has(r.text, '晴天', 'text');
});

await s.t('read_diary 日期不存在 / 格式非法', async () => {
  const r = await byName('read_diary').execute({ group_id: GID, date: '2020-01-01' }, {});
  s.eq(r.found, false, 'found');
  s.has(r.note, '这一天没有日记', 'note');
  await s.throws(() => byName('read_diary').execute({ group_id: GID, date: '12-01' }, {}), 'YYYY-MM-DD', '格式');
});

await s.t('read_history 读一整天并保留占位文案', async () => {
  const r = await byName('read_history').execute({ group_id: GID, date: '2026-12-01' }, {});
  s.eq(r.found, true, 'found');
  s.eq(r.total, 3, 'total');
  s.eq(r.items.length, 3, 'items');
  s.eq(r.items[0].name, '欣芷', 'name');
  s.eq(r.items[2].text, '暂不能查看该消息内容', '占位不猜');
  s.ok(/^\d{2}:\d{2}$/.test(r.items[0].time), 'time 形状');
});

await s.t('read_history 关键词过滤', async () => {
  const r = await byName('read_history').execute({ group_id: GID, date: '2026-12-01', keyword: '抽卡' }, {});
  s.eq(r.total, 3, 'total 是全量');
  s.eq(r.matched, 1, 'matched');
  s.eq(r.items[0].name, '欣芷', 'item');
});

await s.t('read_history 没存档的日期给出可查范围', async () => {
  const r = await byName('read_history').execute({ group_id: GID, date: '2020-01-01' }, {});
  s.eq(r.found, false, 'found');
  s.has(r.note, '2026-12-01', 'note 带最近可查');
});

await s.t('read_history 非法日期抛错', async () => {
  await s.throws(() => byName('read_history').execute({ group_id: GID, date: 'x' }, {}), 'YYYY-MM-DD', '格式');
});

await s.t('read_life 读今日生活流', async () => {
  const r = await byName('read_life').execute({ group_id: GID }, {});
  s.eq(r.found, true, 'found');
  s.eq(r.count, 2, 'count');
  s.eq(r.items[1].activity, 'recall', 'activity');
  s.has(r.items[1].detail, '格蕾修', 'detail');
});

await s.t('read_life limit 生效且只取最近', async () => {
  const r = await byName('read_life').execute({ group_id: GID, limit: 1 }, {});
  s.eq(r.items.length, 1, 'items');
  s.eq(r.items[0].hour, 9, '取的是最后一条');
});

await s.t('read_life 没有生活流返回 found=false', async () => {
  const r = await byName('read_life').execute({ group_id: OTHER }, {});
  s.eq(r.found, false, 'found');
});

await s.t('write_memory 追加一条并保留原文', async () => {
  const before = readFileSync(join(env1.ud, 'content', 'memory', 'groups', GID, 'entities', 'groups', '猫群.md'), 'utf8');
  const r = await byName('write_memory').execute({ group_id: GID, text: '今天群里在聊抽卡。', requested_by: UID }, {});
  s.eq(r.ok, true, 'ok');
  const after = readFileSync(r.file, 'utf8');
  s.has(after, before.trim(), '原文保留');
  s.has(after, '今天群里在聊抽卡。', '新内容');
  s.eq(existsSync(join(env1.ud, 'content', 'memory', 'groups', GID, 'entities', 'groups', '.猫群.md.lock')), false, '锁已释放');
});

await s.t('write_memory 连续两次都追加（不覆盖）', async () => {
  const r1 = await byName('write_memory').execute({ group_id: GID, text: '第二条。', requested_by: UID }, {});
  const r2 = await byName('write_memory').execute({ group_id: GID, text: '第三条。', requested_by: UID }, {});
  const text = readFileSync(r2.file, 'utf8');
  s.has(text, '今天群里在聊抽卡。', '第一条还在');
  s.has(text, '第二条。', '第二条');
  s.has(text, '第三条。', '第三条');
  s.ok(r2.totalLines > r1.totalLines - 1, '行数只增不减');
});

await s.t('write_memory 多行压成一行', async () => {
  const r = await byName('write_memory').execute({ group_id: GID, text: '第一行' + NL + '第二行' + NL + '第三行', requested_by: UID }, {});
  s.has(r.line, '第一行 第二行 第三行', '压平');
});

await s.t('write_memory 空文本抛错', async () => {
  await s.throws(() => byName('write_memory').execute({ group_id: GID, text: '   ', requested_by: UID }, {}), 'text', '空文本');
});

await s.t('write_memory 没有群卡时自动建', async () => {
  const r = await byName('write_memory').execute({ group_id: OTHER, text: '新群的第一次记忆。', requested_by: UID }, {});
  s.eq(r.ok, true, 'ok');
  s.has(readFileSync(r.file, 'utf8'), '新群的第一次记忆。', '内容');
});


await s.t('读工具默认读新路径（cutover 后不吃旧快照）', async () => {
  const ws = makeTempDir('tools-legacy-');
  const ud = join(ws, 'Bot', '用户数据');
  const legacyDir = join(ws, 'Bot', '人格', '积分');
  writeJsonAtomic(join(ud, '_registry.json'), {
    version: 1,
    counts: { kinds: 1, configs: 0, states: 0, logs: 0, caches: 0 },
    kinds: {
      points: { label: '积分', path: 'content/points', format: 'json-per-user', scope: 'user', writer: 'extension', readable: true, writable: 'owner', legacy: 'persona:积分' },
    },
    configs: {}, states: {}, logs: {}, caches: {},
  });
  // 新树（快照）：余额 1
  writeJsonAtomic(join(ud, 'content', 'points', UID + '.json'), { version: 1, openid: UID, name: '快照', balance: 1 });
  // 旧路径（真写者）：余额 99
  writeJsonAtomic(join(legacyDir, UID + '.json'), { version: 1, openid: UID, name: '真数据', balance: 99 });

  const got = [];
  await apply({ tools: { register(x) { got.push(x); } } }, { enabled: true, workspaceRoot: ws, userDataRoot: ud, ownerIds: [UID] });
  const r = await got.find((x) => x.name === 'read_points').execute({ user_id: UID }, {});
  s.eq(r.balance, 1, '读新路径（快照那份）');
  s.eq(r.name, '快照', '不是旧位置');
});

await s.t('写工具只写新路径（不污染旧路径）', async () => {
  const ws = makeTempDir('tools-write-');
  const ud = join(ws, 'Bot', '用户数据');
  const legacyMemory = join(ws, 'Bot', '人格', '记忆');
  writeJsonAtomic(join(ud, '_registry.json'), {
    version: 1,
    counts: { kinds: 1, configs: 0, states: 0, logs: 0, caches: 0 },
    kinds: {
      memory: { label: '群记忆', path: 'content/memory', format: 'markdown', scope: 'group', writer: 'extension', readable: true, writable: 'owner', legacy: 'persona:记忆' },
    },
    configs: {}, states: {}, logs: {}, caches: {},
  });
  writeTextAtomic(join(legacyMemory, 'groups', GID, 'entities', 'groups', '旧.md'), '# 旧' + NL);

  const got = [];
  await apply({ tools: { register(x) { got.push(x); } } }, { enabled: true, workspaceRoot: ws, userDataRoot: ud, ownerIds: [UID] });
  const w = await got.find((x) => x.name === 'write_memory').execute({ group_id: GID, text: '写新树。', requested_by: UID }, {});
  s.eq(w.ok, true, 'ok');
  s.ok(w.file.startsWith(join(ud, 'content', 'memory')), '写在 content/memory 下：' + w.file);
  s.eq(readFileSync(join(legacyMemory, 'groups', GID, 'entities', 'groups', '旧.md'), 'utf8'), '# 旧' + NL, '旧路径没被动');
});

await s.t('write_memory 无 ownerIds 配置时拒绝（fail-closed）', async () => {
  const env = buildEnv();
  const got = [];
  await apply({ tools: { register(x) { got.push(x); } } }, { enabled: true, workspaceRoot: env.ws, userDataRoot: env.ud });
  const w = await got.find((x) => x.name === 'write_memory').execute({ group_id: GID, text: '试试。', requested_by: UID }, {});
  s.eq(w.ok, false, 'ok');
  s.has(w.error, 'ownerIds', 'error 说明原因');
});

await s.t('write_memory 非主人被拒', async () => {
  const env = buildEnv();
  const got = [];
  await apply({ tools: { register(x) { got.push(x); } } }, { enabled: true, workspaceRoot: env.ws, userDataRoot: env.ud, ownerIds: [UID] });
  const w = await got.find((x) => x.name === 'write_memory').execute({ group_id: GID, text: '试试。', requested_by: OTHER }, {});
  s.eq(w.ok, false, 'ok');
  s.has(w.error, '只有主人能写', 'error');
});

await s.t('write_memory 缺 requested_by 直接抛错（参数层拦截）', async () => {
  await s.throws(() => byName('write_memory').execute({ group_id: GID, text: 'x' }, {}), 'requested_by', '缺参');
});

await s.t('write_birthday_add 写入后 read_birthday 能看到', async () => {
  const w = await byName('write_birthday_add').execute(
    { group_id: GID, name: '新来的', month: 3, day: 15, openid: OTHER, requested_by: UID }, {},
  );
  s.eq(w.ok, true, 'ok');
  s.has(w.line, '03-15 新来的', 'line');
  const r = await byName('read_birthday').execute({ group_id: GID, month: 3 }, {});
  s.eq(r.items.map((x) => x.name), ['新来的'], 'items');
  s.eq(r.items[0].openid, OTHER, 'openid 回读');
});

await s.t('write_birthday_add 重复写入不覆盖', async () => {
  const again = await byName('write_birthday_add').execute(
    { group_id: GID, name: '新来的', month: 3, day: 15, requested_by: UID }, {},
  );
  s.eq(again.ok, false, 'ok');
  s.has(again.error, '不覆盖', 'error');
});

await s.t('write_birthday_remove 归档删除且列表里消失', async () => {
  const r = await byName('write_birthday_remove').execute(
    { group_id: GID, name: '新来的', month: 3, day: 15, requested_by: UID }, {},
  );
  s.eq(r.ok, true, 'ok');
  s.ok(r.archivedTo.includes(join('archive', 'bak', 'birthday')), '归档路径');
  const list = await byName('read_birthday').execute({ group_id: GID, month: 3 }, {});
  s.eq(list.items, [], '列表清空');
});

await s.t('生日：群友能加自己的（openid == requested_by）', async () => {
  const env = buildEnv();
  const got = [];
  await apply({ tools: { register(x) { got.push(x); } } }, { enabled: true, workspaceRoot: env.ws, userDataRoot: env.ud, ownerIds: [UID] });
  const add = got.find((x) => x.name === 'write_birthday_add');
  const r = await add.execute({ group_id: GID, name: '群友甲', month: 5, day: 20, openid: OTHER, requested_by: OTHER }, {});
  s.eq(r.ok, true, 'ok');
  s.has(r.line, '05-20 群友甲', 'line');
});

await s.t('生日：群友不能替别人加', async () => {
  const env = buildEnv();
  const got = [];
  await apply({ tools: { register(x) { got.push(x); } } }, { enabled: true, workspaceRoot: env.ws, userDataRoot: env.ud, ownerIds: [UID] });
  const add = got.find((x) => x.name === 'write_birthday_add');
  const r = await add.execute({ group_id: GID, name: '别人', month: 6, day: 1, openid: UID, requested_by: OTHER }, {});
  s.eq(r.ok, false, 'ok');
  s.has(r.error, '只能添加自己的', 'error');
});

await s.t('生日：群友不许删（删除仍限主人）', async () => {
  const env = buildEnv();
  const got = [];
  await apply({ tools: { register(x) { got.push(x); } } }, { enabled: true, workspaceRoot: env.ws, userDataRoot: env.ud, ownerIds: [UID] });
  const rm = got.find((x) => x.name === 'write_birthday_remove');
  const r = await rm.execute({ group_id: GID, name: '欣芷', month: 1, day: 19, requested_by: OTHER }, {});
  s.eq(r.ok, false, 'ok');
  s.has(r.error, '只有主人能删', 'error');
});

await s.t('生日写工具：缺 ownerIds 时拒绝（fail-closed）', async () => {
  const env = buildEnv();
  const got = [];
  await apply({ tools: { register(x) { got.push(x); } } }, { enabled: true, workspaceRoot: env.ws, userDataRoot: env.ud });
  const rm = got.find((x) => x.name === 'write_birthday_remove');
  const r = await rm.execute({ group_id: GID, name: '欣芷', month: 1, day: 19, requested_by: UID }, {});
  s.eq(r.ok, false, 'ok');
  // 没配 ownerIds ⇒ 谁都不是主人 ⇒ 删除被拒（措辞是「只有主人能删」）
  s.has(r.error, '只有主人能删', 'error');
});

await s.t('生日写工具：非法月份在参数层被拦（返回 ok:false 不抛）', async () => {
  const r = await byName('write_birthday_add').execute(
    { group_id: GID, name: 'x', month: 13, day: 1, requested_by: UID }, {},
  );
  s.eq(r.ok, false, 'ok');
  s.has(r.error, 'month', 'error');
});

await s.t('list_data 覆盖六段与全部 kind', async () => {
  const r = await byName('list_data').execute({}, {});
  s.eq(r.root, env1.ud, 'root');
  s.eq(r.totalEntries, Object.keys(KINDS).length, 'totalEntries');
  s.eq(r.sections.map((x) => x.key), ['kinds', 'configs', 'states', 'logs', 'caches', 'archive'], 'sections');
  s.eq(r.kinds.length, Object.keys(KINDS).length, 'kinds');
  const points = r.sections.find((x) => x.key === 'kinds');
  s.eq(points.declared, Object.keys(KINDS).length, 'declared');
  s.eq(points.present, Object.keys(KINDS).length, 'present');
});

await s.t('list_data 按 section 过滤时不返回 kinds', async () => {
  const r = await byName('list_data').execute({ section: 'logs' }, {});
  s.eq(r.sections.map((x) => x.key), ['logs'], 'sections');
  s.eq(r.kinds, [], 'kinds');
});

await s.t('enabled=false 时一个工具都不注册', async () => {
  const got = [];
  await apply({ tools: { register(t) { got.push(t); } } }, { enabled: false, workspaceRoot: env1.ws, userDataRoot: env1.ud });
  s.eq(got.length, 0, '工具数');
});

await s.t('注册表损坏时工具仍注册，调用给出明确错误', async () => {
  const env2 = buildEnv();
  writeTextAtomic(join(env2.ud, '_registry.json'), '{broken');
  const got = [];
  await apply({ tools: { register(t) { got.push(t); } } }, { enabled: true, workspaceRoot: env2.ws, userDataRoot: env2.ud, ownerIds: [UID] });
  s.eq(got.length, ALL_TOOL_NAMES.length, '仍注册');
  const points = got.find((t) => t.name === 'read_points');
  await s.throws(() => points.execute({ user_id: UID }, {}), '没有这个 kind', '调用报错');
});

s.done();
