# 架构说明

> 读这一页就能知道：数据怎么流、代码怎么分层、扩展怎么接。

## 一、整体位置

```
QQ ──► @zaofan/dsh-qqbot（收发消息、卡片、斜杠命令）
          │
          ├─► 扩展包 bnn-custom（命令 / 工具 / 卡片 / hooks）
          │       │  caps()  ──┐
          │       │  事件桥    │
          ▼       ▼            ▼
      ┌──────────────────────────────┐
      │  dsh-bnnbot（本仓库）          │
      │  数据层 / 账本 / 任务 / 事件    │
      │  工具 32 个 / 管理桥           │
      └──────────────────────────────┘
                    ▲
                    │ Symbol 桥
             dsh-bnnbot-ui（设置面板）
```

三个仓库的边界：

| 仓库 | 负责 | 不负责 |
|---|---|---|
| `dsh-bnnbot` | 数据、算法、账本、任务、工具 | 收发 QQ 消息 |
| `dsh-bnn-custom` | 命令、卡片、hooks、扩展工具 | 存数据 |
| `dsh-bnnbot-ui` | 设置页、数据浏览、模块管理 | 业务逻辑 |

## 二、五层（依赖只能向下）

```
tools/ events/ admin/          适配层：参数校验 + 调用
        ↓
domain/ play/ persona/        业务层：算法，不碰文件
        ↓
data/                         数据层：唯一读写入口
        ↓
paths/                        路径：零 IO，只算路径
```

### 硬规则

1. **写盘只允许 `lib/data/io/write.js`**
   架构测试会扫 `writeFileSync` 出现在别处就报错。
2. **读路径只从注册表取**（`kindPath`），不要 `readDir` 硬拼。
3. **工具名与语义一致**：`read_*` 只读、`write_*` 才写。
4. **新工具必须在 `lib/tools/index.js` 注册**并加测试。
5. **算法只有一份**：扩展包用 `caps` 调，不许复制。

## 三、数据流

### 读

```
工具 / 面板
   → admin/content.js 或 data/kinds/*.js
   → data/registry.js 查 kind 定义（path/format/scope/writable）
   → paths/resolve.js 算绝对路径
   → data/io/read.js 读文件
```

### 写

```
工具 / 面板
   → data/policy.js 判权限（owner / self / system）
   → data/io/write.js 原子写（临时文件 + rename）
   → data/io/lock.js 加锁（同一人并发写）
```

### 事件

```
扩展包：globalThis[Symbol.for("bnnbot.events.v1")].emit(type, payload)
   → events/bus.js 分发
   → 处理器（history / members / mood / relation）
   → 各自写自己的数据类
```

### 任务

```
tasks/scheduler.js
   → 读 state/tasks.json
   → setInterval 检查到期
   → tasks/defs.js 里的 run()
   → 结果写回 tasks.json（含 history）
```

## 四、注册表（单一真相源）

`{数据根}/_registry.json` 是**唯一**真相源：

```json
{
  "version": 1,
  "kinds":   { "memory": { "path": "content/memory", "format": "markdown", "scope": "group", "writable": "owner" } },
  "configs": { "persona": { "path": "config/persona" } },
  "states":  { "tasks": { "path": "state/tasks.json" } },
  "logs":    { "adminAudit": { "path": "logs/admin-audit.jsonl", "retentionDays": 30 } },
  "caches":  { }
}
```

当前：17 kinds / 8 configs / 14 states / 14 logs / 4 caches = **60 条**。

**所有路径都由它推导**，换机器只改这一处。

## 五、模块系统

主插件是毛坯房，玩法在模块里。

```
lib/modules/
  scan.js      扫 {工作区}/Bot/modules/（目录模块 + 单文件）
  state.js     启用状态（state/modules.json）
  loader.js    动态 import + 受限 ctx
  zip.js       打包/解压（含 zip-slip 防护）
  install.js   铺官方模块 / 装 zip / 卸载进归档
```

模块拿到的 ctx：

```js
ctx.kind({ id, path, format, scope })  // 声明数据类
ctx.tool({ name, read, make })         // 注册工具
ctx.task({ id, everyMs, run })         // 注册任务
ctx.on(type, fn)                       // 监听事件
ctx.cap(name, fn)                      // 注册能力
ctx.points.*  ctx.games.*  ctx.rng.*   // 基础设施
```

**拿不到**：`node:fs`、`process`、网络、cordis 上下文。

安全边界：手动放置 + 显式启用 + 单模块失败隔离（JS 无法沙箱，已写进安全文档）。

## 六、能力层（caps）

扩展包与面板通过管理桥调能力，避免算法第二份：

```js
const caps = globalThis[Symbol.for("bnnbot.admin.v1")].caps;

caps.points.read/balance/checkin/pay/refund/fortune/rps/play/pairing
caps.play.fortune/blind/judge/dice/lotteryPrize/pairingPick
caps.pairing.draw   caps.lottery.draw
caps.slang.*   caps.memoir.*   caps.people.*
```

结缘原语：`pairingPick.{weightOf,pickTarget,pickTier,scoreInTier,pickVerdict,pickCommonality}`。

## 七、任务与调度

5 个内置任务在 `tasks/defs.js`，可被 `scheduler.add()` 追加外部任务。

```js
// 调度器接口
scheduler.start() / stop() / list() / runNow(id) / configure(id, {enabled, everyMs}) / add(def)
```

状态落 `state/tasks.json`，每次执行记 `lastRunAt / lastResult / history`。

## 八、面板怎么连

不看 HTTP，看 Symbol 桥（同进程）：

```js
const admin = globalThis[Symbol.for("bnnbot.admin.v1")];
admin.tasks   admin.paths   admin.content   admin.logs   admin.test
admin.caps    admin.modules   admin.modulesAdmin   admin.audit
```

面板插件把桥包成 HTTP 端点（`/bnnbot/*`），前端只认 HTTP。

## 九、门禁

```bash
node scripts/check.mjs            # 24 文件 / 11 条架构守卫
node scripts/check-features.mjs   # 模块声明 vs 实现
node scripts/regression.mjs       # 单元 + 自检 + 真实数据冒烟
```

全局：`Bot/scripts/check-all.mjs`（双树 / 预检 / 重复 / 算法源 / 契约 / hook）。

## 十、改代码的顺序

1. 加数据类 → 改 `_registry.json` + `features/modules.js`
2. 加算法 → `domain/` 或 `play/`（纯函数，不碰文件）
3. 加工具 → `tools/` + 在 `tools/index.js` 注册 + 加测试
4. 加任务 → `tasks/defs.js`
5. 加玩法 → **做成模块**（`modules/official/`），不改核心
6. 要暴露给扩展包 → 加 `caps`

每步跑一次 `node scripts/check.mjs`。
