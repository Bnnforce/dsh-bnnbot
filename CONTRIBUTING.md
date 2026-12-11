# 新人开发指南

> 目标是：**克隆下来 10 分钟内能改代码，改完能自己验证，不会踩架构红线。**

## 一、准备（一次性）

```bash
git clone https://github.com/Bnnforce/dsh-bnnbot.git
cd dsh-bnnbot
node scripts/dev-setup.mjs        # 建开发副本并链接 DSH 内部依赖
cd ~/.dsh/repos-dev/dsh-bnnbot    # 之后都在这里改
node scripts/check.mjs            # 应该全绿
```

为什么不在仓库根跑：本仓库不打包 `@deepseek-ai/*`（DSH 提供），dev-setup 会软链。

## 二、项目地图

| 目录 | 职责 | 硬规则 |
|---|---|---|
| `lib/paths/` | 算路径 | **零 IO**，不 import `node:fs` |
| `lib/data/` | 注册表 + 读写 | **唯一写入口** `io/write.js` |
| `lib/domain/` | 业务算法 | 不碰文件、不依赖 tools |
| `lib/persona/` | 情绪/关系 | 纯净（零 IO） |
| `lib/play/` | 积分/玩法 | 不反向依赖 domain 之外 |
| `lib/tools/` | 工具适配 | 不直接读文件/io |
| `lib/tasks/` | 定时任务 | 状态落 `state/tasks.json` |
| `lib/events/` | 事件总线 | 新事件要加 schema |
| `lib/features/modules.js` | 模块清单 | 加功能先在这里声明 |
| `lib/admin/` | 管理桥 | 面板调用的能力 |

## 三、加一个工具（最常见）

以 `read_cat_fact` 为例：

1. **写工厂** `lib/tools/read-cat-fact.js`：
   ```js
   import { defineTool } from '@deepseek-ai/dsh-tools';
   export function makeReadCatFactTool(deps) {
     return defineTool({
       name: 'read_cat_fact',
       description: '读一条猫知识。只读。',
       parameters: {},
       output: { schema: { type: 'object', additionalProperties: false, properties: { fact: { type: 'string' } } } },
       execute() { return { fact: '猫一天睡 16 小时' }; },
       render(r) { return [{ type: 'text', text: r.fact }]; },
     });
   }
   ```
2. **注册名字**：`lib/tools/index.js` 的 `READ_TOOL_NAMES` 加 `'read_cat_fact'`
3. **注册工厂**：同文件 `TOOL_MAKERS` 加 `{ make: makeReadCatFactTool, write: false }`
4. **归属模块**：`lib/features/modules.js` 对应模块的 `tools` 数组加它
5. **跑检查**：
   ```bash
   node scripts/check.mjs          # 三者一致 + 命名前缀
   node scripts/check-features.mjs # 工具归属
   ```

> 少一步会被守卫抓：只加工厂不注册 → 三者一致失败；名字前缀错 → 前缀检查失败。

## 四、加一类数据

1. `_registry.json` 的 `kinds` 加条目（path/format/scope/writable）
2. `lib/data/kinds/<x>.js`：用 `kindPath` 取路径 + io 层读写
3. `lib/features/modules.js` 加模块声明（kind 字段指向它）
4. （可选）domain + 工具 + caps
5. **跑**：`node scripts/check.mjs` + `node scripts/check-features.mjs` + `Bot/scripts/check-paths.mjs`

## 五、加一个定时任务

1. `lib/tasks/defs.js` 加一条（id/label/everyMs/run）
2. 实现 `run(deps, ctx)`：只调 domain，不直接写盘
3. 模块声明里该模块 `tasks` 加 id
4. **跑**：`node scripts/check.mjs`（任务注册一致性）+ 面板任务中心能列出

## 六、加一个事件

1. `lib/events/bus.js` 的 `EVENT_TYPES` 加类型 + 字段 schema（fail-closed）
2. `lib/events/index.js` 加一行 `bus.on('你的类型', handler)`
3. 扩展包侧投递（`globalThis[Symbol.for('bnnbot.events.v1')].emit(type, payload)`）
4. **跑**：`node scripts/check.mjs`；`verify-all-features.mjs` 的事件段

## 七、改面板

面板在另一个仓库 `dsh-bnnbot-ui`：
- 端点：`lib/routes/<x>.js`（统一 `{ok, data}`）
- 页面：`client/settings.js`（单文件无构建，按区段加）
- 新端点要：`lib/index.js` 注册 + `verify-ui-routes.mjs` 断言 + FEATURES 文档

## 八、提交前检查清单

```bash
cd ~/.dsh/repos-dev/dsh-bnnbot
node scripts/check.mjs            # 24 个用例，含架构守卫
node scripts/check-features.mjs   # 模块声明一致
node scripts/regression.mjs       # 全量回归
```

全局门禁（改配置/数据时）：
```bash
cd Bot/scripts
node check-paths.mjs
node check-duplicates.mjs
node qqbot-preflight.mjs
```

## 九、版本与 CHANGELOG（容易漏）

```bash
node scripts/bump.mjs 0.38.0 "新增 read_cat_fact 工具"
```

它会改 `package.json` 并在 CHANGELOG 顶部插条目。
**改完记得同步到仓库**（发布仓库是独立 checkout）：
```bash
cp package.json CHANGELOG.md <仓库路径>/
```
否则 `check.mjs` 会报「CHANGELOG 里找不到当前版本」。

## 十、守卫会拦什么（新手最容易踩）

| 报错 | 原因 | 改法 |
|---|---|---|
| 工具名清单、工厂清单、实际注册三者一致 | 少注册一步 | 补齐名字/工厂 |
| 名字前缀不合规 | `read_x` 被标成 write | `write: true/false` 对齐名字 |
| 越层写盘 | 在 domain/tools 直接 `writeFileSync` | 走 `data/io/write.js` |
| kind 模块没走 registry | 自己拼路径 | 用 `kindPath` |
| paths 层有 IO | 在 paths 读文件 | 移到 data 层 |
| CHANGELOG 找不到当前版本 | 版本 bump 没写条目 | 跑 `bump.mjs` |

## 十一、问谁

- 架构问题：先看 `AGENTS.md`（AI 协作规范）与本文
- 门禁红了：按报错信息改，别绕过测试
- 不确定边界：优先「插件做实现、扩展包做适配、面板只调桥」


## 十二、写模块（推荐扩展方式）

功能优先做成模块，不改主插件核心。

完整指南见 [MODULES.md](MODULES.md)，最小步骤：

1. 写 `modules/official/<id>/module.prop + index.mjs`（或单文件 `<id>.mjs`）
2. `export default { register(ctx) { ctx.tool(...) } }`
3. 跑 `node scripts/check-features.mjs` + `node test/run.mjs`
4. `node scripts/pack-modules.mjs` 打 zip
5. 面板「系统 › 模块」启用（需 `config.modulesEnabled`）

**不要**为了加功能改 `lib/tools/index.js` 的清单——那会让模块化失效。
