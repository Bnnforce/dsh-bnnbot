/**
 * birthday.test.mjs — 生日 kind 模块（列表 / 文件名 / 新增 / 归档删除）
 *
 * 直接测 kinds/birthday.js，不经过工具层：形状、命名规则、不覆盖、归档可恢复。
 */

import { join } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { createSuite, makeTempDir } from '../harness.mjs';
import { writeTextAtomic, writeJsonAtomic } from '../../lib/data/io/write.js';
import { listBirthdays, birthdayFileName, birthdayTemplate, addBirthday, removeBirthday, readBirthday } from '../../lib/data/kinds/birthday.js';

const s = createSuite('birthday');

const GID = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

function env() {
  const ws = makeTempDir('bday-');
  const ud = join(ws, 'Bot', '用户数据');
  writeJsonAtomic(join(ud, '_registry.json'), {
    version: 1,
    counts: { kinds: 1, configs: 0, states: 0, logs: 0, caches: 0 },
    kinds: {
      birthday: { label: '生日', path: 'content/birthday', format: 'markdown-per-group', scope: 'group', writer: 'extension', readable: true, writable: 'owner', legacy: null },
    },
    configs: {}, states: {}, logs: {}, caches: {},
  });
  return {
    paths: { userData: ud, registry: join(ud, '_registry.json') },
    registry: { kinds: { birthday: { path: 'content/birthday', writable: 'owner' } } },
    config: { ownerIds: ['OWNER1'] },
  };
}

await s.t('文件名：两位月份日期 + 名字', () => {
  s.eq(birthdayFileName(3, 5, '欣芷'), '03-05-欣芷.md', '补零');
  s.eq(birthdayFileName(12, 31, 'A B'), '12-31-A B.md', '允许空格');
});

await s.t('文件名：拒绝越界与危险字符', () => {
  for (const bad of [[13, 1, 'x'], [0, 1, 'x'], [1, 32, 'x'], [1, 0, 'x']]) {
    let threw = null;
    try { birthdayFileName(bad[0], bad[1], bad[2]); } catch (e) { threw = e; }
    s.ok(threw !== null, JSON.stringify(bad) + ' 应抛错');
  }
  for (const name of ['a/b', 'a\\b', 'a:b', 'a*b', '', '  ']) {
    let threw = null;
    try { birthdayFileName(1, 1, name); } catch (e) { threw = e; }
    s.ok(threw !== null, JSON.stringify(name) + ' 应抛错');
  }
});

await s.t('模板包含生日/openid/群/来源', () => {
  const t = birthdayTemplate({ groupId: GID, name: '欣芷', month: 1, day: 19, openid: 'ABC', note: '手动', by: '主人' });
  s.has(t, '每年 1 月 19 日', '日期');
  s.has(t, 'openid：ABC', 'openid');
  s.has(t, '群：' + GID, '群号');
  s.has(t, '说明：手动', 'note');
  s.has(t, '## History', '历史段');
});

await s.t('新增后能列出来，内容落盘正确', async () => {
  const d = env();
  const r = await addBirthday(d, { groupId: GID, name: '欣芷', month: 1, day: 19, openid: 'FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF' });
  s.eq(r.ok, true, 'ok');
  s.has(r.line, '01-19 欣芷', 'line');
  const text = readFileSync(r.file, 'utf8');
  s.has(text, 'FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF', 'openid 落盘');
  const list = listBirthdays(d, GID);
  s.eq(list.length, 1, '列表条数');
  s.eq(list[0].mmdd, '01-19', 'mmdd');
  s.eq(list[0].name, '欣芷', 'name');
});

await s.t('新增：同名同日不覆盖', async () => {
  const d = env();
  const a = await addBirthday(d, { groupId: GID, name: '欣芷', month: 1, day: 19 });
  s.eq(a.ok, true, '第一次');
  const b = await addBirthday(d, { groupId: GID, name: '欣芷', month: 1, day: 19, note: '换个说明' });
  s.eq(b.ok, false, '第二次被拒');
  s.has(b.error, '不覆盖', 'error 说明');
  s.eq(readFileSync(a.file, 'utf8').includes('换个说明'), false, '原文件没被改');
});

await s.t('新增：非法参数返回 ok:false（不抛）', async () => {
  const d = env();
  const r = await addBirthday(d, { groupId: GID, name: 'x', month: 13, day: 1 });
  s.eq(r.ok, false, 'ok');
  s.has(r.error, 'month', 'error');
});

await s.t('列表按日期排序', async () => {
  const d = env();
  await addBirthday(d, { groupId: GID, name: '七月', month: 7, day: 27 });
  await addBirthday(d, { groupId: GID, name: '一月', month: 1, day: 19 });
  await addBirthday(d, { groupId: GID, name: '同一月', month: 1, day: 5 });
  s.eq(listBirthdays(d, GID).map((x) => x.mmdd), ['01-05', '01-19', '07-27'], '顺序');
});

await s.t('删除：移到归档而不是真删', async () => {
  const d = env();
  const a = await addBirthday(d, { groupId: GID, name: '欣芷', month: 1, day: 19 });
  const r = await removeBirthday(d, { groupId: GID, fileName: '01-19-欣芷.md' });
  s.eq(r.ok, true, 'ok');
  s.eq(existsSync(a.file), false, '原文件已移走');
  s.eq(existsSync(r.archivedTo), true, '归档文件存在');
  s.has(r.archivedTo, join('archive', 'bak', 'birthday'), '归档路径');
  s.eq(listBirthdays(d, GID).length, 0, '列表里没了');
});

await s.t('删除：文件不存在返回 ok:false', async () => {
  const d = env();
  const r = await removeBirthday(d, { groupId: GID, fileName: '01-01-没有.md' });
  s.eq(r.ok, false, 'ok');
  s.has(r.error, '没有这个文件', 'error');
});

await s.t('删除：非法文件名拒绝（防穿越）', async () => {
  const d = env();
  for (const bad of ['../x.md', 'x.json', '', '01-01.md']) {
    const r = await removeBirthday(d, { groupId: GID, fileName: bad });
    s.eq(r.ok, false, JSON.stringify(bad));
  }
});

await s.t('readBirthday 读正文，缺文件返回 ok:false', async () => {
  const d = env();
  const a = await addBirthday(d, { groupId: GID, name: '欣芷', month: 1, day: 19 });
  const ok = readBirthday(d, GID, '01-19-欣芷.md');
  s.eq(ok.ok, true, 'ok');
  s.has(ok.text, '生日-欣芷', 'text');
  s.eq(readBirthday(d, GID, '02-02-无.md').ok, false, '缺文件');
  s.eq(a.ok, true, '前置');
});

await s.t('空群返回空列表（不抛）', () => {
  const d = env();
  s.eq(listBirthdays(d, '11111111111111111111111111111111'), [], '空');
});

s.done();
