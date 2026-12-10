/**
 * events/bus.js — 事件总线（统一入口）
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * 为什么要有它
 *
 * QQ 消息只有 qqbot 扩展收得到，插件收不到。以前的做法是「每个能力各接一次桥」，
 * 结果是 15 个 inbound 各写一份数据路径和并发处理 —— 那就是不统一。
 *
 * 现在：扩展包只做**投递**（emit 一次），插件内部**分发**给各 handler。
 * 加新能力 = 加一个 handler，扩展包那个 router 一行都不用改。
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * 三条纪律
 *
 *   ① payload 必须有 schema（`EVENT_TYPES`），不认识的事件类型直接拒
 *   ② handler 之间互不影响：一个抛错只记录，不中断其它 handler
 *   ③ 事件类型只增不改：改字段名等于改契约，老投递方会静默失败
 *
 * @module dsh-bnnbot/events/bus
 */

/**
 * 事件契约表。
 *
 * 每个类型声明必需字段与类型，`emit` 时逐条校验（fail-closed）。
 * 加类型 = 在这里加一条 + 在 events/index.js 注册 handler。
 */
export const EVENT_TYPES = Object.freeze({
  /** 收到一条群消息（已过上游过滤）。 */
  message: {
    label: '群消息',
    fields: {
      groupId: 'id',
      senderId: 'id',
      text: 'text',
      ts: 'number',
    },
    optional: {
      senderName: 'string',
      kind: 'string',
      msgId: 'string',
    },
  },
  /** 有人进群。 */
  member_join: {
    label: '进群',
    fields: { groupId: 'id', userId: 'id', ts: 'number' },
    optional: { userName: 'string' },
  },
  /** 有人退群。 */
  member_leave: {
    label: '退群',
    fields: { groupId: 'id', userId: 'id', ts: 'number' },
    optional: {},
  },
  /** 定时心跳（插件自己的定时器或扩展包的 tick 都能投）。 */
  tick: {
    label: '心跳',
    fields: { ts: 'number' },
    optional: { source: 'string' },
  },
});

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * 校验 payload。
 *
 * @param {string} type
 * @param {object} payload
 * @returns {{ok:boolean, errors:string[]}}
 */
export function validatePayload(type, payload) {
  const spec = EVENT_TYPES[type];
  if (!spec) return { ok: false, errors: ['未知事件类型：' + type] };
  if (!payload || typeof payload !== 'object') return { ok: false, errors: ['payload 必须是对象'] };
  const errors = [];
  for (const [key, kind] of Object.entries(spec.fields)) {
    const v = payload[key];
    if (v === undefined || v === null || v === '') { errors.push(key + ' 必填'); continue; }
    if (kind === 'id' && !ID_RE.test(String(v))) errors.push(key + ' 不是合法 id');
    if (kind === 'text' && typeof v !== 'string') errors.push(key + ' 必须是字符串');
    if (kind === 'number' && !Number.isFinite(Number(v))) errors.push(key + ' 必须是数字');
  }
  for (const [key, kind] of Object.entries(spec.optional || {})) {
    const v = payload[key];
    if (v === undefined || v === null) continue;
    if (kind === 'string' && typeof v !== 'string') errors.push(key + ' 必须是字符串');
  }
  return { ok: errors.length === 0, errors };
}

/**
 * 建一个总线。
 *
 * @param {{logger?:object}} [opts]
 * @returns {{on:Function, emit:Function, handlersOf:Function, stats:Function, types:Function}}
 */
export function createBus(opts = {}) {
  const logger = opts.logger || null;
  /** @type {Map<string, Function[]>} */
  const table = new Map();
  const counters = { emitted: 0, handled: 0, failed: 0 };

  return {
    /**
     * 注册一个 handler。返回取消注册函数。
     *
     * @param {string} type
     * @param {(payload:object, ctx:object)=>any} fn
     * @returns {()=>void}
     */
    on(type, fn) {
      if (!EVENT_TYPES[type]) throw new Error('未知事件类型：' + type);
      if (typeof fn !== 'function') throw new Error('handler 必须是函数');
      const list = table.get(type) || [];
      list.push(fn);
      table.set(type, list);
      return () => {
        const now = table.get(type) || [];
        const i = now.indexOf(fn);
        if (i >= 0) now.splice(i, 1);
      };
    },

    /**
     * 投递一个事件。**不抛**：校验失败/ handler 失败都返回结构化结果。
     *
     * @param {string} type
     * @param {object} payload
     * @returns {{ok:boolean, type:string, handled:number, failed:number, errors:string[]}}
     */
    async emit(type, payload) {
      const check = validatePayload(type, payload);
      if (!check.ok) {
        if (logger) logger.warn('事件被拒（' + type + '）：' + check.errors.join('; '));
        return { ok: false, type, handled: 0, failed: 0, errors: check.errors };
      }
      counters.emitted += 1;
      const handlers = (table.get(type) || []).slice();
      const errors = [];
      let handled = 0;
      let failed = 0;
      for (const fn of handlers) {
        try {
          await fn(payload, { type, logger });
          handled += 1;
          counters.handled += 1;
        } catch (e) {
          failed += 1;
          counters.failed += 1;
          errors.push(e instanceof Error ? e.message : String(e));
          if (logger) logger.error('handler 失败（' + type + '）：' + (e instanceof Error ? e.message : String(e)));
        }
      }
      return { ok: failed === 0, type, handled, failed, errors };
    },

    /** 某类型注册了几个 handler。 */
    handlersOf(type) {
      return (table.get(type) || []).length;
    },

    /** 计数器（诊断用）。 */
    stats() {
      return { ...counters, types: table.size };
    },

    /** 已声明的事件类型清单（给扩展包侧做能力发现）。 */
    types() {
      return Object.keys(EVENT_TYPES);
    },
  };
}
