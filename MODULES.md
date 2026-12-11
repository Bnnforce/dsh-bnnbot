# 模块开发指南

> 主插件是**毛坯房**：只提供基础设施（数据层/账本/任务/事件/工具框架/管理桥）。
> 功能与玩法以**模块**形式扩展。本文教你写一个。

## 一、模块是什么

一个模块 = 一段可执行的注册代码，通过受限 ctx 往插件里注入能力：

| 能注册 | 接口 | 效果 |
|---|---|---|
| 数据类 | `ctx.kind({id,path,format,scope,writable})` | 自动进注册表 → 路径/自检/维护/面板内容页 |
| 工具 | `ctx.tool({name,read,make})` | 模型可调用 |
| 任务 | `ctx.task({id,everyMs,run})` | 进调度器 + 任务中心 |
| 事件 | `ctx.on('message',fn)` | 事件总线分发 |
| 能力 | `ctx.cap('x.y',fn)` | 扩展包通过 caps 调 |
| 资源 | `ctx.asset('a.png')` | 读模块内 assets/ |

**拿不到**：node:fs、process、网络、cordis 上下文。要写数据就声明 kind，要积分就调 `ctx.points`。

## 二、两种形态

### 单文件（推荐分发）
```
{工作区}/Bot/modules/my-feature.mjs
```
```js
export const meta = { id: 'my-feature', name: '我的功能', version: '1.0.0', apiVersion: 1 };

export default {
  id: 'my-feature',
  register(ctx) {
    ctx.tool({ name: 'read_hello', read: true, make: () => ctx.defineTool({
      name: 'read_hello',
      description: '打个招呼。只读。',
      parameters: {},
      output: { schema: { type: 'object', additionalProperties: false, properties: { text: { type: 'string' } } } },
      execute() { return { text: 'hello' }; },
      render(r) { return [{ type: 'text', text: r.text }]; },
    }) });
  },
};
```

### 目录（带资源/多文件）
```
{工作区}/Bot/modules/my-feature/
  module.prop     # id/name/version/apiVersion/author/description
  index.mjs       # export default { register }
  assets/         # 可选
  README.md       # 可选
```

## 三、加一个玩法模块（完整示例）

```js
export const meta = { id: 'play-guess', name: '猜数字', version: '1.0.0', apiVersion: 1 };

export default {
  id: 'play-guess',
  register(ctx) {
    // ① 数据：记录竞猜历史
    ctx.kind({ id: 'guessLog', path: 'content/guess', format: 'jsonl-per-group', scope: 'group', writable: 'system' });

    // ② 工具
    ctx.tool({
      name: 'play_guess', read: false,
      make: () => ctx.defineTool({
        name: 'play_guess',
        description: '猜一个 1-6 的数字，猜中 +3 分。',
        parameters: {
          user_id: { type: 'string', required: true },
          requested_by: { type: 'string', required: true },
          guess: { type: 'integer', required: true, minimum: 1, maximum: 6 },
        },
        output: { schema: { type: 'object', additionalProperties: false, properties: {
          ok: { type: 'boolean', required: true },
          answer: { type: 'integer' }, hit: { type: 'boolean' },
          points: { type: 'integer' }, balance: { type: 'integer' }, error: { type: 'string' },
        } } },
        async execute(args) {
          const uid = ctx.assertId(args.user_id, 'user_id');
          const by = ctx.assertId(args.requested_by, 'requested_by');
          // 权限：只能给自己玩
          const v = ctx.points.canPlaySelf(uid, by);
          if (!v.allowed) return { ok: false, error: ctx.policy.denyMessage(v) };
          const answer = ctx.rng.int(1, 6);
          const hit = Number(args.guess) === answer;
          const r = await ctx.points.fromPlay({ openid: uid, gameId: 'guess', name: args.name });
          return { ok: true, answer, hit, points: Number(r.delta) || 0, balance: Number(r.balance) || 0 };
        },
      }),
    });

    // ③ 能力：给扩展包命令调
    ctx.cap('play.guess', (payload) => ({ ok: true }));
  },
};
```

## 四、可用 API 速查

| 接口 | 说明 |
|---|---|
| `ctx.points.balance(openid)` | 查余额 |
| `ctx.points.pay/refund(openid, amount, reason)` | 扣/返分（原子） |
| `ctx.points.canPlaySelf(uid, by)` | 权限校验（只能给自己玩） |
| `ctx.points.fromPlay({openid, gameId})` | 记一次玩法 + 每日限额 |
| `ctx.games.*` | 骰子/猜拳/抽签原语 |
| `ctx.rng.int/pick/weighted` | 随机（可注入种子做测试） |
| `ctx.policy.denyMessage(v)` | 权限拒绝文案 |
| `ctx.assertId(v, field)` | id 校验 |
| `ctx.config` | 插件配置只读副本（含 ownerIds） |

## 五、安装与分发

### 本地开发
把文件放进 `{工作区}/Bot/modules/` → 打开 `config.modulesEnabled` → 面板「系统 › 模块」启用 → 重启。

### zip 分发
```bash
node scripts/pack-modules.mjs            # 打官方模块
node scripts/pack-modules.mjs --out dist # 指定输出
```
zip 结构 = 目录模块结构（module.prop + index.mjs + assets）。

安装：
- 面板「系统 › 模块 › 安装 zip…」
- 或 `bridge.modulesInstallZip(base64)`

**默认停用**——第三方模块必须手动启用。

## 六、安全模型（必读）

- JS 模块是**可执行代码**，无法沙箱
- 策略 = 手动放置 + 显式启用 + 单模块失败隔离
- 装 zip 时自动校验：路径穿越、文件数上限 200、单文件 4MB、总大小 10MB、module.prop、apiVersion、id 冲突
- 卸载进 `archive/modules-trash`，可恢复

## 七、守卫与验收

```bash
node scripts/check-features.mjs    # 模块声明 vs 实现
node test/run.mjs                  # 24 个用例
Bot/scripts/qqbot-preflight.mjs    # 全局门禁
```

模块加载失败只 warn，不影响主流程；但**新模块必须跑过 `verify-modules.mjs`**。

## 八、模块生命周期

```
apply() 启动
  ↓
modulesAutoInstall → 把 modules/official/* 铺到 {工作区}/Bot/modules/（已存在则跳过）
  ↓
scan       扫目录，读 module.prop / meta
  ↓
state      读 state/modules.json 判断启用
  ↓
load       启用且未加载 → 动态 import + 执行 register(ctx)
  ↓
注册       工具进 ctx.tools / 任务进 scheduler / 事件进 bus / 能力进 caps
  ↓
运行       未知工具 / 未知 kind 一律走主插件
```

**失败隔离**：单模块 register 抛错只 warn，不影响主流程其他模块。

## 九、调试模块

```bash
# 1. 扫到了吗
node -e "import('./lib/modules/scan.js').then(m => console.log(m.scanModules({ paths: { modulesRoot: '<工作区>/Bot/modules' } })))"

# 2. 启用状态
cat {工作区}/Bot/用户数据/state/modules.json

# 3. 加载日志（重启后在 DSH 日志里看）
# [bnnbot] INFO [模块] 已加载 play-dice v1.0.0
# [bnnbot] WARN [模块] 加载失败 xxx：原因
```

面板「扩展模块」页也能看：内置 / 官方 / 外部三组，带启用状态与扫描错误。

## 十、常见坑

| 现象 | 原因 | 修法 |
|---|---|---|
| 模块不加载 | config.modulesEnabled=false | 改为 true（默认就是 true） |
| 工具没出现 | 工具名与内置重名 | 换名；加载时会报「工具重名」 |
| kind 报未知 | 模块没声明就用了 | 先 ctx.kind({...}) |
| 改了代码没生效 | 模块已加载过（进程内缓存） | 重启 DSH |
| zip 装不上 | 缺 module.prop / apiVersion 不对 / id 冲突 | 看面板错误提示 |
| 卡片发不出 | 模块里用了 ctx.card() | 卡片只能走 botplay（命令上下文不发卡片） |

## 十一、官方模块剖析

6 个官方模块是最好的参考实现：

| 模块 | 看点 |
|---|---|
| play-checkin | 最小完整示例：结算 + 卡片 + 文本兜底 |
| play-fortune | 确定性随机（seed = 日期 + openid） |
| play-rps | 输入归一 + 判定 + 积分 |
| play-dice | 表达式解析 + 边界（最多 20 颗 / 1000 面） |
| play-lottery | 扣分与退款的原子性 |
| play-pairing | 加权随机 + 候选池 + 每日上限 |

```bash
ls modules/official/play-checkin/
# module.prop  index.mjs
cat modules/official/play-checkin/module.prop
```

## 十二、发布清单

- [ ] module.prop 有 id / name / version / apiVersion
- [ ] index.mjs 导出 register(ctx)
- [ ] 工具名不重名、只做自己那件事
- [ ] 失败路径给人话（不抛未捕获异常）
- [ ] node scripts/check-features.mjs 通过
- [ ] 打 zip：node scripts/pack-modules.mjs <id>
- [ ] zip 能在干净环境装上并启用
