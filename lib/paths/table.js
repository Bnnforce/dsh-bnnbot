/**
 * table.js — 路径表：本包的唯一路径真相源
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * 目录图
 *
 *   {workspace}/                          ← 工作区根
 *   └── Bot/
 *       ├── 用户数据/                      userData   ★ 唯一数据根
 *       │   ├── _registry.json             registry   数据注册表
 *       │   ├── content|config|state|logs|cache|archive
 *       ├── 人格/                          persona
 *       ├── 美图库/ 事件库/ 场景/ 周报/ 任务中心/
 *       └── dshqqbot/                      dataRoot   上游 qqbot 数据根
 *           ├── .qqbot/                    qqbotData  只读
 *           └── .qqbot-extensions/data/    extData    扩展共享数据
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * 规则
 *   ① 任何代码要路径只能来这里取（或 resolve.js 的 PATHS），不许拼字符串。
 *   ② 本表只描述「路径叫什么、给谁用」，不含任何设备绝对路径。
 *   ③ 新增一类数据：先加注册表条目，再决定是否需要新 key —— 通常不需要。
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * @module dsh-bnnbot/paths/table
 */

/**
 * 路径表条目。
 *
 * kind:
 *   anchor  锚点（由别的键推导，面板不可改）
 *   root    根目录（可覆盖，改了要重写快照）
 *   data    数据子目录（由 userData 推导，不可单独改）
 *
 * @type {ReadonlyArray<{key:string,label:string,kind:'anchor'|'root'|'data',writable:boolean,desc:string}>}
 */
export const PATH_TABLE = Object.freeze([
  { key: 'workspace',    label: '工作区根',     kind: 'anchor', writable: false, desc: 'Bot 的父目录' },
  { key: 'bot',         label: 'Bot',          kind: 'anchor', writable: false, desc: 'Bot 目录' },
  { key: 'dshHome',      label: 'DSH 主目录',   kind: 'anchor', writable: false, desc: '默认 ~/.dsh' },
  { key: 'dataRoot',     label: '上游数据根',   kind: 'root',   writable: true,  desc: 'qqbot 插件数据根' },
  { key: 'userData',     label: '用户数据',     kind: 'root',   writable: true,  desc: '唯一数据根' },
  { key: 'registry',     label: '数据注册表',   kind: 'data',   writable: false, desc: '{userData}/_registry.json' },
  { key: 'content',      label: '内容',         kind: 'data',   writable: false, desc: '模型可读的用户数据' },
  { key: 'config',       label: '配置',         kind: 'data',   writable: false, desc: '用户可改的配置' },
  { key: 'state',        label: '状态',         kind: 'data',   writable: false, desc: '引擎写的游标' },
  { key: 'logs',         label: '日志',         kind: 'data',   writable: false, desc: '可轮转删除' },
  { key: 'cache',        label: '缓存',         kind: 'data',   writable: false, desc: '删了会重建' },
  { key: 'archive',      label: '归档',         kind: 'data',   writable: false, desc: 'bak / migrated / tasks' },
  { key: 'persona',      label: '人格',         kind: 'root',   writable: true,  desc: '角色卡/规则/事实库' },
  { key: 'imageRoot',    label: '美图库',       kind: 'root',   writable: true,  desc: '素材' },
  { key: 'eventRoot',    label: '事件库',       kind: 'root',   writable: true,  desc: '素材' },
  { key: 'scenarioRoot', label: '场景',         kind: 'root',   writable: true,  desc: '素材' },
  { key: 'reportRoot',   label: '周报',         kind: 'root',   writable: true,  desc: '输出' },
  { key: 'taskCenter',   label: '任务中心',     kind: 'root',   writable: true,  desc: 'tasks.json' },
  { key: 'extData',      label: '扩展共享数据', kind: 'anchor', writable: false, desc: '上游扩展目录，只读' },
  { key: 'personaData',  label: '人格插件数据', kind: 'anchor', writable: false, desc: '~/.dsh/data/dsh-anti-ai-persona，迁移来源' },
  { key: 'qqbotData',    label: '上游私有数据', kind: 'anchor', writable: false, desc: '搬运会丢消息历史' },
  { key: 'snapshot',     label: '路径快照',     kind: 'anchor', writable: false, desc: '给 UI 包读' },
]);

/** 数据根下的六个子目录 key（注册表只写相对这里的路径）。 */
export const DATA_ROOTS = Object.freeze(['content', 'config', 'state', 'logs', 'cache', 'archive']);

/** 表 key 集合，供校验用。 */
export const PATH_KEYS = Object.freeze(PATH_TABLE.map((x) => x.key));
