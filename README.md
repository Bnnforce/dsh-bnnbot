# dsh-bnnbot

> 把 QQ 群里的「她」做成一个有记忆、有情绪、有玩法的机器人。**数据在你自己的目录里，不经过任何服务器。**

这是 Bnn 机器人生态的**主插件**：用户数据层 + 30 个工具 + 任务中心 + 管理桥。

配套：
- 面板：[dsh-bnnbot-ui](https://github.com/Bnnforce/dsh-bnnbot-ui)
- 扩展包：[bnn-custom](https://github.com/Bnnforce/dsh-bnn-custom)
- 上游 QQ：[dsh-qqbot](https://www.npmjs.com/package/@zaofan/dsh-qqbot)
- 哔哩哔哩：[dsh-plugin-bilibili](https://www.npmjs.com/package/dsh-plugin-bilibili)

## 它是什么

DeepSeek Harness（DSH）的一个插件。装上之后 DSH 会多出 30 个工具，模型可以：

- 读群史 / 日记 / 生活流 / 情绪 / 关系 / 积分 / 生日 / 黑话 / 小传 / 人生清单
- 写群记忆 / 小传 / 生日档
- 玩积分、签到、抽签、猜拳、骰子、抽奖、结缘
- 跑 5 个后台任务（存档、群史、日记、生活流、存储扫描）

它**不直接连 QQ**。QQ 消息由上游 `@zaofan/dsh-qqbot` 收发，扩展包 `bnn-custom` 负责把消息投给本插件、把卡片发回群里。

## 安装（新人版，5 分钟）

前提：已装 DeepSeek Harness，能打开 `dsh`。

```bash
# 1. 主插件
dsh plugin add dsh-bnnbot

# 2. 面板
dsh plugin add dsh-bnnbot-ui

# 3. QQ 上游
dsh plugin add @zaofan/dsh-qqbot

# 4. 扩展包
dsh plugin add bnn-custom
```

> 从源码装：`dsh plugin add file:/path/to/dsh-bnnbot`

装完**重启一次 DSH**。启动日志出现下面两行就成功：

```
[bnnbot] INFO 就绪：30 个工具，注册表 60 条，数据根 ...
[bnnbot-ui] INFO 已挂载 N 个端点
```

详细步骤（含 QQ 配置、报错排查）见 [INSTALL.md](INSTALL.md)。

## 数据放哪

默认 `<工作区>/Bot/用户数据/`，由 `_registry.json` 描述每类数据在哪。**全部是本机文件**：
不联网、不上传、不含任何第三方分析。

想看/改路径：设置 → **Bnn 机器人** → 路径管理（保存即生效，写前自动备份）。

## 目录

```
lib/
  paths/     路径解析（不碰 IO）
  data/      注册表 + 读写 + 各 kind 的数据层
  domain/    业务逻辑（群史/日记/黑话/结缘/抽奖…）
  persona/   人格（情绪轴、关系分）
  play/      积分与玩法
  tasks/     任务中心（5 个任务）
  tools/     30 个工具
  events/    事件总线（扩展包投递 → 人格/成员/历史）
  admin/     管理桥（面板调用的任务/路径/状态/审计）
scripts/check.mjs  一键自检
test/              24 个用例文件
```

## 功能清单

工具、任务、面板能力、权限门禁见 [FEATURES.md](FEATURES.md)。
给 AI 协作用 [AGENTS.md](AGENTS.md)。

## 卸载

```bash
dsh plugin remove dsh-bnnbot
```

数据不会自动删。要清干净：删掉 `<工作区>/Bot/用户数据/`（先备份）。

## 许可

MIT。第三方与隐私说明见 [THIRD-PARTY.md](THIRD-PARTY.md)、[PRIVACY.md](PRIVACY.md)。
