/**
 * events/index.js — 事件处理注册（唯一分发点）
 *
 * 加一个能力 = 在这里加一行 `bus.on(...)`。
 * 扩展包那边**不用改**——它只负责 emit。
 *
 * 目前接入的：
 *   message      → 消息存档（追加 jsonl）
 *   message      → 成员台账（更新最后活跃/消息数）
 *   message      → 情绪轴（EMA 漂移，15 秒节流）
 *   message      → 关系分（衰减 + 消息计数，不猜分）
 *   member_join  → 成员台账（标记在群）
 *   member_leave → 成员台账（标记已退）
 *
 * @module dsh-bnnbot/events
 */

import { createHistoryHandler } from './handlers/history.js';
import { createMemberTouchHandler, createMemberChangeHandler } from './handlers/members.js';
import { createMoodHandler, createRelationHandler } from './handlers/persona.js';

/**
 * 把 handler 挂到总线上。
 *
 * @param {object} bus createBus() 的实例
 * @param {{paths:object, registry:object, logger?:object}} deps
 * @returns {()=>void} 卸载函数（插件 dispose 时调）
 */
export function registerHandlers(bus, deps) {
  const offs = [];
  offs.push(bus.on('message', createHistoryHandler(deps)));
  offs.push(bus.on('message', createMemberTouchHandler(deps)));
  offs.push(bus.on('message', createMoodHandler(deps)));
  offs.push(bus.on('message', createRelationHandler(deps)));
  offs.push(bus.on('member_join', createMemberChangeHandler(deps, 'join')));
  offs.push(bus.on('member_leave', createMemberChangeHandler(deps, 'leave')));
  return () => {
    for (const off of offs) {
      try { off(); } catch { /* 卸载失败忽略 */ }
    }
  };
}
