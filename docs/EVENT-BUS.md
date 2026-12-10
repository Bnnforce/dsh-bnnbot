# 事件总线（唯一入口）

## 为什么这样设计

QQ 消息只有 qqbot 扩展收得到，DSH 插件收不到 —— 这是宿主分工，改不了。

所以「统一」不是把入口也搬进插件，而是：**扩展包只投递一次，插件内部分发**。

```
扩展包（投递）                        插件（实现）
─────────────────────────            ─────────────────────────────
inbound/router.mjs ─┐
hooks/*             ├→ emit(type, p) → 总线 → handler 们 → 写数据
botplay/*           ┘                        ├─ 消息存档
                                             ├─ 成员台账
                                             └─ （以后：情绪、关系、黑话…）
```

加能力 = 在 `lib/events/index.js` 加一行 `bus.on(...)`。**扩展包不用改。**

## 契约（`lib/events/bus.js` 的 `EVENT_TYPES`）

| 类型 | 必填 | 可选 |
|---|---|---|
| `message` | `groupId` `senderId` `text` `ts` | `senderName` `kind` `msgId` |
| `member_join` | `groupId` `userId` `ts` | `userName` |
| `member_leave` | `groupId` `userId` `ts` | — |
| `tick` | `ts` | `source` |

三条纪律：

1. **payload 必须过 schema**：不认识的事件类型、缺字段、id 里带 `../` 一律拒（fail-closed）
2. **handler 互不影响**：一个抛错只被收集，其它照跑；整体 `ok=false` 但不抛
3. **类型只增不改**：改字段名等于改契约，老投递方会静默失败

## 扩展包侧怎么接（一次改完，约 30 行）

新建 `{扩展包}/inbound/zzz-event-bridge.mjs`：

```js
/**
 * zzz-event-bridge — 把 QQ 事件投递给 dsh-bnnbot 的事件总线
 *
 * 规矩：这里只做「投递」，不写任何数据。
 * 插件没装/没启用时静默跳过（不能因为桥不在就让消息处理失败）。
 */
const SYMBOL = Symbol.for('bnnbot.events.v1');

function bridge() {
  try {
    const b = globalThis[SYMBOL];
    return b && typeof b.emit === 'function' ? b : null;
  } catch { return null; }
}

export default {
  name: 'zzz-event-bridge',
  // 只观察，不改消息；即使抛错也不能影响主流程
  async onMessage(ctx, msg) {
    const b = bridge();
    if (!b) return;
    try {
      await b.emit('message', {
        groupId: String(ctx.groupId ?? msg.group_id ?? ''),
        senderId: String(msg.sender?.user_id ?? ctx.senderId ?? ''),
        senderName: String(msg.sender?.card || msg.sender?.nickname || ''),
        text: String(msg.raw_message ?? msg.message ?? ''),
        ts: Number(msg.time ? msg.time * 1000 : Date.now()),
        kind: 'text',
        msgId: String(msg.message_id ?? ''),
      });
    } catch { /* 投递失败不影响消息处理 */ }
  },

  async onNotice(ctx, notice) {
    const b = bridge();
    if (!b) return;
    const t = String(notice?.notice_type || '');
    const type = t === 'group_increase' ? 'member_join' : t === 'group_decrease' ? 'member_leave' : '';
    if (!type) return;
    try {
      await b.emit(type, {
        groupId: String(notice.group_id ?? ctx.groupId ?? ''),
        userId: String(notice.user_id ?? ''),
        userName: String(notice.nickname || ''),
        ts: Date.now(),
      });
    } catch { /* 同上 */ }
  },
};
```

> 具体钩子签名（`onMessage` / `onNotice` 的入参形状）要按扩展包实际 API 核对 ——
> 这里给的是骨架，签名以 `{扩展包}/inbound/` 下现有文件为准。

## 插件侧怎么加一个消费者

1. 写 `lib/events/handlers/xxx.js`，导出一个工厂：`createXxxHandler(deps) → async (payload) => {}`
2. 在 `lib/events/index.js` 加一行 `offs.push(bus.on('message', createXxxHandler(deps)));`
3. 写测试：`test/unit/events.test.mjs` 里加用例（至少覆盖「正常写对」和「缺字段不写」）

**不要**在 handler 里做跨事件的重活（比如等 LLM）。总线是同步分发，慢 handler 会拖慢所有消费者。

## 当前接入的消费者

| 事件 | handler | 写到哪 |
|---|---|---|
| `message` | history | `content/history/group_<gid>/<日期>.jsonl` |
| `message` | members | `content/members/<gid>.json`（lastSeenAt / messageCount） |
| `member_join` | members | 同上（标记在群） |
| `member_leave` | members | 同上（标记已退） |

## 还没接（下一批）

- `message` → 情绪轴 drift / 关系分 scoreEvent（要移植旧参数）
- `message` → 黑话候选采集
- `tick` → 群史汇总 / 日记 / 生活流 / GC

## 怎么验证桥活着

```js
// 任意 node 上下文（同一进程）
globalThis[Symbol.for('bnnbot.events.v1')].types()   // → ['message','member_join','member_leave','tick']
globalThis[Symbol.for('bnnbot.events.v1')].stats()   // → {emitted, handled, failed, types}
```
```
