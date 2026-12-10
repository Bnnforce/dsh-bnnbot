# 安装教程（从零开始）

面向第一次用 DeepSeek Harness 的人。全程复制粘贴即可。

## 0. 你需要什么

- 一台能跑 DSH 的设备（Android 手机 / Linux）
- 一个 QQ 机器人账号（QQ 开放平台的 bot，拿到 AppID / Token / Secret）
- 大约 10 分钟

## 1. 装 DSH

如果你已经能打开 DSH 对话界面，跳到第 2 步。

DSH 官方安装方式见项目 README。装完后在终端执行 `dsh --version` 有输出即成功。

## 2. 装四个插件

```bash
dsh plugin add dsh-bnnbot
dsh plugin add dsh-bnnbot-ui
dsh plugin add @zaofan/dsh-qqbot
dsh plugin add bnn-custom
```

装源码版：

```bash
dsh plugin add file:/绝对路径/dsh-bnnbot
```

## 3. 重启 DSH

插件在启动时加载。**必须重启**，不是刷新页面。

## 4. 确认插件活着

在 DSH 里问模型：「用 read_status 看一下状态」。

看到 `dataRoot` 和群数就说明主插件正常。

启动日志应包含：

```
[bnnbot] INFO 就绪：30 个工具，注册表 60 条，数据根 /xxx/Bot/用户数据
[bnnbot-ui] INFO 已挂载 N 个端点
[bnn-custom] INFO 扩展包已铺到 /xxx/Bot/dshqqbot/extension-packs/bnn-custom
```

## 5. 打开面板

设置 → **Bnn 机器人**。六个分区：概览 / 任务中心 / 用户数据 / 路径管理 / 插件 / 维护。

概览里的「体检」应该全部通过（模型一项只有 DSH 里才有）。

## 6. 接 QQ

### 6.1 配置上游 qqbot

在 DSH 里打开 QQ 机器人设置，填入：

- AppID
- Token
- Secret
- 群白名单（只让指定群可用）

### 6.2 确认扩展包就位

```
<工作区>/Bot/dshqqbot/extension-packs/bnn-custom/
```

里面有 `inbound/` `commands/` `botplay/` 等目录。没有就重启一次，看日志里 `[bnn-custom]`。

### 6.3 群里发消息

在群里 @ 机器人或发指令（如 `/签到`），应该能看到回复和积分变化。

## 7. 常见问题

| 现象 | 原因 | 处理 |
|---|---|---|
| 面板 404 | 插件加载失败 | 看 DSH 日志里 `[bnnbot-ui]` 的报错 |
| 面板只有「用户数据」没有「Bnn 机器人」 | 旧版 UI 包 | `dsh plugin add dsh-bnnbot-ui@latest` 后重启 |
| 工具不存在 | 主插件没启用 | 检查 `cordis.patch.yml` 里有没有 `bnnbot` 条目 |
| 群里没反应 | qqbot 没连上 / 扩展包没铺 | 分别看两边日志 |
| 数据根不对 | workspace 推导错 | 面板 → 路径管理改，或改插件 config |
| 体检报「模型」不可用 | 不在 DSH 运行时 | 正常，DSH 内会通过 |

## 8. 卸载

```bash
dsh plugin remove bnn-custom
dsh plugin remove @zaofan/dsh-qqbot
dsh plugin remove dsh-bnnbot-ui
dsh plugin remove dsh-bnnbot
```

数据在 `<工作区>/Bot/用户数据/`，需要手动删。删之前先备份。


## 9. 本地自检（开发者）

裸克隆后直接跑 `node scripts/check.mjs` 会报找不到 `@deepseek-ai/*`（内部包由 DSH 提供）。
用脚本建一个开发副本并链接依赖：

```bash
node scripts/dev-setup.mjs
cd ~/.dsh/repos-dev/dsh-bnnbot
node scripts/check.mjs
```

仓库本身不打包这些内部包（体积 200MB+，且应跟随 DSH 版本）。
