/**
 * verify-play-chain.mjs — 玩法完整链路（命令 → caps → 模块）
 *
 * 链路：
 *   群里 /签到 → 扩展包 commands/签到.mjs
 *     → 扩展包 lib/points/earn.mjs#doCheckin → caps.points.checkin
 *     → 插件 caps.points.checkin → play/points/earn.mjs#doCheckin（唯一实现）
 *
 * 同时验证：模块工具（play_*）在 modulesEnabled 下注册、行为与 caps 一致。
 */

import { mkdtempSync, mkdirSync, copyFileSync, readFileSync, writeFileSync, cpSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const BIZ = '/data/data/com.dsharnessmobile.shell/files/home/.dsh/plugins/dsh-bnnbot';
const E = '/storage/emulated/0/DSH/Bot/dshqqbot/extension-packs/bnn-custom';
const REAL_UD = '/storage/emulated/0/DSH/Bot/用户数据';

let pass = 0;
const fails = [];
const ok = (c, what, detail = '') => {
  if (c) { pass += 1; console.log('  ✓ ' + what + (detail ? '  ' + detail : '')); }
  else { fails.push(what + (detail ? ' :: ' + detail : '')); console.log('  ✗ ' + what + (detail ? '  ' + detail : '')); }
};

const ws = mkdtempSync(join(tmpdir(), 'chain-'));
const ud = join(ws, 'Bot', '用户数据');
mkdirSync(join(ud, 'logs'), { recursive: true });
mkdirSync(join(ud, 'state'), { recursive: true });
mkdirSync(join(ud, 'content', 'points'), { recursive: true });
copyFileSync(join(REAL_UD, '_registry.json'), join(ud, '_registry.json'));
cpSync(BIZ + '/modules/official', join(ws, 'Bot', 'modules'), { recursive: true });
writeFileSync(join(ud, 'state', 'modules.json'), JSON.stringify({
  version: 1, disabled: [],
  enabled: ['play-checkin', 'play-fortune', 'play-rps', 'play-dice', 'play-lottery', 'play-pairing'],
}), 'utf8');

const UID = '11111111111111111111111111111111';
writeFileSync(join(ud, 'content', 'points', UID + '.json'), JSON.stringify({ version: 1, openid: UID, name: '测试', balance: 100 }), 'utf8');

console.log('① 插件加载（modulesEnabled）');
const got = [];
const { apply } = await import(BIZ + '/lib/index.js');
await apply(
  { tools: { register: (t) => got.push(t) }, logger: { info() {}, warn() {}, error() {}, debug() {} } },
  { enabled: true, workspaceRoot: ws, userDataRoot: ud, dataRoot: '', ownerIds: [UID], modulesEnabled: true },
);
const b = globalThis[Symbol.for('bnnbot.admin.v1')];
ok(!!b, '管理桥已挂');
ok(got.length === 32, '工具 32 个（26 + 6 模块）', '实际 ' + got.length);
const playTools = got.filter((t) => t.name.startsWith('play_')).map((t) => t.name).sort();
ok(playTools.length === 6, '6 个玩法工具', playTools.join(','));

console.log('② caps 完整性（扩展包委派点）');
const need = ['read', 'store', 'balance', 'checkin', 'status', 'pay', 'refund', 'fortune', 'rps', 'play', 'pairing'];
const have = Object.keys(b.caps.points);
ok(need.every((k) => have.includes(k)), 'caps.points 键齐全', have.join(','));

console.log('③ 链路 A：扩展包 earn → caps（签到）');
const earn = await import(E + '/lib/points/earn.mjs');
const store = b.caps.points.store();
const r1 = await earn.doCheckin(store, { openid: UID, name: '测试' });
ok(r1.ok === true, '扩展包 doCheckin 成功', JSON.stringify(r1).slice(0, 80));
ok(r1.balance === 105, '余额 100 → 105', '实际 ' + r1.balance);

console.log('④ 链路 B：模块工具（play_checkin）');
const tool = got.find((t) => t.name === 'play_checkin');
const r2 = await tool.execute({ user_id: UID, requested_by: UID }, {});
ok(r2.ok === false && r2.reason === 'ALREADY', '模块工具同一天返回 ALREADY', JSON.stringify(r2).slice(0, 60));

console.log('⑤ 链路 C：玩法得分（骰子）');
const r3 = await earn.fromPlay(store, { openid: UID, gameId: 'dice' });
ok(r3.ok === true || r3.reason === 'GAME_CAP', 'ext fromPlay 走 caps', JSON.stringify(r3).slice(0, 70));
const diceTool = got.find((t) => t.name === 'play_dice');
const r4 = await diceTool.execute({ user_id: UID, requested_by: UID, expr: '1d6' }, {});
ok(r4.ok === true && r4.total >= 1 && r4.total <= 6, '模块骰子工具可用', 'total=' + r4.total);

console.log('⑥ 链路 D：抽签/猜拳/结缘 caps');
const r5 = await b.caps.points.fortune({ openid: UID, score: 8, dateKey: '2026-12-11' });
ok(r5 && (r5.ok === true || r5.reason), 'caps.points.fortune 可调', JSON.stringify(r5).slice(0, 60));
const r6 = await b.caps.points.rps({ openid: UID, result: 'win' });
ok(r6 && (r6.ok === true || r6.reason), 'caps.points.rps 可调', JSON.stringify(r6).slice(0, 60));
const r7 = await b.caps.points.pairing({ openid: UID, points: 5, dateKey: '2026-12-11' });
ok(r7 && (r7.ok === true || r7.reason), 'caps.points.pairing 可调', JSON.stringify(r7).slice(0, 60));

console.log('');
console.log('合计：' + pass + ' 通过 / ' + fails.length + ' 失败');
if (fails.length) process.exitCode = 1;
