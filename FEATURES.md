# 功能、门禁与能力清单

本插件对外暴露三类能力：**工具**（模型调用）、**任务**（后台定时）、**管理桥**（面板调用）。

## 一、工具（30 个）

命名规则：`read_*` 只读，`write_*` / `play_*` / `data_*` 会写。

### 读（只读）

| 工具 | 说明 | 权限 |
|---|---|---|
| `read_status` | 群数、账户数、小传数、生日条数、情绪样本、数据根 | 所有人 |
| `read_history` | 某群某天的消息存档（可关键词过滤） | 所有人 |
| `read_chronicle` | 群史叙述 + 最近事件 | 所有人 |
| `read_diary` | 某群日记（最近或指定日期） | 所有人 |
| `read_life` | 生活流 | 所有人 |
| `read_mood` | 六情感轴 + 状态 + 四维快照 | 所有人 |
| `read_relation` | 关系分/等级/临时态度/互动亲密度 | 所有人 |
| `read_points` | 积分余额与今日玩法状态 | 所有人 |
| `read_leaderboard` | 积分榜 | 所有人 |
| `read_birthday` | 生日档（可筛月） | 所有人 |
| `read_members` | 群成员台账 | 所有人 |
| `read_slang` | 群黑话本 | 所有人 |
| `read_people` | 群友小传 | 所有人 |
| `read_memory` | 群综合记忆 | 所有人 |
| `read_taste` | 人生清单 | 所有人 |
| `read_on_this_day` | 去年今天（只给昵称，不给 openid） | 所有人 |
| `read_pairing` | 某天结缘结果 | 所有人 |
| `read_memoir` | 群回忆录（调 LLM，不写盘） | 所有人 |
| `read_self_check` | 注册表 vs 磁盘自检 | 仅主人 |
| `list_data` | 数据总览 | 所有人 |

### 写

| 工具 | 说明 | 权限 |
|---|---|---|
| `write_memory` | 追加群记忆 | 注册表 writable |
| `write_birthday_add` | 加生日 | 注册表 writable |
| `write_birthday_remove` | 删生日（进归档） | 注册表 writable |
| `write_people_memo` | 小传 append/summarize/replace | 仅主人 |
| `data_tasks` | 任务 list/run/configure | 仅主人 |
| `data_maintenance` | 过期清理（dry-run/apply） | 仅主人 |

### 玩法

| 工具 | 说明 |
|---|---|
| `play_checkin` | 签到（每天一次） |
| `play_fortune` | 抽签（每天一次，结果按日期+openid 固定） |
| `play_rps` | 猜拳（赢 +2 / 平 0 / 输 -1） |
| `play_dice` | 骰子（2d6 / d20 / 3d10+2） |
| `play_lottery` | 抽奖（30 分一次） |
| `play_pairing` | 结缘（加权随机，每天最多 3 次给分） |

## 二、任务（5 个）

| id | 默认周期 | 做什么 |
|---|---|---|
| `memory_gc` | 6h | 群记忆 GC |
| `chronicle` | 2h | 群史生成 |
| `diary` | 24h | 日记生成 |
| `life` | 30m | 生活流 |
| `storage_scan` | 2h | 存储扫描 |

状态落 `state/tasks.json`，含最近 20 条运行历史。面板可启停/改周期/立即执行。

## 三、管理桥（面板用）

`globalThis[Symbol.for('bnnbot.admin.v1')]`

- `tasks`：list / run / configure / start / stop / isStarted / history
- `paths`：info / list / set / check / validate
- `status`：overview / diagnose
- `caps`：积分/玩法/结缘/黑话/回忆录等算法（扩展包调它，避免第二份实现）
- `audit`：read / write

## 四、事件总线

扩展包把 QQ 事件投到 `Symbol.for('bnnbot.events.v1')`，插件侧处理：

| 事件 | 处理 |
|---|---|
| `history.append` | 写消息存档 + 成员台账 + 关系分 |
| `members.sync` | 同步群成员 |
| `mood.sample` | 情绪采样（15s 节流） |

## 五、权限门禁

- `requested_by` 必须在插件 config 的 `ownerIds` 里，才能跑「仅主人」工具。
- 所有工具都要求 openid 是 32 位十六进制，不猜不编。
- `read_on_this_day` / `read_memoir` 不返回 openid。


## 六、内容管理与诊断能力（0.30.0）

管理桥新增：

- `content`：list / read / write（写前备份）/ remove（软删）/ restore
- `logs`：list / read（尾部 ≤500 行）
- `test`：run（运行期自测）

只放开 `writable=owner / owner_or_self` 的数据集；系统生成的只读。


## 七、模块系统（毛坯房 + 模块）

主插件只保留基础设施，玩法与功能以模块形式加载。

### 官方模块（随包发布，首次安装默认启用）

| 模块 | 内容 |
|---|---|
| play-checkin | 每日签到 |
| play-fortune | 每日抽签 |
| play-rps | 猜拳 |
| play-dice | 掷骰子 |
| play-lottery | 抽奖（30 分一次） |
| play-pairing | 结缘 |

工具总数：主插件 26 个 + 官方模块 6 个 = 32 个。

### 模块能力

| 能注册 | 接口 |
|---|---|
| 数据类 | `ctx.kind({id,path,format,scope,writable})` |
| 工具 | `ctx.tool({name,read,make})` |
| 任务 | `ctx.task({id,everyMs,run})` |
| 事件 | `ctx.on(type,fn)` |
| 能力 | `ctx.cap('x.y',fn)` |
| 资源 | `ctx.asset(name)` |

### 管理桥

- `modules()` 分类与模块清单
- `modulesAdmin()` 内置 + 外部模块（含启用状态）
- `modulesToggle(id, enabled)`
- `modulesInstallOfficial()` 铺设官方模块
- `modulesInstallZip(base64)` 安装 zip（默认停用）
- `modulesUninstall(id)` 卸载（进归档）

### 配置

| 键 | 默认 | 说明 |
|---|---|---|
| `modulesEnabled` | false | 外部模块总开关 |
| `modulesDefaultEnabled` | false | 外部模块默认启用 |
| `modulesAutoInstall` | true | 启动时铺官方模块 |
