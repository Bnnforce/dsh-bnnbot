/**
 * policy.test.mjs — 写入权限判定矩阵
 *
 * writable 字段只有在这里被真执行，注册表才不会变成一纸声明。
 * 重点测「默认拒绝」：少配一项、少给一个参数，都必须拒。
 */

import { createSuite } from '../harness.mjs';
import { canWrite, denyMessage, WRITABLE_VALUES } from '../../lib/data/policy.js';

const s = createSuite('policy');

const OWNER = 'AAAA';
const FRIEND = 'BBBB';

await s.t('writable=all：谁都能写', () => {
  const v = canWrite({ entry: { writable: 'all' }, requestedBy: '' });
  s.eq(v.allowed, true, 'allowed');
  s.eq(v.rule, 'all', 'rule');
});

await s.t('writable=owner：主人在列表里才放行', () => {
  s.eq(canWrite({ entry: { writable: 'owner' }, requestedBy: OWNER, ownerIds: [OWNER] }).allowed, true, '主人');
  s.eq(canWrite({ entry: { writable: 'owner' }, requestedBy: FRIEND, ownerIds: [OWNER] }).allowed, false, '群友');
});

await s.t('writable=owner：ownerIds 为空一律拒绝（fail-closed）', () => {
  const v = canWrite({ entry: { writable: 'owner' }, requestedBy: OWNER, ownerIds: [] });
  s.eq(v.allowed, false, 'allowed');
  s.has(v.reason, 'ownerIds', 'reason 说明为什么');
});

await s.t('writable=owner：没给 requested_by 也拒绝', () => {
  const v = canWrite({ entry: { writable: 'owner' }, requestedBy: '', ownerIds: [OWNER] });
  s.eq(v.allowed, false, 'allowed');
  s.has(v.reason, 'requested_by', 'reason');
});

await s.t('writable=self：只能写自己的', () => {
  s.eq(canWrite({ entry: { writable: 'self' }, requestedBy: OWNER, ownerId: OWNER }).allowed, true, '自己');
  s.eq(canWrite({ entry: { writable: 'self' }, requestedBy: FRIEND, ownerId: OWNER }).allowed, false, '别人');
});

await s.t('writable=self：缺归属者或请求者都拒绝', () => {
  s.eq(canWrite({ entry: { writable: 'self' }, requestedBy: OWNER, ownerId: '' }).allowed, false, '缺 ownerId');
  s.eq(canWrite({ entry: { writable: 'self' }, requestedBy: '', ownerId: OWNER }).allowed, false, '缺 requestedBy');
});


await s.t('owner_or_self + add：主人可加任何人', () => {
  const v = canWrite({ entry: { writable: 'owner_or_self' }, requestedBy: OWNER, ownerIds: [OWNER], ownerId: FRIEND, action: 'add' });
  s.eq(v.allowed, true, 'allowed');
  s.eq(v.reason, '主人写入', 'reason');
});

await s.t('owner_or_self + add：群友只能加自己的', () => {
  const self = canWrite({ entry: { writable: 'owner_or_self' }, requestedBy: FRIEND, ownerIds: [OWNER], ownerId: FRIEND, action: 'add' });
  s.eq(self.allowed, true, '自己的');
  s.eq(self.reason, '添加自己的记录', 'reason');

  const other = canWrite({ entry: { writable: 'owner_or_self' }, requestedBy: FRIEND, ownerIds: [OWNER], ownerId: OWNER, action: 'add' });
  s.eq(other.allowed, false, '替别人加');
  s.has(other.reason, '只能添加自己的', 'reason');

  const noId = canWrite({ entry: { writable: 'owner_or_self' }, requestedBy: FRIEND, ownerIds: [OWNER], ownerId: '', action: 'add' });
  s.eq(noId.allowed, false, '没给 openid');
  s.has(noId.reason, 'openid', 'reason');
});

await s.t('owner_or_self + remove/append：群友一律不许', () => {
  for (const action of ['remove', 'append', 'update']) {
    const v = canWrite({ entry: { writable: 'owner_or_self' }, requestedBy: FRIEND, ownerIds: [OWNER], ownerId: FRIEND, action });
    s.eq(v.allowed, false, action);
    s.has(v.reason, '只有主人能', 'reason ' + action);
  }
});

await s.t('owner_or_self：没给 requested_by 也拒', () => {
  const v = canWrite({ entry: { writable: 'owner_or_self' }, requestedBy: '', ownerIds: [OWNER], ownerId: OWNER, action: 'add' });
  s.eq(v.allowed, false, 'allowed');
  s.has(v.reason, 'requested_by', 'reason');
});

await s.t('writable=system：程序专属，模型一律不许', () => {
  const v = canWrite({ entry: { writable: 'system' }, requestedBy: OWNER, ownerIds: [OWNER] });
  s.eq(v.allowed, false, 'allowed');
  s.has(v.reason, '程序维护', 'reason');
});

await s.t('未声明 / 未知 writable：拒绝', () => {
  for (const bad of [undefined, '', 'none', 'whatever', null]) {
    const v = canWrite({ entry: { writable: bad }, requestedBy: OWNER, ownerIds: [OWNER] });
    s.eq(v.allowed, false, String(bad));
    s.eq(v.rule, 'none', 'rule 归一');
  }
});

await s.t('条目缺失也拒绝（不抛）', () => {
  s.eq(canWrite({}).allowed, false, '无 entry');
  s.eq(canWrite(null).allowed, false, 'null');
});

await s.t('denyMessage 统一措辞', () => {
  const msg = denyMessage({ rule: 'owner', reason: '这类数据只有主人能写' });
  s.has(msg, '写入被拒绝', '前缀');
  s.has(msg, 'owner', '规则名');
  s.has(msg, '只有主人', '原因');
});

await s.t('WRITABLE_VALUES 覆盖全部合法值', () => {
  s.eq(WRITABLE_VALUES.slice().sort(), ['all', 'none', 'owner', 'owner_or_self', 'self', 'system'], '清单');
});

await s.t('ownerIds 里的空白项被忽略（不会让空串变成主人）', () => {
  // 调用方正常会先 trim 过滤；这里确认不能因空串误放行
  const v = canWrite({ entry: { writable: 'owner' }, requestedBy: '  ', ownerIds: [''] });
  s.eq(v.allowed, false, 'allowed');
});

s.done();
