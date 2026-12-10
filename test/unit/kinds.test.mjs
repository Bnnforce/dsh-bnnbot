/**
 * kinds.test.mjs — 七个 kind 模块的形状契约
 *
 * 直接测 `data/kinds/*.js`，不经过工具层：
 * 磁盘形状只在这一层定义，所以「缺文件 / 坏行 / 空目录」的边界都在这测。
 */

import { join } from 'node:path';
import { createSuite, makeTempDir } from '../harness.mjs';
import { writeJsonAtomic, writeTextAtomic } from '../../lib/data/io/write.js';
import { readPoints, listPointAccounts } from '../../lib/data/kinds/points.js';
import { readPeople, listPeople } from '../../lib/data/kinds/people.js';
import { readMemory, appendMemory, toMemoryLine } from '../../lib/data/kinds/memory.js';
import { readChronicle } from '../../lib/data/kinds/chronicle.js';
import { readDiary, listDiaryDays, findDiaryDir } from '../../lib/data/kinds/diary.js';
import { readHistory, listHistoryDays } from '../../lib/data/kinds/history.js';
import { readLife } from '../../lib/data/kinds/life.js';

const s = createSuite('kinds');

const GID = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const UID = '22222222222222222222222222222222';
const OTHER = '11111111111111111111111111111111';
const NL = '\n';

const KINDS = {};
for (const k of ['points', 'people', 'memory', 'chronicle', 'diary', 'history', 'life']) {
  KINDS[k] = { label: k, path: 'content/' + k, format: 'json', scope: 'group', writer: 'extension', readable: true, writable: 'owner', legacy: null };
}

function build() {
  const ws = makeTempDir('kinds-');
  const ud = join(ws, 'Bot', '用户数据');
  writeJsonAtomic(join(ud, '_registry.json'), {
    version: 1,
    counts: { kinds: 7, configs: 0, states: 0, logs: 0, caches: 0 },
    kinds: KINDS, configs: {}, states: {}, logs: {}, caches: {},
  });
  writeJsonAtomic(join(ud, 'content', 'points', UID + '.json'), { name: '流萤', balance: 7, checkin: { totalDays: 3, lastDate: '2026-12-01' }, fortune: { lastDateKey: '2026-12-01', lastScore: 5 } });
  writeTextAtomic(join(ud, 'content', 'people', UID + '.md'), '常聊星穹铁道。' + NL);
  writeTextAtomic(join(ud, 'content', 'memory', 'groups', GID, 'entities', 'groups', '猫群.md'), '# 群-猫群' + NL + '- 群：Bnn的猫群喵。' + NL);
  writeTextAtomic(join(ud, 'content', 'memory', 'groups', GID, 'entities', 'people', '欣芷.md'), '- 喜欢猫。' + NL);
  writeTextAtomic(join(ud, 'content', 'chronicle', 'group_' + GID, 'chronicle.md'), '十一月聊得挺热。' + NL);
  writeTextAtomic(join(ud, 'content', 'chronicle', 'group_' + GID, 'events.jsonl'), JSON.stringify({ date: '2026-12-06', msgCount: 50, score: 92, participants: ['a', 'b', 'c'] }) + NL);
  writeTextAtomic(join(ud, 'content', 'diary', '爱莉希雅', GID.slice(0, 8), '2026-12-02.md'), '十二月二日。' + NL);
  writeTextAtomic(join(ud, 'content', 'history', 'group_' + GID, '2026-12-01.jsonl'),
    JSON.stringify({ s: 'AAAA', n: '欣芷', t: 1796134956924, k: 'text', x: '今天抽卡歪了' }) + NL + '{broken}' + NL);
  writeTextAtomic(join(ud, 'content', 'life', 'group_' + GID, 'today.jsonl'), JSON.stringify({ hour: 9, activity: 'recall', detail: '想起格蕾修' }) + NL);
  return { paths: { userData: ud, registry: join(ud, '_registry.json') }, registry: { kinds: KINDS } };
}

const deps = build();

await s.t('points：读到余额与签到，坏 id 抛错', () => {
  const r = readPoints(deps, UID);
  s.eq(r.found, true, 'found');
  s.eq(r.balance, 7, 'balance');
  s.eq(r.checkinTotalDays, 3, 'checkinTotalDays');
  s.eq(readPoints(deps, OTHER).found, false, '没记录');
  s.eq(listPointAccounts(deps), [UID], '账本清单');
  let threw = null;
  try { readPoints(deps, '../x'); } catch (e) { threw = e; }
  s.ok(threw !== null, '非法 id 应抛');
});

await s.t('people：读小传 + 清单', () => {
  const r = readPeople(deps, UID);
  s.eq(r.found, true, 'found');
  s.has(r.text, '星穹铁道', 'text');
  s.eq(r.truncated, false, 'truncated');
  s.eq(readPeople(deps, OTHER).found, false, '没小传');
  s.eq(listPeople(deps), [UID], '清单');
});

await s.t('memory：读群卡 + 成员数', () => {
  const r = readMemory(deps, GID);
  s.eq(r.found, true, 'found');
  s.has(r.text, '猫群', 'text');
  s.eq(r.peopleCount, 1, 'peopleCount');
  s.eq(readMemory(deps, OTHER).found, false, '空群');
});

await s.t('memory：追加一条，多行压平，原文保留', async () => {
  const before = readMemory(deps, GID).text;
  const r = await appendMemory(deps, GID, toMemoryLine('一行' + NL + '两行'));
  s.eq(r.ok, true, 'ok');
  s.has(r.line, '一行 两行', '压平');
  const after = readMemory(deps, GID).text;
  s.has(after, before, '原文保留');
  s.has(after, '一行 两行', '新内容');
});

await s.t('memory：toMemoryLine 截断到 500', () => {
  const long = 'x'.repeat(900);
  s.eq(toMemoryLine(long).length, 500, '长度');
});

await s.t('chronicle：正文 + 最近事件（participants 转人数）', () => {
  const r = readChronicle(deps, GID, 3);
  s.eq(r.found, true, 'found');
  s.eq(r.eventCount, 1, 'eventCount');
  s.eq(r.recentEvents[0].participants, 3, '人数');
  s.eq(r.recentEvents[0].date, '2026-12-06', 'date');
  s.eq(readChronicle(deps, OTHER).found, false, '空群');
});

await s.t('diary：按 gid 前 8 位找目录，读最近一篇', () => {
  s.ok(findDiaryDir(deps.paths.userData + '/content/diary', GID) !== null, '找到目录');
  s.eq(listDiaryDays(deps, GID), ['2026-12-02'], '天数');
  const r = readDiary(deps, GID);
  s.eq(r.date, '2026-12-02', 'date');
  s.has(r.text, '十二月二日', 'text');
});

await s.t('diary：指定不存在日期 / 格式非法', () => {
  const miss = readDiary(deps, GID, '2020-01-01');
  s.eq(miss.found, false, 'found');
  s.has(miss.note, '这一天没有日记', 'note');
  let threw = null;
  try { readDiary(deps, GID, '12-02'); } catch (e) { threw = e; }
  s.ok(threw !== null, '格式非法应抛');
});

await s.t('history：读一天，坏行计数，关键词过滤', () => {
  s.eq(listHistoryDays(deps, GID), ['2026-12-01'], '可查日期');
  const r = readHistory(deps, GID, '2026-12-01');
  s.eq(r.total, 1, 'total');
  s.has(r.note, '跳过 1 行', '坏行提示');
  const kw = readHistory(deps, GID, '2026-12-01', { keyword: '抽卡' });
  s.eq(kw.matched, 1, 'matched');
  const none = readHistory(deps, GID, '2026-12-01', { keyword: '不存在' });
  s.eq(none.matched, 0, '无命中');
});

await s.t('history：没存档的日期给出可查范围', () => {
  const r = readHistory(deps, GID, '2020-01-01');
  s.eq(r.found, false, 'found');
  s.has(r.note, '2026-12-01', '范围');
});

await s.t('life：读今日，limit 只取最近', () => {
  const r = readLife(deps, GID);
  s.eq(r.found, true, 'found');
  s.eq(r.count, 1, 'count');
  s.eq(r.items[0].activity, 'recall', 'activity');
  s.eq(readLife(deps, OTHER).found, false, '空群');
});

await s.t('所有模块：kind 不在注册表时抛明确错误', () => {
  const bare = { paths: deps.paths, registry: { kinds: {} } };
  let threw = null;
  try { readPoints(bare, UID); } catch (e) { threw = e; }
  s.ok(threw !== null, '应抛');
  s.has(threw.message, '没有这个 kind', '消息');
});

s.done();
