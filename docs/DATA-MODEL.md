# 数据模型

> 每个 kind 的磁盘形状由 `lib/data/kinds/<kind>.js` 独占定义，工具层只做投影。

所有数据在 `Bot/用户数据/`，由 `_registry.json` 登记。
本文件写清每个 kind 的**磁盘形状**，代码按这个读写。

## kinds（内容，模型可读）

### points — 积分

```
content/points/<user_id>.json
```

```json
{
  "version": 1,
  "openid": "32位十六进制",
  "name": "昵称",
  "balance": 7,
  "checkin": { "lastDate": "YYYY-MM-DD", "totalDays": 3 },
  "fortune": { "lastDateKey": "YYYY-MM-DD", "lastScore": 5 },
  "dailyPlay": { "date": "", "used": 0, "byGame": {} },
  "stats": {}
}
```

读工具：`read_points`。**没有写工具** —— 加减分是玩法逻辑，属别的包。

### birthday — 生日

```
content/birthday/<group_id>/<MM-DD-名字>.md
```

**文件名即索引**：`MM` 月、`DD` 日、后面是名字。正文里可以有 `- openid：XXX`。

写规则（`data/kinds/birthday.js`）：
- 加一条 = 写一个新文件；**同名同日已存在直接报错，不覆盖**
- 删一条 = 移到 `archive/bak/birthday/<gid>/<时间戳>-<原名>`，**不真删**
- 名字里不许有路径分隔符/控制字符，长度 ≤40

> 历史：生日原本内嵌在 `group-memory/groups/<gid>/events/birthdays/`。
> 2026-12-10 拆成独立 kind（一类数据一个目录一个写者）。

### people — 群友小传

```
content/people/<user_id>.md
```

一小段人物素描，纯文本，无 front-matter。

### memory — 群记忆

```
content/memory/groups/<group_id>/
├── entities/groups/<群名>.md     群综合卡（read_memory 读这个）
├── entities/people/<名字>.md     成员卡
└── events/                       事件（生日已拆出）
```

`write_memory` 只往「群综合卡」末尾追加 `- YYYY-MM-DD <一句话>`。

## configs / states / logs / caches

一段一条，都是**单个文件**（不是目录）：

```
config/<名>.json     用户可改的配置
state/<名>.json      引擎写的游标（别手改）
logs/<名>.log        可轮转删除
cache/<名>.json      删了会重建
```

## 双读规则（迁移期）

每个 kind 可有 `legacy` 字段（形如 `ext:group-memory`）。

**默认旧路径优先**（`DEFAULT_READ_PREFER = 'legacy'`）：

```
有 legacy 且存在  → 读 legacy（旧代码还在写，新树只是快照）
否则有 path       → 读 path
都没有            → 空
```

> 2026-12-10 修正：原设计「新路径优先」，但迁移只复制了一份快照，
> 旧代码仍往旧路径写 —— 新路径优先等于读到过期数据。切到新路径前必须先停旧写者。

cutover 之后切换：

```js
resolveReadPath(paths, entry, { prefer: 'new' })
```

返回值里的 `stale: true` 表示「新树比旧路径旧」，可用于提示迁移未切换。
实现只有一处（`data/registry.js:resolveReadPath`），16 类内容全生效。

## 权限（writable 怎么被执行的）

注册表的 `writable` 由 `lib/data/policy.js` 判定，**默认拒绝**：

| 值 | 谁能写 | 需要的输入 |
|---|---|---|
| `all` | 任何人 | 无 |
| `self` | 数据归属者本人 | `requested_by` + `ownerId` |
| `owner` | `config.ownerIds` 里的人 | `requested_by` + 非空 `ownerIds` |
| `owner_or_self` | 主人随便写；群友只能「加自己的」（`action=add` 且 `requested_by == openid`） | `requested_by` + `ownerIds` + `action` |
| `system` | 无（程序维护） | 一律拒 |
| 未声明 | 无 | 一律拒 |

```js
canWrite({ entry, requestedBy, ownerIds, ownerId })
// → { allowed, rule, reason }
```

写工具被拒时返回 `{ok:false, error:'写入被拒绝（owner）：…'}`，不抛错。

## 新增一类数据

1. 在 `_registry.json` 的 `kinds` 加一条（path / format / scope / writer / readable / writable）。
2. 建目录。
3. 写读工具（或写工具）。
4. 更新本文件。

`writer` 字段是防损坏机制：**一条数据只许一个写者**。要加第二个写者，先改注册表。
