# AGENTS.md — 给 AI 的仓库说明

> 你在改一个 **DeepSeek Harness 插件**。先读完这页再动手。

## 这个仓库是什么

DSH 插件 `dsh-bnnbot`：QQ 机器人的用户数据层 + 工具 + 任务 + 管理桥。
不直接连 QQ；QQ 由上游 `@zaofan/dsh-qqbot` 收发，扩展包 `bnn-custom` 转投。

## 架构（改代码前必须懂）

五层，**依赖只能向下**：

```
tools/ events/ admin/  ← 适配层（只做参数校验与调用）
        ↓
domain/ play/ persona/ ← 业务层（不碰文件）
        ↓
data/                  ← 数据层（唯一读写入口：kindPath/readJson/writeJsonAtomic）
        ↓
paths/                 ← 路径（零 IO，只算路径）
```

硬规则：
- **写盘只允许 `lib/data/io/write.js`**。架构测试会拦 `writeFileSync` 出现在别处。
- 读路径只从注册表/kindPath 取，**不要 readDir 硬拼**（会回落到 legacy）。
- 工具名必须与 read/write 语义一致（`read_*` 只读，`write_*` 才写），测试会查。
- 新工具要在 `lib/tools/index.js` 注册，并加测试。

## 常用命令

```bash
node scripts/check.mjs      # 一键自检（必须全绿）
node test/run.mjs           # 全部用例
node --check <file>         # 语法
```

## 不要做的事

- 不要 `spawn(process.execPath)`：在 Android 上它是 linker64，不是 node。
- 不要用 `/tmp`（不可写）；临时文件放 `<工作区>/tmp`。
- 不要在工具里返回 openid 列表以外的隐私（去年今天/回忆录只给昵称）。
- 不要改 `_registry.json` 的结构；加条目要同步 sections 计数。
- 不要绕过 caps 管理桥从扩展包复制算法（会形成第二份实现）。

## 数据

默认 `<工作区>/Bot/用户数据/`，`_registry.json` 是唯一真相源。
测试必须用临时目录，不许碰真实数据。

## 发布前

`node scripts/check.mjs` 全绿 + `REVIEW.md` 逐条核对 + CHANGELOG 有当前版本。
