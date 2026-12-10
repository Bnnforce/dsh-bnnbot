# 工具清单

全部工具名、参数、输出都在源码里（`lib/tools/*.js`），这里只列约定。共 12 个：9 读 3 写。

## 读工具

| 工具 | 参数 | 输出要点 | 数据源 |
|---|---|---|---|
| `list_data` | `section?` | 六段统计 + kind 清单 | 注册表 + 目录元信息 |
| `read_points` | `user_id` | 余额、签到天数、上次抽签 | `content/points` |
| `read_birthday` | `group_id`, `month?`, `limit?` | 按日期排序的生日列表 | `content/birthday` |
| `read_people` | `user_id` | 人物小传正文 | `content/people` |
| `read_memory` | `group_id`, `max_chars?` | 群综合卡 + 成员数 | `content/memory` |
| `read_chronicle` | `group_id`, `recent_events?` | 群史正文 + 最近热聊事件 | `content/chronicle` |
| `read_diary` | `group_id`, `date?` | 某天日记（不填=最近一篇） | `content/diary` |
| `read_history` | `group_id`, `date`, `keyword?`, `limit?` | 某天消息片段 | `content/history` |
| `read_life` | `group_id`, `limit?` | 今日生活流 | `content/life` |

## 写工具

| 工具 | 参数 | 行为 |
|---|---|---|
| `write_birthday_add` | `group_id`, `name`, `month`, `day`, `openid?`, `note?`, `requested_by` | 加一条生日；**主人可加任何人，群友只能加自己的**（`openid` 必须等于 `requested_by`） |
| `write_birthday_remove` | `group_id`, `name`, `month`, `day`, `requested_by` | 删除（移到归档，可恢复）；**只有主人** |
| `write_memory` | `group_id`, `text`, `requested_by` | 往群综合卡末尾追加 `- YYYY-MM-DD 一句话`；按 `writable` 判权限 |

**只追加，不覆盖不删除。** 覆盖式编辑留给人工 —— 做成模型工具迟早把群记忆洗掉。

## 约定

1. **只读工具不抛错**：数据不存在返回 `found:false` / 空数组 + `note`。
2. **写工具不抛错**（参数非法除外）：返回 `{ok:false, error}` 让模型看到原因。
3. **参数非法一律抛错**：`../`、绝对路径、非法 id、错格式日期直接拒绝，不猜。
4. `user_id` / `group_id` 由调用方提供，插件不推断发送者身份。
5. 每个工具都必须有 `render`：返回给人看的一行话，不是 JSON。
6. 占位文案如实返回（消息存档里「暂不能查看该消息内容」就是 null 的意思），不猜原文。
7. **写工具必须过权限判定**（`data/policy.js`）：`requested_by` + 注册表 `writable` + `ownerIds`。
   被拒不抛错，返回 `{ok:false, error}`，让模型看到原因并停下来。
