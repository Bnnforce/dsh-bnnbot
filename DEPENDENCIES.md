# 依赖与相关插件

主插件**不直接连 QQ**。完整的机器人需要下面几个插件协同。

## 必装

| 插件 | 作用 | 地址 |
|---|---|---|
| `@zaofan/dsh-qqbot` | 上游：QQ 收发、群消息、卡片 | https://www.npmjs.com/package/@zaofan/dsh-qqbot |
| `bnn-custom` | 扩展包：QQ 适配、卡片、命令、把事件投给主插件 | https://github.com/Bnnforce/dsh-bnn-custom |

## 推荐

| 插件 | 作用 | 地址 |
|---|---|---|
| `dsh-bnnbot-ui` | 面板：任务中心、路径管理、状态、审计 | https://github.com/Bnnforce/dsh-bnnbot-ui |
| `dsh-plugin-bilibili` | 哔哩哔哩：让机器人能查/刷 B 站内容 | https://www.npmjs.com/package/dsh-plugin-bilibili |

## 可选

| 插件 | 作用 |
|---|---|
| `dsh-cost-meter` | 模型用量成本 |
| `dsh-providers-hub` | 多模型供应商 |

## 安装顺序

1. `@zaofan/dsh-qqbot`（上游，先配好 AppID/Token/Secret）
2. `dsh-bnnbot`（主插件）
3. `bnn-custom`（扩展包，会自动铺到 qqbot 的 extension-packs）
4. `dsh-bnnbot-ui`（面板）
5. `dsh-plugin-bilibili`（可选）

## 版本兼容

主插件要求 DSH `>=0.2.2-rc.1`（`package.json` 的 `dsh.engines.dsh`）。
上游 qqbot 的扩展包接口若升级，需同步升级 `bnn-custom`。
