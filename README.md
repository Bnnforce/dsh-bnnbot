# dsh-bnnbot

> 爱莉希雅 QQ 机器人的**数据与业务内核**：60 条数据注册表、32 个工具、5 个定时任务、
> 6 个官方玩法模块、管理桥（面板用）。

主插件是「毛坯房」：只提供基础设施（数据层 / 积分账本 / 任务 / 事件 / 工具框架 / 管理桥），
玩法与功能以**模块**扩展。

## 一、能做什么

### 1. 她记得住（数据层，17 类）

| 类别 | 数据类 | 说明 |
|---|---|---|
| 记忆 | `memory` / `people` / `taste` / `slang` | 群记忆、群友小传、人生清单、群内黑话本 |
| 群史 | `chronicle` / `diary` / `history` / `life` / `roam` | 群史、日记、消息存档、生活流、逛逛历史 |
| 人物 | `members` / `relationsScores` / `relationsPairing` / `birthday` / `mood` | 成员台账、关系分、结缘、生日档、情绪 |
| 玩法 | `points` / `lotteryPrizes` | 积分账本、抽奖奖品池 |
| 系统 | 配置 / 状态 / 日志 / 缓存 | 由注册表统一管理 |

所有数据走 `Bot/用户数据/_registry.json` 单一真相源，面板里能浏览、编辑、删除（带回滚）。

### 2. 她能玩（官方模块，6 个）

| 模块 | 命令 | 玩法 |
|---|---|---|
| `play-checkin` | `/签到` | 每天一次，+5 分，累计天数 |
| `play-fortune` | `/抽签` | 每天一次，签文由「日期+openid」固定 |
| `play-rps` | `/猜拳` | 石头剪刀布，赢 +2 / 平 0 / 输 −1 |
| `play-dice` | `/骰子` | 支持 `2d6` / `d20` / `3d10+2` |
| `play-lottery` | `/抽奖` | 30 分一次，中图 / 返 5·25·80 分 / 没中 |
| `play-pairing` | `/结缘` | 加权随机抽群友，出缘分值与判词 |

积分规则：签到与玩法每天有上限，结缘每天最多 3 次有分。

### 3. 她能记事（定时任务，5 个）

| 任务 | 频率 | 做什么 |
|---|---|---|
| `chronicle` | 每天 23:10 | 提取群史事件；每周最多重写一次叙述 |
| `diary` | 每天 22:30 | 补写前一天的日记 |
| `life` | 每小时 | 追加一条生活流 |
| `memory_gc` | 每天 | 清理过期日志与缓存 |
| `storage_scan` | 每天 | 数据占用巡检 |

任务可在面板里改周期、立即执行、启停；外部任务（扩展包注册的）也能纳管。

### 4. 她能回应（事件总线）

| 事件 | 处理器 | 效果 |
|---|---|---|
| `message` | history / members / mood / relation | 存档、成员台账、情绪六轴、关系分 |
| `member_join` / `member_leave` | members | 成员进出 |
| `tick` | scheduler | 驱动定时任务 |

扩展包通过 `globalThis[Symbol.for("bnnbot.events.v1")]` 投递事件，插件分发。

## 二、工具（32 个）

| 组 | 工具 |
|---|---|
| 数据读取 | `read_memory` `read_people` `read_taste` `read_slang` `read_chronicle` `read_diary` `read_history` `read_life` `read_members` `read_relation` `read_birthday` `read_mood` `read_pairing` `read_on_this_day` `read_leaderboard` `read_points` `read_status` `read_self_check` `list_data` `read_memoir` |
| 数据写入 | `write_memory` `write_people_memo` `write_birthday_add` `write_birthday_remove` `data_maintenance` `data_tasks` |
| 玩法 | `play_checkin` `play_fortune` `play_rps` `play_dice` `play_lottery` `play_pairing` |

写入类工具有权限约束：`writable: self` 的只能操作自己，`owner` 的只有主人能写。

## 三、模块系统

主插件不内置玩法，玩法在 `Bot/modules/` 里。官方 6 个随包发布，第三方模块手动放。

```ini
# {工作区}/Bot/modules/play-dice/module.prop
id=play-dice
name=掷骰子
version=1.0.0
apiVersion=1
```

模块能注册：数据类（`ctx.kind`）、工具（`ctx.tool`）、任务（`ctx.task`）、
事件（`ctx.on`）、能力（`ctx.cap`）、静态资源（`ctx.asset`）。

详细写法见 [MODULES.md](MODULES.md)。

## 四、装与配

```bash
dsh plugin add dsh-bnnbot
```

配置项（DSH 设置或 `cordis.patch.yml`）：

| 键 | 默认 | 说明 |
|---|---|---|
| `enabled` | true | 总开关 |
| `ownerIds` | `[]` | 主人 openid，决定写权限 |
| `readPrefer` | `new` | 读新路径（`legacy` 为迁移期兼容） |
| `modulesEnabled` | **true** | 模块系统开关（关掉玩法工具会消失） |
| `modulesDefaultEnabled` | false | 第三方模块默认启用 |
| `modulesAutoInstall` | true | 启动时铺官方模块 |
| `suppressContext` | true | 关闭 DSH 运行时上下文注入 |

数据根默认 `{工作区}/Bot/用户数据/`，全部路径在 `_registry.json` 里可改。

## 五、管理桥（给面板）

```js
const admin = globalThis[Symbol.for('bnnbot.admin.v1')];
admin.tasks.list()       // 任务
admin.paths.info()       // 路径
admin.content.list(kind) // 数据内容
admin.caps               // 能力层（扩展包调）
admin.modulesAdmin()     // 模块清单
```

## 六、验收

```bash
node test/run.mjs               # 24 个用例
node scripts/check-features.mjs # 模块声明 vs 实现
node scripts/regression.mjs     # 单元 + 自检 + 真实数据冒烟
```

全局门禁在 `Bot/scripts/`：`check-all.mjs` 一条命令跑六项。

## 七、目录

```
lib/
  paths/      路径解析（零 IO）
  data/       注册表 + IO（唯一写入口）
  domain/     业务算法（记忆/群史/结缘/黑话…）
  play/       积分账本 + 玩法原语
  features/   模块清单（声明式）
  events/     事件总线
  tasks/      调度器 + 5 个任务
  tools/      32 个工具
  admin/      管理桥（面板用）
  modules/    模块加载器（scan/state/loader/zip/install）
modules/official/   6 个官方玩法模块
```

## 许可

MIT（见 LICENSE）
