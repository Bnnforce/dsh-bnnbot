# 交付前审查（REVIEW）

> 依据 AGENTS.md §8.5。每次发版前逐条确认；证据一栏写实际命令或输出。

| # | 检查项 | 状态 | 证据 |
|---|---|---|---|
| 1 | LICENSE 存在且与声明一致，第三方许可已记录 | ✅ | `LICENSE`（MIT）、`THIRD-PARTY.md` |
| 2 | 无真实个人数据、无密钥、无 token | ✅ | `node Bot/scripts/check-opensource.mjs` → 0 问题（真实 openid 已换假值） |
| 3 | 无硬编码个人路径、无越权文件访问 | ✅ | 同上；测试里 `/opt/work` 为中性占位 |
| 4 | 权限最小化，拒绝后有降级 | ✅ | `policy.js` 六档 writable，写工具按注册表判定；拒绝返回结构化错误 |
| 5 | 隐私说明完整、可执行删除 | ✅ | `PRIVACY.md`：写入位置 / 保留期 / 四步删除 |
| 6 | 调试开关、测试端点、mock、测试账号关闭 | ✅ | 无测试端点；`data_maintenance` 默认 dry-run |
| 7 | 测试数据与生产隔离 | ✅ | 所有单测用 `makeTempDir` 临时目录，不碰真实数据 |
| 8 | 干净环境跑通 check | ✅ | `node scripts/check.mjs` 四块全绿（结构/卫生/版本/测试） |
| 9 | README 含安装、使用、卸载、已知限制 | ✅ | `README.md` 五节齐全 |
| 10 | CHANGELOG 有本次版本条目 | ✅ | 版本 0.17.0 对应条目 |

## 已知限制

- 关系分**不猜分**：加分类型（reply/mention/bot）需要事件附带「是否回复/@」信号，当前事件只有文本
- 情绪轴 15 秒节流：极密集消息下，落盘次数少于消息数（内存中不累计，直接跳过）
- 事件桥依赖扩展包（`bnn-custom ≥ 2.39.0`）投递；插件单独装时人格写入不会发生

## 复核方式

```bash
node scripts/check.mjs                              # 四块检查
node /storage/emulated/0/DSH/Bot/scripts/check-opensource.mjs   # 开源合规
node /storage/emulated/0/DSH/Bot/scripts/qqbot-preflight.mjs    # 部署门禁
```
