# 架构

## 三层

```
lib/index.js          入口：name / inject / Config / apply
   │
   ├── paths/         ① 路径层：算路径、写快照
   ├── data/          ② 数据层：注册表 → 路径 → 原子读写
   └── tools/         ③ 工具层：把数据包成模型能调的工具
```

依赖方向是单向的：`tools → data → paths → shared`。
**禁止反向依赖**（paths 不许 import data，data 不许 import tools）。

## 路径层

| 文件 | 职责 | 有无 IO |
|---|---|---|
| `paths/table.js` | 路径表：key / label / 可写性 | 无 |
| `paths/resolve.js` | 解析：配置 > 环境变量 > 推导 | 无（可注入探测函数） |
| `paths/snapshot.js` | 写快照给 UI 包 | 有（幂等） |

**为什么 resolve 不做 IO**：它要在任何环境可调用（测试、CLI、未来 UI 包），
带 `existsSync` 会把它变成"只能在本机跑"的函数。探测函数由调用方注入。

## 数据层

```
data/registry.js     注册表消费（kind → 路径、legacy 解析、双读、统计）
data/policy.js       写入权限判定（执行 writable）
data/io/read.js      安全读：缺失/损坏 = 空值，绝不抛
data/io/write.js     原子写：临时文件 + fsync + rename
data/io/lock.js      文件锁：O_EXCL + 僵尸锁回收 + 自动建目录
data/kinds/*.js      一个 kind 一个模块：**磁盘形状只在定义在这里**
```

### kind 模块的契约

- 入参是 `deps`（`{paths, registry, config}`）+ 业务参数
- 读函数**不抛**（缺文件返回 `found:false`），参数非法才抛
- 写函数**不抛**（返回 `{ok:false, error}`），参数非法才抛
- 不许 import `tools/`，不许在工具层重复形状知识

### 分层守卫

`test/unit/architecture.test.mjs` 静态检查：工具层不碰 `node:fs`/`data/io`、
kind 必须走 registry、data 不反向依赖 tools、paths 层零 IO。

```
data/registry.js   注册表消费（kind → 路径、legacy 解析、统计）
data/io/read.js    安全读：缺失/损坏 = 空值，绝不抛
data/io/write.js   原子写：临时文件 + fsync + rename
data/io/lock.js    文件锁：O_EXCL + 僵尸锁回收
```

**原子写为什么必须**：进程被系统杀掉是常态。直接写目标文件会留半截 JSON，
下次读就是"数据全丢"。rename 在同设备上是原子的。

**读为什么永不抛**：数据目录可能还没建（新装）、被用户挪走、单文件损坏。
这些都不该让 bot 崩掉或让工具调用失败 —— 返回空值让上层决定怎么提示。

## 工具层

每个工具一个文件，导出 `makeXxxTool(deps)` 返回 `defineTool({...})`。
`tools/index.js` 集中登记（加工具 = 加一行）。

`deps` = `{ paths, registry, logger, config }`，不含 ctx —— 工具不碰 cordis。

### 双读与 stale

`resolveReadPath` 默认返回旧路径（迁移期），并可算 `stale`：
新树 mtime 比旧路径旧 = 旧写者还在写。判断走「目录只看内容 mtime」，
因为目录自身 mtime 是创建时间，会把旧文件的真实时间盖掉（实测踩过）。

### defineTool 三条硬规则（踩过）

1. `parameters` 里的可选字段**不写 `required`**；写了就变成必填（`required: false` 也会报错）。
2. `output.schema` 根必须是 `type: 'object'`，且每层对象都要 `additionalProperties`。
3. `output.render` 必须返回内容块数组 `[{type:'text', text}]`，`execute` 的返回值必须满足 `output.schema`。

## 快照协议（业务包 → UI 包）

```json
{
  "generatedAt": "2026-12-10T…Z",
  "version": 1,
  "paths": { "userData": "...", "content": "...", "...": "..." }
}
```

写在 `~/.dsh/data/dsh-bnnbot/state/paths.snapshot.json`。
**幂等**：内容没变不落盘（旧实现只在 apply 写一次，重启后可能读到旧快照）。
