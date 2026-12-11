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
