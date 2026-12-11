# CHANGELOG

## 0.38.2 — 2026-12-11

### 修：模块化引入的隐患（默认关 → 玩法工具消失）

`config.modulesEnabled` 原本默认 `false`。玩法拆成官方模块后这意味着：
主插件不注册 `play_*`、模块也不加载 ⇒ **6 个玩法工具直接消失**。
只要配置重置/换机/重装，玩法就会「飞升」。

**改法**：

- `modulesEnabled` 默认 **true** —— 官方模块随包发布、可信，开箱即用
- `modulesDefaultEnabled` 仍为 **false** —— 第三方模块必须面板手动启用
- `modulesAutoInstall` 默认 true —— 启动时把 `modules/official/*` 铺到 `{工作区}/Bot/modules/`

安全边界不靠这个开关，靠「官方模块默认启用 + 第三方默认停用」。

验证：默认配置下工具数 26 → **32**（26 主插件 + 6 模块）。

## 0.38.0 — 2026-12-11

### 模块化：玩法拆分 + zip 分发

**玩法已拆为官方模块**（抽签/猜拳/骰子/抽奖/结缘/签到），主插件工具 33 → 26。

- `modules/official/*` 6 个官方模块，随包发布，首次安装默认启用
- `lib/modules/`：scan / state / loader / zip / install
- 受限 ctx：kind/tool/task/cap/on/points/games/rng/policy/assertId/config
- 模块任务注册（scheduler.add）、事件注册、能力注册（caps 原型链叠加）
- zip 安全解压：zip-slip / 文件数 / 单文件 / 总大小 / apiVersion / id 冲突
- `scripts/pack-modules.mjs` 打包 + index.json
- 配置：modulesEnabled / modulesDefaultEnabled / modulesAutoInstall

验收：verify-modules 20 项、verify-modules-zip 20 项、play 17/17、全功能 52 项。

## 0.37.1 — 2026-12-11

### 文档：新人开发指南

- 新增 `CONTRIBUTING.md`：环境准备、项目地图、加工具/数据/任务/事件的步骤、提交前检查、守卫会拦什么
- 新增 `scripts/bump.mjs`：改版本 + 写 CHANGELOG（避免手工漏条目）
- 修复：仓库 CHANGELOG 缺 0.37.0 条目（check 报「找不到当前版本」）

## 0.37.0 — 2026-12-11

### 新增：能力模块清单（生态式扩展地基）

`lib/features/modules.js`：25 个模块的**单一声明** ——
- 每个模块声明：分类、数据 kind、工具、任务、给扩展包的 caps、面板显示
- 5 个一级分类（记忆/群史/人物/积分与玩法/系统），17 个 kind 全覆盖

配套：
- `bridge.modules()`：返回分类+模块+统计（面板动态渲染）
- `scripts/check-features.mjs`：校验声明 vs 实现（kind/工具/任务/分类），反向查漏声明

加功能从「改 4 处」变成「加一条声明 + 补实现，跑一次 check」。

## 0.36.1 — 2026-12-11

### 修：离线自检漏项

自检的 `skipIf` 只在跳过时记项，`offline` 且无需跳过时会漏掉该条 → 临时环境只显示 10 项（应为 12）。
改为 `addOrSkip`：跳过记 skipped，否则正常记。

## 0.36.0 — 2026-12-11

### 修：上下文注入抑制丢失

QQ 会话里又出现 `runtime-context` / `time-context` / `skill-catalog` 注入。
根因：抑制代码原本在 bnnbotbox 里，它停用后没人再调 `systemPrompt.suppressRuntimeContext()`。

- 归位到本插件：apply 时调 `suppressRuntimeContext()`，关闭本作用域所有运行时上下文注入
- 新增 `config.suppressContext`（默认 true，可关）
- 前提仍需内核补丁 `Bot/维护/05-工具/patch-suppress-context.mjs`（三处 required:false，已验证生效）

注意：只影响**新消息**；旧会话历史里的注入记录不会消失。

## 0.35.0 — 2026-12-11

### 黑话写能力补齐（确认/删除/候选）

之前扩展包的「确认/删除黑话」写的是旧目录 `Bot/人格/黑话本`，插件读的是 `Bot/用户数据/content/slang`，
导致**确认了但不生效**。现在：

- `caps.slang` 新增 approve / remove / writeCandidates / dropCandidate（全部写插件数据目录）
- 新确认的词**插到列表最前**，注入文本（有长度上限）优先包含它
- 扩展包 `approve.mjs` / `store.writeCandidates` 改为优先走 caps，本地实现仅作回落

## 0.34.0 — 2026-12-11

### 新增：运行期全量回归

管理桥 `test.regression()`：三段共 22 项 ——
- 运行期自检 12 项（复用 selftest）
- 真实数据冒烟 7 项（注册表落盘、类别数、抽样读每类、扩展包任务、日志、审计）
- 内容读写闭环 3 项（写/读/清理，cache 临时目录）

单元测试（test/unit）仍需在仓库跑：生产安装不带测试目录，且插件内不能 spawn node。

## 0.33.0 — 2026-12-11

### 新增：扩展包任务可启停

`tasks.externalToggle(id, enabled)`：写 `Bot/任务中心/tasks.json`（写前备份到 archive/bak/tasks），记审计。
面板任务中心里扩展包任务的「启用/停用」按钮走它。

## 0.32.0 — 2026-12-11

### 新增：扩展包任务（只读）

管理桥 `tasks.external()`：读 `Bot/任务中心/tasks.json`，把扩展包的 15 个任务（生日祝福/群史/日记/生活流/工具剪枝…）暴露给面板，只读（由 qqbot 任务中心调度）。

## 0.31.0 — 2026-12-11

### 回归体系精简 + 接入面板

- 新增 `scripts/regression.mjs`：一条命令跑「24 个单测 + 12 项运行期自检 + 真实数据只读冒烟」
- 运行期自检从 6 项扩到 **12 项**（+路径一致/读写闭环/调度器/事件桥/日志/管理桥能力）
- 自检支持 `offline`：临时环境自动跳过依赖数据的 3 项，不计失败
- 管理桥 `test.run(opts)` 支持参数
- 旧扩展包的 116 个 mock 测试已归档（不再维护）

## 0.30.0 — 2026-12-11

### 新增：面板三级页的内容管理能力

管理桥新增 `content` / `logs` / `test`：

| 能力 | 方法 | 说明 |
|---|---|---|
| content | list / read / write / remove / restore | 记忆数据的增删改查；写前备份到 archive/bak，删进 archive/trash |
| logs | list / read | 日志列表与尾部读取（≤500 行，只允许 logs 目录内） |
| test | run | 运行期自测（真读一条、写探测、写审计、解析任务状态、查扩展包） |

权限：只有注册表 `writable=owner / owner_or_self` 的数据集可写；
system 生成的（消息存档/群史/关系分/成员/生活流）只读。
JSON 按**文件后缀**校验，坏 JSON 不落盘。

`data/io/write` 补 `movePath` / `removePath`（跨设备安全，唯一移动入口）。

### 测试

`verify-content-api.mjs` 24 项断言全通过。

## 0.29.2 — 2026-12-11

### 修：面板路径来源改为管理桥

`bridge.paths.info()` 补全 `paths` 字段（content/config/state/logs/cache/archive/dataRoot/extData/qqbotData…），
新增 `bridge.paths.registry()` 返回内存注册表。

面板的 `currentPaths()` / `currentRegistry()` 改为**优先走管理桥**，
不再自己推导工作区（曾在 tmp 工具沙箱里推出错误路径，导致「一致性检查/维护」读错注册表）。

配合 UI 0.5.1。

## 0.29.1 — 2026-12-11

### 修：面板体检「数据根可写」误报失败

`lib/data/io/write.js` 的 `probeWritable()` 用了 `writeFileSync` 但顶部没 import，
函数被 try/catch 包着 → 抛 ReferenceError 被吞 → 永远返回 false。
面板概览「体检」因此显示「数据根可写 ✗ 写入失败」，实际目录可写。

已补 import。`probeWritable` 实测返回 true。

## 0.29.0 — 2026-12-10

### 新增：管理桥（面板可管）

`globalThis[Symbol.for('bnnbot.admin.v1')]` 扩展：

| 能力 | 方法 |
|---|---|
| 任务 | list / run / configure / **start / stop / isStarted / history** |
| 路径 | info / **list / set / check / validate**（改注册表，立即生效，写前备份） |
| 状态 | **overview / diagnose** |
| 审计 | **read / write**（logs/admin-audit.jsonl） |

### 新增：数据层能力

- `data/io/write.js#probeWritable`：目录可写探测（唯一写入口，架构守卫认可）
- `data/kinds/taste.js`：人生清单解析与读取
- 新工具：`read_members`（群成员台账）、`read_taste`（人生清单）
- 任务状态新增 `history`（最近 20 条运行记录）

### 测试

用例 24 文件全通过；`verify-admin-api.mjs` 33 项断言全通过。

## 0.28.0 — 2026-12-10

### caps 补猜拳/骰子纯算法（供扩展包委派）

- `caps.play.blind(rng)` / `caps.play.judge(mine, theirs)` / `caps.play.dice(expr, rng, cfg)`
- 扩展包 `lib/pure/game-core.mjs` 已改为调用这些（不在时回落本地）

### 顺带修

- 扩展包委派代码里把参数名写成 `expr`（实际是 `raw`），会 TDZ 报错 —— 已修
- 重复实现检查器改成按大括号配对提取函数体、用完整 body 当键 —— 原来截断前缀会误报

## 0.27.0 — 2026-12-10

### caps 补纯算法入口

- `caps.play.lotteryPrize(rng)`：抽奖奖项选择（扩展包只取奖项，扣分仍由它 payThenRun）

### 配套

扩展包 2.45.0 把抽奖奖项 / 回忆录生成 / 黑话读取与挖掘改为调用本插件。

## 0.26.0 — 2026-12-10

### 新增：管理桥能力层（供扩展包命令做薄适配）

`globalThis[Symbol.for('bnnbot.admin.v1')].caps`：
`points`（read/store）、`status`、`selfCheck`、`onThisDay`、
`pairing.draw`、`lottery.draw`、`slang.read/mine`、`memoir.build`、`people.summarize`。

扩展包命令/卡片以后调这里，拿不到再回落旧逻辑 —— 目标是算法只有一份。

### 修：listKnownGroups 静默返回空

`data/kinds/members.js` 用了 `readDir` 但没 import，被 `try/catch` 吞掉 ⇒
**已知群永远是 0**，群史/日记/生活流三个任务实际什么都不做（而且不报错）。

已补 import，并把 catch 改成「有 logger 就 warn」，不再静默。

### 测试

既有 24 文件全通过；真实工作区实测 `listKnownGroups` 从 0 → 2。

## 0.25.0 — 2026-12-10

### 新增：抽奖（domain/lottery）

- 权重表与旧实现一致（谢谢参与 40% / 一张图 30% / 返 5 分 20% / 返 25 分 8% / 大奖 80 分 2%，期望 4.6 分）
- 每次 30 分；返分走 `spend.refund`（记 refund，不污染「赚了多少」）
- 中图从 `Bot/美图库` 随机挑，图库空降级「谢谢参与」
- 新工具 `play_lottery`（返回奖项与图片路径，发图由 QQ 侧做）

### 新增：小能力（domain/misc）

- `read_on_this_day`：去年今天（只取跨年同月同日；只给内容与昵称）
- `read_status`：状态总览（群数/账户/小传/生日/情绪样本/数据根）
- `read_self_check`：注册表 vs 磁盘自检（仅主人）

### 修：refund 参数名

`spend.refund` 的参数叫 `amount` 不是 `points`，用错会**静默返 0**（实测把「返 5 分」变成不返）。已修 + 用例守住余额。

### 测试

新增 `lottery.test.mjs`（8 条）、`misc.test.mjs`（5 条）。用例 23 → 24 文件；工具 26 → 30。

## 0.24.0 — 2026-12-10

### 新增：管理桥（面板用）

`globalThis[Symbol.for('bnnbot.admin.v1')]`：
- `tasks.list() / tasks.run(id) / tasks.configure(id, patch)`
- `paths.info()`：数据根、工作区、注册表、快照、当前 readPrefer

面板插件同进程读取，不需要开端口或跨包 import。

## 0.23.0 — 2026-12-10

### 新增：生活流（domain/life）+ 每小时任务

- 活动类型本地挑选（`rest` / `check_time` / `recall` / `organize` / `idle_think`）—— **不调 LLM**，文案来自本地池子
- 深夜（0-5 点）偏向 `rest`；最近 3 小时重复 ≥2 次自动降级 `idle_think`
- 心情取自当前情感轴（`readMoodAxes`），没有就用中性
- 数据层 `appendLifeRow`：追加 `today.jsonl`，**跨天自动归档**到 `archive/<昨天>.jsonl`
- 任务 `life`（默认 1 小时，下限 10 分钟）：给已知群各记一条

### 测试

`life.test.mjs`（6 条）：深夜偏好、权重合法性、重复降级、文案非空、落盘与 mood、跨天归档。
用例 21 → 22 文件；任务中心 5 个任务。

## 0.22.0 — 2026-12-10

### 新增：群史（domain/chronicle）+ 生成任务

- `buildSessions`：按「间隔 >30 分钟」切场次（纯函数），产出事件账本
  `{id,date,startAt,endAt,participants,msgCount,score,qualified}`
- `refreshGroup`：补事件（按 id 去重）→ 有新事件才重写叙述；**LLM 失败绝不覆盖旧叙述**
- 数据层补 `appendEvents` / `writeChronicle` / `readEvents`（写路径恒为新路径）

### 新增：日记（domain/diary）

- `generateDiary`：读前一天存档 → 清洗 → 统计 → LLM → `content/diary/<角色>/<gid8>/<date>.md`
- 素材少于 3 条不硬写；LLM 失败不写占位
- 数据层补 `writeDiary` / `personaDirOf`（人格名取配置，其次已有目录）

### 新增任务

- `chronicle`（默认 6 小时）：给每个已知群补昨天+今天的场次并重写叙述
- `diary`（默认 24 小时）：给每个已知群补写前一天日记
- `listKnownGroups`（数据层）：成员台账 ∪ 存档目录

### 测试

新增 `generation.test.mjs`（8 条）：切场、阈值、提示词约束、去重、**失败不覆盖**、日记写回、素材太少、任务清单。
用例 20 → 21 文件。

## 0.21.0 — 2026-12-10

### 新增：群友小传（domain/people）

- `data/kinds/people.js` 补写接口 `writePeople`（写路径恒为新路径）
- 兼容旧格式：带日期条目 `- 2026-12-01：…` 读时剥成纯文本，不把日期当特征
- `appendProfile`：追加观察（去重 + 1200 字上限）
- `recentMessagesOf`：按人取最近发言（过滤卡片/系统注入）
- `summarizeFromHistory`：LLM 归纳（发言少于 3 条不归纳；只返回不写盘）
- 新工具 `write_people_memo`（append / summarize / replace，权限按注册表 `writable: owner` 判定）

### 顺带统一：存档读取分两层

`readHistory`（展示用：name/text）与 `readHistoryRows`（原始行：含发送者 id）分开，
小传/黑话挖掘用原始行，避免各自解析 jsonl。`readHistory` 内部改用 `readHistoryRows`。

### 测试

新增 `people.test.mjs`（7 条）：日期条目兼容、追加去重、按人取言、归纳门槛、LLM 归纳、权限、fail-closed。
用例 19 → 20 文件；实时验证 26 工具。

## 0.20.0 — 2026-12-10

### 新增：统一 LLM 调用层（lib/llm）

- `llmOf`：从注入的 `llm` 服务取实例（没注入返回 null）
- `resolveRoute`：先问服务 `listProviders/listModels`，失败回落 `state/model-default.json`
- `collectText` / `collectTextWithTimeout`：**排除 reasoning / tool-call delta**，只拼正文；超时返回 null
- `callText`：失败一律返回 `{ok:false,error}`，不抛
- 插件 `inject` 加 `llm`，`deps.ctx` 传入

所有生成类（群史/日记/生活流/小传/回忆录）必须走这一层，不许各写一份。

### 新增：回忆录（domain/memoir）

- `cleanRow` 过滤卡片/系统文本、截断长文；`computeStats` 统计天数/消息数/参与人数/发言榜
- `buildPrompt` 纯函数（system 要求「只写材料里出现的事，不编造」）
- `buildMemoir`：读**我们的存档** → 清洗 → 统计 → 调 LLM → 返回正文（不写盘）
- 新工具 `read_memoir`（天数默认 7、上限 60）

### 测试

`llm-memoir.test.mjs`（10 条）：思考块过滤、超时、无服务、路由回落、清洗、统计、提示词、生成、无存档。
用例 18 → 19 文件；实时验证 25 工具。

## 0.19.0 — 2026-12-10

### 新增：黑话本（domain/slang）

- `domain/slang/parse.js`：md 解析/渲染（`## 词` + 释义/出处/用法）、单行常驻注入（≤60 字）
- `domain/slang/extract.js`：三道过滤（自己/系统注入/格式）后统计候选，只产候选不自动确认
- `domain/slang/index.js`：`readSlang` / `readCandidates` / `mineCandidates`（从**我们的存档**挖，不再是旧 `msg-history`）
- `data/kinds/slang.js`：`content/slang/<gid前8位>/{黑话.md,候选.md}` 的路径与读写
- 新工具 `read_slang`（读确认态 + 候选数）

数据契约修正：注册表里 slang 的 format 由 `json-per-group` 改为 `md-per-group`（实际是 markdown）。

### 测试

新增 `slang.test.mjs`（7 条）：格式解析、注入过滤、候选阈值、真实目录读、挖候选落盘且不碰确认态。
用例 17 → 18 文件；实时验证 24 工具。

## 0.18.0 — 2026-12-10

### 新增：任务中心（插件内自驱动，不依赖 qqbot）

`lib/tasks/`：
- `defs.js` 任务清单（唯一注册处）：`memory_gc`（清理过期日志/缓存，仅主人）、`storage_scan`（占用巡检）
- `scheduler.js` 调度器：状态落盘 `state/tasks.json`（lastRunAt/结果/周期/开关）、启动按上次时间算下次（不抢跑）、失败隔离、`runNow`/`configure`/`start`/`stop`、周期下限保护
- 新工具 `data_tasks`（list/run/configure；run/configure 仅主人）
- 注册表新增 `states.tasksState`

### 新增：结缘（domain 层首个完整迁移）

`lib/domain/pairing/`：`pick.js`（加权抽人，零 IO）、`verdicts.js`（5 档 150 句判词）、`index.js`（编排）。

- 新工具 `play_pairing`
- 候选池来自**成员台账**（`content/members`），不再是旧包那套 `表情包/group-members.jsonl`
- 积分复用 `play/points/index.js#createStore` + `earn#fromPairing`（每天前 3 次发分）
- 一天可反复抽，记录覆盖当天最后一条；7 天自动过期；被抽中历史用于降权

### 架构统一：成员台账下沉到数据层

`readMembers/updateMembers/listMemberCandidates` 从 `events/handlers/members.js` 移到
`data/kinds/members.js`（事件回调、结缘、面板都用同一份实现）。

### 测试

新增 `pairing.test.mjs`（6 条）、`tasks.test.mjs`（8 条）。用例 15 → 17 文件。
`verify-plugin-live.mjs`：23 个工具、44 项断言全通过。

### 文档

`02-版本方案/统一架构-迁移映射-20261210.md`：五层架构、边界铁律、旧包→新位置的完整映射表、迁移规则。

## 0.17.1 — 2026-12-10

### 上架元数据

补 `repository` / `homepage` / `bugs`（原缺，npm 与 GitHub 上架需要）。

## 0.17.0 — 2026-12-10

### 新增：人格写入接事件总线（补上最后一块写入链路）

消息事件 → 情绪轴 / 关系分，算法留在本插件，事件由扩展包投递：

| handler | 做什么 | 纪律 |
|---|---|---|
| `createMoodHandler` | `extractSignals` → 时间回归 → `drift`(ALPHA) → `refreshDerived` → 写 `state/mood-axes.json` | 15 秒节流，避免每条消息一次写盘 |
| `createRelationHandler` | `applyDecay` + `lazyExpireAttitude` + messageCount/firstMetAt → 写 `content/relations/scores/<gid>.json` | **不猜分**：reply/mention/bot 需要「有没有回复/@」，事件里只有文本 |

新增写接口：
- `kinds/mood.js`：`writeMoodAxes` / `writeMoodDay`
- `kinds/relations.js`：`readScoreEntry` / `writeScoreEntry` / `touchRelation` / `emptyScoreEntry`

环境缺数据项（注册表没登记）时 handler 静默跳过，不计失败、不影响其它 handler。

### 测试

新增 `persona-events.test.mjs`（4 条）：落盘形状、15 秒节流、计数累加与不猜分、总线命中。
插件用例 15 文件 / 218 断言。

### 文档

`REVIEW.md`：交付前审查清单（逐条附证据）。
`PRIVACY.md`：补情绪轴与关系分的写入位置、节流与「不猜分」说明。

## 0.16.0 — 2026-12-10

### cutover：读默认改为新路径（与扩展包写入对齐）

扩展包已切到注册表写入（默认 `BNN_DATA_FROM_REGISTRY=1`），旧位置自迁移后无写入。
插件侧 `readPrefer` 默认从 `legacy` 改为 `new`，两端对齐 —— 不再一边写新、一边读旧快照。

- `lib/config.js`：`readPrefer` 默认 `new`
- `lib/data/registry.js`：`DEFAULT_READ_PREFER` = `new`
- 回滚：`readPrefer: 'legacy'`（保留完整能力，有测试）

验收依据：日志与数据实测旧位置最新 mtime 12-10 09:55，迁移快照时间 12:58，
迁移后旧位置无写入。


## 0.15.1 — 2026-12-10

### 开源合规：测试里的真实 openid 全部换掉

测试夹具原先直接用生产数据里的真实 openid / 群号（22 处）。已替换为假值
（`AAAA…` / `2222…` 这种单字符重复），并修掉因此暴露的排序断言
（原来写死 `['甲','乙','丙']`，现在按「余额降序 + openid 升序」现算）。

同时把 `paths.test.mjs` 里写死的 `/storage/emulated/0/DSH` 换成中性 `/opt/work`。


## 0.15.0 — 2026-12-10

### 统一：把插件内的重复实现全部消灭

主人定调：「别的实现有类似问题就直接做统一，把旧方案摒弃掉」。

| 职责 | 前 | 后 |
|---|---|---|
| 日期键 | 3 套 | 1 套（`persona/time.mjs`，其余 re-export） |
| 原子写 / 读 JSON | 2 套 | 1 套（`data/io/`） |
| 进程内锁 | 2 套 | 1 套（`data/io/lock.js`，删 `play/pure/lock.mjs`） |

部署层 `Bot/scripts/lib/paths-table.mjs` 改为**优先用插件的 `resolvePaths`**，
插件不在才用本地推导（门禁必须能在没装插件时跑）。实测来源标注 `plugin` / `local`。

### 修掉一个真 bug：`personaData` 路径缺失

插件路径表没有 `personaData` key，而注册表 legacy 里有 `personaData:state/relationships`
这类前缀 ⇒ `resolveLegacy` 返回 `null` ⇒ **「旧路径优先」对这几个 kind 静默失效**，
一直读的是新路径。

已补 key（`BNN_PERSONA_DATA` 可覆盖）+ 路径表条目 + 两条回归用例。

### 新增架构守卫

- 「日期键只允许一套实现」
- 「写入/加锁只允许 data/io 与 paths/snapshot」（只禁 `writeFileSync` 与本地原子写，
  允许 `renameSync` —— 那是归档/移动的合法动作）

### 文档

`02-版本方案/重复实现审计与退役清单-20261210.md`：
已统一的 4 项、仍重复的 6 项（跨层）、每项的退役条件与顺序、以后加能力怎么自检。

### 测试

`registry` +1、`paths` +1、`architecture` +2。用例 14 文件，断言 208 → 212。


## 0.14.0 — 2026-12-10

### 新增：统一事件总线（A' 方案）

以前每个能力各接一次桥（15 个 inbound 各写一份路径和并发处理）—— 那不叫统一。
现在：**扩展包只投递一次，插件内部分发**。

```
lib/events/bus.js       契约表 + 校验 + 分发（handler 互不影响）
lib/events/index.js     唯一注册点（加能力 = 加一行）
lib/events/handlers/    history（消息存档）/ members（成员台账）
```

桥：`globalThis[Symbol.for('bnnbot.events.v1')] = { version, emit, types, stats }`
（同进程传对象，之前 bnnbotbox 的 llm 桥已实测可行）

### 事件契约（三条纪律）

| 纪律 | 实现 |
|---|---|
| payload 必须过 schema | `EVENT_TYPES` 逐字段校验，未知类型/缺字段/非法 id 一律拒 |
| handler 互不影响 | 一个抛错只进 `errors`，其它照跑；整体返回 `ok:false` 不抛 |
| 类型只增不改 | 类型清单 = 声明表（有测试守着） |

当前类型：`message` / `member_join` / `member_leave` / `tick`。

### 当前接入的消费者（2 个事件 → 2 个写入口）

| 事件 | 写到 |
|---|---|
| `message` | `content/history/group_<gid>/<日期>.jsonl`（形状与旧 msg-archive 一致） |
| `message` | `content/members/<gid>.json`（lastSeenAt / messageCount） |
| `member_join` / `member_leave` | 同上（在群 / 已退） |

台账用「持锁读-改-写」，消息存档用纯追加 —— 两者并发模型不同，分开处理。

### 测试

新增 `events.test.mjs`（13 条）：类型清单、缺字段、非法 id 穿越、handler 隔离、
取消注册、计数器、存档形状与追加、台账累加、进退群标记、桥端到端、坏 payload 不落盘。

用例 13 → 14 文件，断言 195 → 208。

### 文档

`docs/EVENT-BUS.md` —— 契约表、扩展包侧接入代码（约 30 行）、怎么加消费者、怎么验证桥活着。
片段草稿：`bot开发/维护/02-版本方案/扩展包事件投递片段-20261210.mjs`（核对签名后再放进扩展包）。


## 0.13.0 — 2026-12-10

### 新增：可切换的读偏好（cutover 开关）

配置新增 `readPrefer: 'legacy' | 'new'`（默认 `legacy`）。

- 所有读路径统一走 `registry.readDir(deps, kindId)`，按 `deps.config.readPrefer` 决定读旧还是读新
- 写仍然只写新路径（`kindPath`）
- 10 个 kind 模块全部改为用 `readDir`，不再各自传 paths

**这是 cutover 的执行开关**：切之前 `legacy`，切之后改 `new`，随时可回滚。

### 新增：切换演练脚本（部署层）

`Bot/scripts/cutover-rehearsal.mjs` —— 在**临时副本**上跑完整四步，不碰真实数据：

```
① 前置：54 个带 legacy 的条目逐个比 mtime，新树落后就判失败（=旧写者没停）
② 再迁移：旧路径 → 副本，期望 0 新增 / 0 冲突
③ 校验：逐文件 sha256
④ 切读 + 回滚：prefer=new 指向用户数据、prefer=legacy 切回旧位置
```

**实测结果：299 文件复制 / 0 冲突 / 186 文件 sha256 全一致 / 15 个 kind 切换正常 / 11 个可回滚 / 演练通过。**


## 0.12.0 — 2026-12-10

### 新增：数据维护（保留期清理）

注册表条目新增 `retentionDays`（日志 30 / 缓存 7 / 消息存档 365，其它 `null` = 永不自动清理）。
**年限写在数据里，改年限不用改代码。**

- `lib/data/maintenance.js`：`retentionTargets / scan / cleanup`
- 工具 `data_maintenance`（21 个工具）：默认 dry-run；`apply=true` 才动手
- **删不是真删**：移到 `archive/trash/<时间戳>/...`，保持原相对结构，可恢复
- 只碰标了 `retentionDays` 的条目；`null` 的一律不动
- 仅主人可用（`ownerIds` 判定，不走 registry writable）

真实数据 dry-run：扫描 33 个文件 864K，过期 0 个。

### 测试

新增 `maintenance.test.mjs`（10 条）：目标筛选、过期统计、dry-run 不动、
apply 移动且可恢复、不碰未标保留期的数据、工具层主人权限。


## 0.11.0 — 2026-12-10

### 新增：关系分（第 17 类内容数据）

`content/relations/scores/<gid>.json` ← 迁移自 `personaData:state/relationships`（8 个群，29 文件）。

每人一条：`{level, score, lastDecayAt, scoreCooldowns, temporaryAttitude, messageCount}`。

**等级不信档案里存的 level，按当前 score 重算**（衰减后档案里的 level 会过期）——
这正是搬进来的 `persona/relationship.mjs:levelForScore` 的第一个真实用途。

### 算法层接上了两个消费者

| 工具 | 用到的算法 | 新增输出 |
|---|---|---|
| `read_relation` | `levelForScore / relationshipTag` | `score` / `level` / `tag` / `tempAttitude` / `messageCount` |
| `read_mood` | `refreshDerived / detectState / buildText` | `state` / `stateLabel` / `hint` / `text` |

`read_mood` 现在会直接告诉你「她现在处于低落/累/紧绷…，该用什么语气」，
样本不足（<3）时字段留空——这是算法本来的设计，不硬编。

### 实测（真实数据）

```
read_relation 8648A8EF → 分 -18 级 L3 消息 1484
read_relation 02B33949 → 分 0 级 L2 消息 56
read_mood     → 六轴 valence 0.53 / arousal 0.755，状态：无匹配（她是中高能状态）
```

### 测试

`persona.test.mjs` 13 → 18 条（关系分读取、等级重算、临时态度、状态推断与恢复）。
用例 12 文件，断言 179 → 184。


## 0.10.0 — 2026-12-10

### 新增：人格算法层（纯计算，1262 行）

从 `dsh-bnnbotbox/lib/persona/r4/` 原样搬来三个**零依赖纯模块**（算法未改）：

| 模块 | 行数 | 内容 |
|---|---|---|
| `lib/persona/time.mjs` | 315 | 时区/日期键/时间段/睡眠窗 |
| `lib/persona/mood-state.mjs` | 609 | 六轴归一化、信号漂移、时间回正、日恢复、状态检测、提示词生成 |
| `lib/persona/relationship.mjs` | 338 | 亲密度等级、按天衰减、计分与冷却、临时态度 |

这三个文件在原包里本来就**没有任何 import**（连 node:fs 都没有），所以是整段复制 + 改一处
`from './time.js'` → `'./time.mjs'`，没有改写逻辑。

### 新增架构守卫

`architecture.test.mjs` 增加一条：`lib/persona/` **必须纯净** ——
不许 `node:fs`、不许引用卡片渲染、不许依赖玩法层。搬进来的只有算法，存储和渲染都在别的层。

### 测试

新增 `persona-math.test.mjs`（16 条）：时区与日期键、等级边界（-100/-5/10/25/100）、
跨天衰减与不改入参、冷却窗口、分数钳制、normalizeAxes 钳制与补默认、
drift 收敛方向、时间回正（无 updatedAt 时不动）、日恢复（隔天才生效）、detectState/buildText。

用例 11 → 12 文件，断言 163 → 179。

### 说明：这一层目前没有调用方

人格算法要「有事发生」才有输入，而事件来自 QQ 消息流 —— 那在扩展包里。
下一步是把这层通过服务暴露给扩展包调用（同一进程，已验证可行），
或等 qqbot 侧改造后由扩展包薄适配。**先把纯算法落地并锁死行为**，接口后面接。


## 0.9.0 — 2026-12-10

### 新增：人格能力第一批（读情感 / 关系 / 结缘）

新增两个 kind 模块 + 三个只读工具：

| 工具 | 数据源 | 说明 |
|---|---|---|
| `read_mood` | `state/mood-axes.json` + `content/mood/<日期>.json` | 当前六轴（valence/arousal/calm/expressiveness/playfulness/rapport）+ 最近一天八维快照 |
| `read_relation` | `content/relations/interactions/<gid>.json` | 某群友的互动关系（亲密度/次数/是否亲近/同步/张力），按亲密度降序 |
| `read_pairing` | `content/relations/pairing/group_<gid>.json` | 某天结缘结果（缘分分/档位/判词） |

registry 新增 `fileEntryOf()`：任意文件型段（states/configs/logs/caches）取读写路径（读旧优先、写新路径）。

### 实测（真实数据）

```
read_mood     六轴 valence 0.53 / arousal 0.755 / rapport 1，最近快照 2026-12-10
read_relation 群表 10 条，最亲密 0.238 / 2 次
read_pairing  2026-12-08 · 1 对 · 「f牢师」40 分 无缘
```

### 判断：积分消费不搬

查了全仓：`points.pay()` / `payThenRun()` / `refund()` **没有任何调用方**，
`lib/points/outlets/` 只剩契约文档与抽奖出口（抽奖已按主人要求砍掉）。
所以 `spend.mjs` 保留但**不加工具** —— 没有出口的积分消费等于给自己造一个空功能。

### 测试

新增 `persona.test.mjs`（13 条），用例 10 → 11 文件，断言 150 → 163。


## 0.8.0 — 2026-12-10

### 新增：玩法第二批（抽签 / 猜拳 / 骰子）

`lib/play/games.mjs`（538 行）从旧 `lib/pure/game-core.mjs`（732 行）搬来，
**算法一行未改**，只删掉渲染部分（标题/按钮/卡片文案共 87 行 + 10 个导出）：

保留：judgeRps / playRps / normalizeRps / pickBlindHand / parseDiceExpr / rollDice /
rollDiceData / FORTUNE_TIERS / pickFortuneTier / pickFortuneScore / drawFortune /
scoreStars / seededRng / fortuneDateKey / createCooldown
删除：rpsWaitingText / rpsHandButtons / rpsAgainButtons / rpsRevealText /
diceCardText / diceAgainButtons / fortuneCardText / fortuneAgainButtons / cooldownText / RPS_BUTTON_HAND

工具 14 → 17：

| 工具 | 读写 | 说明 |
|---|---|---|
| `play_fortune` | 写 | 每日抽签；种子 = 日期+openid，同一天结果固定、重刷不换签 |
| `play_rps` | 写 | 猜拳；赢 +2 / 平 0 / 输 -1（不会负），每天每玩法 5 次有分 |
| `play_dice` | 写 | 掷骰子；支持 2d6 / d20 / 3d10+2，默认 1d6，每天 5 次有分 |

### 重构

权限判定收进 `play/points/index.js` 的 `canPlaySelf()`，4 个玩法工具共用一份
（原先是各自手写 `getEntry + canWrite`）。

### 修复：猜拳判定用错了函数

`playRps()` 返回的是**一句文案**（「你也出石头？平了，心有灵犀？」），不是招式。
用它做判定会把文案当成"出拳"传给 `judgeRps`。
改为 `normalizeRps()`（输入归一）+ `judgeRps()`（判定）。

### 测试

`play.test.mjs` 9 → 17 条：抽签固定性/重复 ALREADY、猜拳规则与余额不为负、骰子表达式与坏输入、
每日 5 次上限后返回 GAME_CAP、三个玩法工具都受 `writable=self` 约束。
用例 10 文件，断言 142 → 150。


## 0.7.0 — 2026-12-10

### 新增：玩法层第一批（积分）

把旧扩展包 `lib/points/` + `lib/pure/` 的**纯逻辑**搬进 `lib/play/`（算法未改一行）：

```
lib/play/pure/errors.mjs · time-utils.mjs · lock.mjs
lib/play/points/config.mjs   参数合并/校验/抽签映射
lib/play/points/earn.mjs     签到/抽签/猜拳/骰子/结缘发分
lib/play/points/spend.mjs    扣分/退分
lib/play/points/store.mjs    档案读写（双根：读旧优先、写新路径）
lib/play/points/index.js     门面（接路径层 + 配置层）
lib/play/points/leaderboard.js  排行榜（纯计算，不含卡片渲染）
```

工具 12 → 14：

| 工具 | 读写 | 说明 |
|---|---|---|
| `play_checkin` | 写 | 每日签到领积分（一人一天一次） |
| `read_leaderboard` | 读 | 积分排行榜（默认前 10） |

### 关键设计：双根

`store` 支持 `dataRoot`（写，新路径）+ `readRoot`（读，旧路径优先）。
迁移期读旧写新，单根时行为与旧实现完全一致。**这是「先搬玩法、后 cutover」能成立的原因。**

### 修复：档案缺字段会炸

实测发现：只要某个积分档案少了 `stats` 字段，一签到就
`Cannot read properties of undefined (reading 'totalEarned')`。
新增 `normalizePoints()`，读档案后浅合并补全 `checkin/fortune/dailyPlay/stats/ledger`，
「字段缺失」不再等于「功能不可用」。

### 注册表

`kinds.points.writable` → `self`（每人只写自己的档案），配套 `play_checkin` 的权限判定。

### 测试

新增 `play.test.mjs`（9 条）：排行榜排序与 limit、签到加余额、重复签到 ALREADY、
写新路径不碰旧路径、替别人签到被拒、非法 id、自动建档。
用例 9 → 10 文件，断言 133 → 142。

### 已知

玩法工具要到**下次重启**才会出现在运行时（当前实例加载的是 0.6.0）。


## 0.6.0 — 2026-12-10

### 新增：`owner_or_self`（主人随便写，群友只能加自己的）

主人要求「群友允许添加生日」。原来的 `writable` 是单值，`owner` 会把群友全挡住，
`self` 又会把主人也绑死在自己那条上。新增第五种规则：

| 规则 | 主人 | 群友（action=add） | 群友（其他动作） |
|---|---|---|---|
| `owner` | 可写 | 拒 | 拒 |
| `self` | 只能写自己 | 只能写自己 | 只能写自己 |
| **`owner_or_self`** | **可写** | **只能加自己的** | **拒** |

- `canWrite()` 新增 `action` 参数（`add` / `remove` / `append` / `update`）
- 注册表 `kinds.birthday.writable` 改为 `owner_or_self`
- 群友加生日时必须带**自己的** `openid`（等于 `requested_by`），替别人加会被拒
- **删除不受放宽**：`action=remove` 仍只允许主人 —— 加错能自己加，删错要主人来
- 部署侧 `check-paths` 的 `VALID_WRITABLE` 同步认可新值

### 测试

`policy` 12 → 16（新增 owner_or_self 四种分支），`tools` 46 → 48（群友加自己 / 替别人加 / 群友不许删）。
用例 127 → 133 条断言。

### 顺带

启用配置已由 `Bot/scripts/enable-bnnbot.mjs --apply` 写入（ownerIds 从 qqbot 白名单自动取）。


## 0.5.0 — 2026-12-10

### 重构：全部 kind 收进 `lib/data/kinds/`

7 个新模块，磁盘形状只在这层定义：

| 模块 | 形状 | 读 / 写 |
|---|---|---|
| `points.js` | `content/points/<uid>.json` | 读 |
| `people.js` | `content/people/<uid>.md` | 读 |
| `memory.js` | `groups/<gid>/entities/groups/\*.md` | 读 + 追加 |
| `chronicle.js` | `group_<gid>/chronicle.md` + `events.jsonl` | 读 |
| `diary.js` | `<角色名>/<gid前8位>/<日期>.md` | 读 |
| `history.js` | `group_<gid>/<日期>.jsonl` | 读 |
| `life.js` | `group_<gid>/today.jsonl` | 读 |
| `birthday.js` | `<gid>/MM-DD-名字.md` | 读 + 增删 |

11 个工具全部改成薄适配器：**参数 → 调 kind 模块 → 投影输出**。
工具层现在**不 import 任何 `node:fs` 或 `data/io/`**。

`pickOpenid` 也搬进 `birthday.js`（原本在工具里读文件解析，是最后一处越层）。

### 新增：架构静态检查

`architecture.test.mjs`（9 条）守分层，防止后来的人把结构拆回去：

- 工具层不许 import `data/io/` 或 `node:fs`
- 每个 kind 必须走 `registry.js` 取路径，不许拼字符串
- data 层不许反向依赖 tools
- paths 层零 IO（除 snapshot）
- 入口四件套齐全
- 无 eval / new Function / child_process
- 工具名清单、工厂清单、实际注册三者一致

### 测试

新增 `kinds.test.mjs`（12）+ `architecture.test.mjs`（9）。
用例文件 7 → 9，断言 106 → 127。


## 0.4.0 — 2026-12-10

### 新增：kind 模块层 + 生日增删

新增 `lib/data/kinds/birthday.js` —— 一个 kind 一个模块，管磁盘形状：
列表、文件名规则、模板、新增（不覆盖）、删除（**移到 archive/bak，不真删**）。

工具 10 → 12：

| 工具 | 权限 | 行为 |
|---|---|---|
| `write_birthday_add` | owner | 加一条生日；同名同日已存在则报错不覆盖 |
| `write_birthday_remove` | owner | 删除（移到 `archive/bak/birthday/<gid>/`，可恢复） |

`read_birthday` 改为消费 kind 模块，不再自己遍历文件（去重复）。

### 修复

- **锁文件建不出来时抛 ENOENT**：`withLock` 在目标目录不存在时直接 `openSync(..., 'wx')` 失败。
  现在锁模块自己 `mkdirSync(dirname)`，调用方不必先建目录。
- `addBirthday` 原本在锁回调里才 `mkdir`，正是被上面这条卡住；现在改成先建目录再上锁。

### 测试

新增 `birthday.test.mjs`（12 条），`data-io` 增 1 条（目录不存在的锁），
`tools.test.mjs` 增 6 条（生日写工具 + 权限）。用例文件 6 → 7，断言 84 → 106。


## 0.3.0 — 2026-12-10

### 新增：写入权限执行层

注册表的 `writable` 字段以前只是**声明**，没有任何代码执行它 ——
工具拿到 group_id 就能写任何群的记忆。现在由 `lib/data/policy.js` 真判定。

| writable | 规则 |
|---|---|
| `all` | 谁都能写 |
| `self` | 只能写归属者自己的（需要 requested_by + ownerId） |
| `owner` | 只有 `ownerIds` 里的人能写 |
| `system` | 程序专属，模型一律不许 |
| 未声明/未知 | 拒绝（fail-closed） |

- 配置新增 `ownerIds: string[]`，默认 `[]` —— **空 = 所有 owner 级写入都拒**
- `write_memory` 新增必填参数 `requested_by`（谁让你记的）
- 被拒时返回 `{ok:false, error}`（不是抛错），模型能看到原因

### 为什么默认拒绝

宁可让主人看到「没有权限」，也不要静默放行。少配一项就拒，比多放一次错要好。

### 测试

新增 `policy.test.mjs`（12 条断言，含「空 ownerIds / 缺 requested_by / 未声明 writable」三个 fail-closed 分支）。
用例文件 5 → 6，断言 72 → 84。


## 0.2.0 — 2026-12-10

### 新增（4 个读工具）

| 工具 | 数据源 | 说明 |
|---|---|---|
| `read_chronicle` | content/chronicle | 群史正文 + 最近热聊事件 |
| `read_diary` | content/diary | 某天日记（不给日期=最近一篇） |
| `read_history` | content/history | 某天消息存档，可按关键词过滤 |
| `read_life` | content/life | 今日生活流 |

工具总数 6 → 10（9 读 1 写）。

### 修复

- **读优先级反了（重要）**：迁移只复制了快照，旧代码仍往旧路径写。
  原实现「新路径优先」会读到过期数据。现在默认 **旧路径优先**，
  cutover 后用 `resolveReadPath(paths, entry, { prefer: 'new' })` 切换；`stale` 字段提示新树是否落后。
- **目录 mtime 干扰漂移判断**：目录只看内容 mtime，不看目录自身 ——
  新建目录的 mtime 是「刚刚」，会把里面旧文件的真实时间盖掉（实测踩过）。
- `tools/index.js` 增加名字清单 + 等长测试，防「写了工具忘记注册」。


## 0.1.0 — 2026-12-10

首个可用骨架。从零新建（不复用旧插件代码），按 DSH 官方插件规范写。

### 新增

- `lib/paths/`：路径表 + 解析 + 快照（幂等写）
- `lib/data/`：注册表消费、原子写、文件锁、安全读
- `lib/tools/`：6 个工具（5 读 1 写）
- `test/`：5 个用例文件 51 个断言，覆盖路径解析、快照幂等、IO 与锁、注册表、工具执行
- `scripts/check.mjs`：发布前检查（纯 node，不依赖 shell）

### 已知问题

- 本机 `process.execPath` 指向 `linker64`、也没有 `sh`，
  所以测试在同进程内 import 而不是 spawn 子进程；`check` 用 .mjs 不用 .sh。

### 设计取舍

- 注册表 `legacy` 字段承担「迁移期双读」：读新路径缺失再回退旧路径，
  **不把 fallback 写进每个业务调用点**（否则一处一处漂移）。
- `write_memory` 只追加不覆盖：覆盖式编辑留给人工，不做成模型工具。
