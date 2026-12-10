/**
 * events/handlers/members.js — 成员事件 → 群成员台账
 *
 * 形状：content/members/<gid>.json
 *   { "version":1, "gid":"…", "members": { "<uid>": { name, firstSeenAt, lastSeenAt, messageCount, left, leftAt } } }
 *
 * 读-改-写全程持锁（一条消息就会触发一次更新，必须防丢更新）。
 *
 * @module dsh-bnnbot/events/handlers/members
 */

import { readMembers, updateMembers } from '../../data/kinds/members.js';

/**
 * 消息 → 更新 lastSeenAt / messageCount。
 *
 * @param {{paths:object, registry:object}} deps
 * @returns {(payload:object)=>Promise<void>}
 */
export function createMemberTouchHandler(deps) {
  return async function onMessage(payload) {
    const ts = Number(payload.ts) || Date.now();
    await updateMembers(deps, payload.groupId, (data) => {
      const m = data.members[payload.senderId] || { firstSeenAt: ts, messageCount: 0 };
      m.name = payload.senderName || m.name || '';
      m.firstSeenAt = Number(m.firstSeenAt) || ts;
      m.lastSeenAt = ts;
      m.messageCount = (Number(m.messageCount) || 0) + 1;
      if (m.left === true) { m.left = false; delete m.leftAt; }
      data.members[payload.senderId] = m;
    });
  };
}

/**
 * 进群 / 退群。
 *
 * @param {{paths:object, registry:object}} deps
 * @param {'join'|'leave'} kind
 * @returns {(payload:object)=>Promise<void>}
 */
export function createMemberChangeHandler(deps, kind) {
  return async function onMemberChange(payload) {
    const ts = Number(payload.ts) || Date.now();
    await updateMembers(deps, payload.groupId, (data) => {
      const m = data.members[payload.userId] || { firstSeenAt: ts, messageCount: 0 };
      m.name = payload.userName || m.name || '';
      m.firstSeenAt = Number(m.firstSeenAt) || ts;
      m.lastSeenAt = ts;
      if (kind === 'join') { m.left = false; delete m.leftAt; }
      else { m.left = true; m.leftAt = ts; }
      data.members[payload.userId] = m;
    });
  };
}
