/**
 * policy.js — 写入权限判定（注册表 writable 字段的执行者）
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * 为什么要有这一层
 *
 * 注册表里每条数据都写了 `writable`：
 *   all     谁都能写
 *   self    只能写自己的
 *   owner   只有主人能写
 *   system  只有程序能写（模型一律不许）
 *
 * 如果没有执行者，这个字段就是装饰 —— 工具拿到 group_id 就能写任何群的记忆。
 * 本模块把它变成真检查。
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * 归属判定（fail-closed）
 *
 * 默认「拒绝」：配置里没配 ownerIds、调用方没给 requested_by、
 * 或规则不认识 —— 一律拒。宁可让主人看到「没有权限」，也不要静默放行。
 *
 * @module dsh-bnnbot/data/policy
 */

/** 合法的 writable 值。 */
export const WRITABLE_VALUES = Object.freeze(['all', 'self', 'owner', 'owner_or_self', 'system', 'none']);

/**
 * 判定某次写入是否允许。
 *
 * @param {object} opts
 * @param {object} opts.entry 注册表条目（用 writable 字段）
 * @param {string} [opts.requestedBy] 请求者 id（群友 openid）
 * @param {string[]} [opts.ownerIds] 主人 id 列表（配置）
 * @param {string} [opts.ownerId] 数据归属者 id（self 规则用）
 * @param {'add'|'remove'|'append'|'update'} [opts.action] 动作类型（owner_or_self 细分用）
 * @returns {{allowed:boolean, rule:string, reason:string}}
 */
export function canWrite(opts) {
  const entry = opts && opts.entry ? opts.entry : {};
  const rule = String(entry.writable || 'none');
  const requestedBy = String((opts && opts.requestedBy) || '').trim();
  const ownerId = String((opts && opts.ownerId) || '').trim();
  const ownerIds = Array.isArray(opts && opts.ownerIds) ? opts.ownerIds.map((x) => String(x).trim()).filter(Boolean) : [];

  const action = String((opts && opts.action) || 'update');

  switch (rule) {
    case 'all':
      return { allowed: true, rule, reason: '这类数据允许任何人写' };
    case 'self':
      if (!requestedBy) return { allowed: false, rule, reason: '需要 requested_by 才能判断是不是「自己的」' };
      if (!ownerId) return { allowed: false, rule, reason: '这条数据没有归属者，无法判断 self' };
      return requestedBy === ownerId
        ? { allowed: true, rule, reason: '写自己的数据' }
        : { allowed: false, rule, reason: '只能写自己的数据（归属者 ' + ownerId.slice(0, 8) + '）' };
    case 'owner':
      if (!requestedBy) return { allowed: false, rule, reason: '需要 requested_by 才能核对主人身份' };
      if (ownerIds.length === 0) return { allowed: false, rule, reason: '配置里没有 ownerIds，拒绝（fail-closed）' };
      return ownerIds.includes(requestedBy)
        ? { allowed: true, rule, reason: '主人写入' }
        : { allowed: false, rule, reason: '这类数据只有主人能写' };
    case 'owner_or_self': {
      // 主人随便写；群友只能「添加自己的」这一种动作
      if (requestedBy && ownerIds.includes(requestedBy)) {
        return { allowed: true, rule, reason: '主人写入' };
      }
      if (!requestedBy) return { allowed: false, rule, reason: '需要 requested_by 才能判断身份' };
      if (action !== 'add') {
        return { allowed: false, rule, reason: '这类数据只有主人能' + (action === 'remove' ? '删' : '改') + '（群友只能添加自己的）' };
      }
      if (!ownerId) {
        return { allowed: false, rule, reason: '要添加自己的记录，必须提供你自己的 openid（openid 字段）' };
      }
      if (requestedBy !== ownerId) {
        return { allowed: false, rule, reason: '只能添加自己的记录；替别人加需要主人操作' };
      }
      return { allowed: true, rule, reason: '添加自己的记录' };
    }
    case 'system':
      return { allowed: false, rule, reason: '这类数据由程序维护，不接受外部写入' };
    case 'none':
    default:
      return { allowed: false, rule: 'none', reason: '未声明可写性，拒绝（fail-closed）' };
  }
}

/**
 * 给模型看的拒绝文案（统一措辞，别让它自己编）。
 *
 * @param {{rule:string, reason:string}} verdict
 * @returns {string}
 */
export function denyMessage(verdict) {
  return '写入被拒绝（' + verdict.rule + '）：' + verdict.reason;
}
