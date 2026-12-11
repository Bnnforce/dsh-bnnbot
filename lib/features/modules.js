/**
 * features/modules — 能力模块清单（生态式扩展的单一声明）
 *
 * 每个模块声明：它属于哪个分类、对应哪个数据 kind、暴露哪些工具、
 * 跑哪些任务、给扩展包哪些 caps、面板怎么显示。
 *
 * 加功能 = 在这里加一条 + 按需补 data/domain/tools；
 * `scripts/check-features.mjs` 会校验声明与实现是否一致。
 *
 * @module dsh-bnnbot/features/modules
 */

/** 面板一级分类（顺序即展示顺序）。 */
export const CATEGORIES = Object.freeze([
  { id: 'memory', label: '记忆', desc: '她记得的人和事', icon: '🧠' },
  { id: 'story', label: '群史', desc: '群里的日子', icon: '📜' },
  { id: 'people', label: '人物', desc: '成员、关系与玩笑', icon: '👥' },
  { id: 'play', label: '积分与玩法', desc: '钱和游戏', icon: '🎮' },
  { id: 'system', label: '系统', desc: '任务、路径、诊断', icon: '⚙️' },
]);

/**
 * 模块声明。
 *
 * kind   对应注册表 kinds 的 id（管理类模块没有）
 * tools  该模块暴露的工具（必须已在 tools/index.js 注册）
 * tasks  该模块的定时任务（必须已在 tasks/defs.js 注册）
 * caps   给扩展包的管理桥能力（顶层能力组或子能力）
 * panel  是否作为面板数据集展示
 */
export const MODULES = Object.freeze([
  // ── 记忆 ──
  { id: 'memory', category: 'memory', label: '群记忆', icon: '🧠', kind: 'memory',
    tools: ['read_memory', 'write_memory'], tasks: [], caps: [], panel: true,
    desc: '群综合卡：谁在、发生过什么' },
  { id: 'people', category: 'memory', label: '群友小传', icon: '👤', kind: 'people',
    tools: ['read_people', 'write_people_memo'], tasks: [], caps: ['people.summarize'], panel: true,
    desc: '她怎么看每个人' },
  { id: 'taste', category: 'memory', label: '人生清单', icon: '🎵', kind: 'taste',
    tools: ['read_taste'], tasks: [], caps: [], panel: true,
    desc: '喜欢/讨厌/习惯' },
  { id: 'slang', category: 'memory', label: '黑话本', icon: '💬', kind: 'slang',
    tools: ['read_slang'], tasks: [], caps: ['slang.approve', 'slang.remove', 'slang.writeCandidates', 'slang.dropCandidate'], panel: true,
    desc: '群内黑话（确认后才注入）' },
  { id: 'memoir', category: 'memory', label: '群回忆录', icon: '📖', kind: null,
    tools: ['read_memoir'], tasks: [], caps: ['memoir.build'], panel: false,
    desc: '按最近 N 天生成一段话（不写盘）' },

  // ── 群史 ──
  { id: 'chronicle', category: 'story', label: '群史', icon: '📜', kind: 'chronicle',
    tools: ['read_chronicle'], tasks: ['chronicle'], caps: [], panel: true,
    desc: '事件流 + 人读叙述' },
  { id: 'diary', category: 'story', label: '日记', icon: '📔', kind: 'diary',
    tools: ['read_diary'], tasks: ['diary'], caps: [], panel: true,
    desc: '每天一篇' },
  { id: 'history', category: 'story', label: '消息存档', icon: '🗂', kind: 'history',
    tools: ['read_history'], tasks: ['memory_gc'], caps: [], panel: true,
    desc: '按天分文件，只读' },
  { id: 'life', category: 'story', label: '生活流', icon: '☀️', kind: 'life',
    tools: ['read_life'], tasks: ['life'], caps: [], panel: true,
    desc: '她今天做了什么' },
  { id: 'roam', category: 'story', label: '逛逛历史', icon: '🌐', kind: 'roam',
    tools: [], tasks: [], caps: [], panel: true,
    desc: '主动逛 B 站的记录' },
  { id: 'events', category: 'story', label: '人生事件', icon: '✨', kind: 'events',
    tools: ['read_on_this_day'], tasks: [], caps: ['onThisDay'], panel: true,
    desc: '长期事件流 + 去年今天' },

  // ── 人物 ──
  { id: 'members', category: 'people', label: '成员台账', icon: '👥', kind: 'members',
    tools: ['read_members'], tasks: [], caps: [], panel: true,
    desc: '谁在群里、多少条消息' },
  { id: 'relationsInteractions', category: 'people', label: '互动计分', icon: '📈', kind: 'relationsInteractions',
    tools: [], tasks: [], caps: [], panel: true,
    desc: '两个人之间的互动次数/亲密度' },
  { id: 'relationsScores', category: 'people', label: '关系分', icon: '💞', kind: 'relationsScores',
    tools: ['read_relation'], tasks: [], caps: [], panel: true,
    desc: '与每个人的关系分/等级' },
  { id: 'relationsPairing', category: 'people', label: '结缘', icon: '🎲', kind: 'relationsPairing',
    tools: ['read_pairing'], tasks: [], caps: ['pairing.draw'], panel: true,
    desc: '每天抽到的缘分' },
  { id: 'birthday', category: 'people', label: '生日档', icon: '🎂', kind: 'birthday',
    tools: ['read_birthday', 'write_birthday_add', 'write_birthday_remove'], tasks: [], caps: [], panel: true,
    desc: '群友生日' },
  { id: 'mood', category: 'people', label: '情绪', icon: '🌡', kind: 'mood',
    tools: ['read_mood'], tasks: [], caps: [], panel: true,
    desc: '六情感轴 + 状态推断' },

  // ── 积分与玩法 ──
  { id: 'points', category: 'play', label: '积分账本', icon: '💰', kind: 'points',
    tools: ['read_points', 'read_leaderboard', 'play_checkin', 'play_fortune', 'play_rps', 'play_dice', 'play_lottery', 'play_pairing'],
    tasks: [], caps: ['points.read', 'points.checkin', 'points.pay', 'points.refund', 'points.status', 'lottery.draw'], panel: true,
    desc: '积分、签到、抽签、玩法' },

  // ── 系统（管理模块，无 kind）──
  { id: 'status', category: 'system', label: '状态与体检', icon: '📊', kind: null,
    tools: ['read_status', 'read_self_check', 'list_data'], tasks: [], caps: ['status', 'selfCheck', 'paths'], panel: false,
    desc: '总览、诊断、自检' },
  { id: 'tasks', category: 'system', label: '任务中心', icon: '⏱', kind: null,
    tools: ['data_tasks'], tasks: ['memory_gc', 'chronicle', 'diary', 'life', 'storage_scan'], caps: ['tasks'], panel: false,
    desc: '定时任务调度与历史' },
  { id: 'paths', category: 'system', label: '路径管理', icon: '📁', kind: null,
    tools: [], tasks: [], caps: ['paths'], panel: false,
    desc: '数据路径（注册表驱动）' },
  { id: 'content', category: 'system', label: '内容管理', icon: '🗃', kind: null,
    tools: [], tasks: [], caps: ['content'], panel: false,
    desc: '面板三级页的增删改查' },
  { id: 'logs', category: 'system', label: '日志', icon: '📋', kind: null,
    tools: [], tasks: [], caps: ['logs'], panel: false,
    desc: '日志列表与尾部读取' },
  { id: 'test', category: 'system', label: '测试与回归', icon: '🧪', kind: null,
    tools: [], tasks: [], caps: ['test'], panel: false,
    desc: '自测 12 项 + 回归 22 项' },
  { id: 'maintenance', category: 'system', label: '维护清理', icon: '🧹', kind: null,
    tools: ['data_maintenance'], tasks: [], caps: ['audit'], panel: false,
    desc: '按保留期清理（可恢复）' },
]);

/**
 * 按分类分组（面板用）。
 *
 * @param {object} [registry]
 * @returns {{categories:Array<object>, missing:Array<string>}}
 */
export function groupByCategory(registry) {
  const kinds = (registry && registry.kinds) || {};
  const missing = [];
  const byCat = {};
  for (const cat of CATEGORIES) byCat[cat.id] = [];
  for (const m of MODULES) {
    if (m.kind && !kinds[m.kind]) { missing.push(m.id + '（kind ' + m.kind + ' 不在注册表）'); continue; }
    if (!byCat[m.category]) continue;
    byCat[m.category].push(m);
  }
  return {
    categories: CATEGORIES.map((c) => ({ ...c, modules: byCat[c.id] })),
    missing,
  };
}

/** 模块总数 / 带工具 / 带任务 / 带 caps 的统计。 */
export function moduleStats() {
  return {
    total: MODULES.length,
    withKind: MODULES.filter((m) => m.kind).length,
    withTools: MODULES.filter((m) => (m.tools || []).length > 0).length,
    withTasks: MODULES.filter((m) => (m.tasks || []).length > 0).length,
    withCaps: MODULES.filter((m) => (m.caps || []).length > 0).length,
  };
}
