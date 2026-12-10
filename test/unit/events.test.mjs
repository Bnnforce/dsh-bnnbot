/**
 * events.test.mjs — 事件总线 + 两个消费者（存档 / 成员台账）
 *
 * 三条纪律都要有用例守着：
 *   ① payload 校验（缺字段/未知类型 → 拒）
 *   ② handler 互不影响（一个抛错，另一个照跑）
 *   ③ 契约稳定（类型清单 = 声明表）
 */

import { join } from 'node:path';
import { readFileSync, readdirSync } from 'node:fs';
import { createSuite, makeTempDir } from '../harness.mjs';
import { writeJsonAtomic } from '../../lib/data/io/write.js';
import { createBus, EVENT_TYPES, validatePayload } from '../../lib/events/bus.js';
import { createHistoryHandler, dateKeyOf } from '../../lib/events/handlers/history.js';
import { createMemberTouchHandler, createMemberChangeHandler } from '../../lib/events/handlers/members.js';
import { readMembers } from '../../lib/data/kinds/members.js';
import { apply, BRIDGE_SYMBOL } from '../../lib/index.js';

const s = createSuite('events');

const GID = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const U1 = '22222222222222222222222222222222';
const U2 = '33333333333333333333333333333333';

const KINDS = {
  history: { label: '存档', path: 'content/history', format: 'jsonl-per-group', scope: 'group', writer: 'extension', readable: true, writable: 'system', legacy: null },
  members: { label: '台账', path: 'content/members', format: 'json-per-group', scope: 'group', writer: 'extension', readable: true, writable: 'system', legacy: null },
};

function build() {
  const ws = makeTempDir('ev-');
  const ud = join(ws, 'Bot', '用户数据');
  writeJsonAtomic(join(ud, '_registry.json'), {
    version: 1,
    counts: { kinds: 2, configs: 0, states: 0, logs: 0, caches: 0 },
    kinds: KINDS, configs: {}, states: {}, logs: {}, caches: {},
  });
  return { ws, ud, deps: { paths: { userData: ud, registry: join(ud, '_registry.json') }, registry: { kinds: KINDS } } };
}

// ── 总线本体 ──
await s.t('类型清单 = 声明表', () => {
  s.eq(Object.keys(EVENT_TYPES).sort(), ['member_join', 'member_leave', 'message', 'tick'], '类型');
});

await s.t('未知类型被拒', () => {
  const v = validatePayload('nope', {});
  s.eq(v.ok, false, 'ok');
  s.has(v.errors[0], '未知事件类型', 'error');
});

await s.t('缺必填字段被拒，且列出所有缺失项', () => {
  const v = validatePayload('message', { groupId: GID });
  s.eq(v.ok, false, 'ok');
  s.eq(v.errors.length, 3, '缺 senderId/text/ts');
});

await s.t('非法 id 被拒（防路径穿越）', () => {
  s.eq(validatePayload('message', { groupId: '../etc', senderId: U1, text: 'x', ts: 1 }).ok, false, '非法 gid');
  s.eq(validatePayload('message', { groupId: GID, senderId: U1, text: 'x', ts: 1 }).ok, true, '合法');
});

await s.t('handler 互不影响：一个抛错，另一个照跑', async () => {
  const bus = createBus();
  let ok = 0;
  bus.on('message', () => { throw new Error('炸了'); });
  bus.on('message', () => { ok += 1; });
  const r = await bus.emit('message', { groupId: GID, senderId: U1, text: 'hi', ts: 1 });
  s.eq(ok, 1, '第二个 handler 执行了');
  s.eq(r.handled, 1, 'handled');
  s.eq(r.failed, 1, 'failed');
  s.eq(r.ok, false, '整体 ok=false 但没抛');
  s.has(r.errors[0], '炸了', '错误被收集');
});

await s.t('注册未知类型直接抛；取消注册生效', async () => {
  const bus = createBus();
  let threw = null;
  try { bus.on('nope', () => {}); } catch (e) { threw = e; }
  s.ok(threw !== null, '应抛');
  let n = 0;
  const off = bus.on('message', () => { n += 1; });
  await bus.emit('message', { groupId: GID, senderId: U1, text: 'a', ts: 1 });
  off();
  await bus.emit('message', { groupId: GID, senderId: U1, text: 'b', ts: 1 });
  s.eq(n, 1, '取消后不再触发');
});

await s.t('计数器统计 emit/handled/failed', async () => {
  const bus = createBus();
  bus.on('message', () => {});
  bus.on('message', () => { throw new Error('x'); });
  await bus.emit('message', { groupId: GID, senderId: U1, text: 'a', ts: 1 });
  const st = bus.stats();
  s.eq(st.emitted, 1, 'emitted');
  s.eq(st.handled, 1, 'handled');
  s.eq(st.failed, 1, 'failed');
});

// ── 消费者：消息存档 ──
const env = build();

await s.t('存档：一条消息落一行，形状与旧存档一致', async () => {
  const h = createHistoryHandler(env.deps);
  const ts = Date.UTC(2026, 11, 10, 3, 0, 0);
  await h({ groupId: GID, senderId: U1, senderName: '流萤', text: '今天也在抽卡', ts, kind: 'text', msgId: 'm1' });
  const dir = join(env.ud, 'content', 'history', 'group_' + GID);
  const files = readdirSync(dir);
  s.eq(files, [dateKeyOf(ts) + '.jsonl'], '按日期一个文件');
  const line = JSON.parse(readFileSync(join(dir, files[0]), 'utf8').trim());
  s.eq(line.s, U1, 's');
  s.eq(line.n, '流萤', 'n');
  s.eq(line.t, ts, 't');
  s.eq(line.k, 'text', 'k');
  s.eq(line.x, '今天也在抽卡', 'x');
  s.eq(line.id, 'm1', 'id');
});

await s.t('存档：第二条追加，不覆盖', async () => {
  const h = createHistoryHandler(env.deps);
  await h({ groupId: GID, senderId: U2, senderName: '乙', text: '第二条', ts: Date.UTC(2026, 11, 10, 4, 0, 0) });
  const file = join(env.ud, 'content', 'history', 'group_' + GID, dateKeyOf(Date.UTC(2026, 11, 10, 4)) + '.jsonl');
  const lines = readFileSync(file, 'utf8').trim().split('\n');
  s.eq(lines.length, 2, '两行');
});

// ── 消费者：成员台账 ──
await s.t('台账：消息累加 messageCount 与 lastSeenAt', async () => {
  const h = createMemberTouchHandler(env.deps);
  await h({ groupId: GID, senderId: U1, senderName: '流萤', text: 'a', ts: 1000 });
  await h({ groupId: GID, senderId: U1, senderName: '流萤', text: 'b', ts: 2000 });
  const m = readMembers(env.deps, GID);
  s.eq(Object.keys(m.members).length, 1, '一人');
  s.eq(m.members[U1].messageCount, 2, '消息数');
  s.eq(m.members[U1].firstSeenAt, 1000, '首次');
  s.eq(m.members[U1].lastSeenAt, 2000, '最近');
});

await s.t('台账：进群建立、退群标记，再说话会清掉退群标记', async () => {
  const joinH = createMemberChangeHandler(env.deps, 'join');
  const leaveH = createMemberChangeHandler(env.deps, 'leave');
  const touch = createMemberTouchHandler(env.deps);
  const U3 = 'AABBCCDDEEFF00112233445566778899';
  await joinH({ groupId: GID, userId: U3, userName: '新人', ts: 100 });
  s.eq(readMembers(env.deps, GID).members[U3].left, false, '在群');
  await leaveH({ groupId: GID, userId: U3, ts: 200 });
  s.eq(readMembers(env.deps, GID).members[U3].left, true, '已退');
  await touch({ groupId: GID, senderId: U3, text: '我又回来了', ts: 300 });
  const m = readMembers(env.deps, GID).members[U3];
  s.eq(m.left, false, '说了话就算回来了');
  s.eq(m.leftAt, undefined, '退群时间清掉');
});

// ── 桥 ──
await s.t('apply 后全局桥可用，emit 一次命中两个消费者', async () => {
  const env2 = build();
  await apply(
    { tools: { register() {} }, logger: { info() {}, warn() {}, error() {}, debug() {} } },
    { enabled: true, workspaceRoot: env2.ws, userDataRoot: env2.ud },
  );
  const bridge = globalThis[BRIDGE_SYMBOL];
  s.ok(bridge && bridge.version === 1, '桥存在且版本 1');
  s.ok(bridge.types().includes('message'), '能发现事件类型');
  const r = await bridge.emit('message', { groupId: GID, senderId: U1, senderName: '流萤', text: '通过桥发来的', ts: Date.now() });
  s.eq(r.ok, true, 'ok');
  s.ok(r.handled >= 2, '消费者跑了（存档/台账/情绪/关系，实际 ' + r.handled + '）');
  const m = readMembers(env2.deps, GID);
  s.eq(m.members[U1].messageCount, 1, '台账更新了');
});

await s.t('桥：坏 payload 被拒且不写任何数据', async () => {
  const env3 = build();
  await apply(
    { tools: { register() {} }, logger: { info() {}, warn() {}, error() {}, debug() {} } },
    { enabled: true, workspaceRoot: env3.ws, userDataRoot: env3.ud },
  );
  const bridge = globalThis[BRIDGE_SYMBOL];
  const r = await bridge.emit('message', { groupId: GID });
  s.eq(r.ok, false, '拒了');
  s.eq(readMembers(env3.deps, GID).members, {}, '台账没被写');
});

s.done();
