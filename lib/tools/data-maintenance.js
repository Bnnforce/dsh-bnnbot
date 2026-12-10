/**
 * data-maintenance.js — 数据维护（写工具，仅主人）
 *
 * 默认 dry-run；传 apply=true 才真把过期文件移到 archive/trash/。
 * 权限不走 registry 的 writable（这是跨条目的运维动作），直接用 ownerIds 判定。
 *
 * @module dsh-bnnbot/tools/data-maintenance
 */

import { defineTool } from '@deepseek-ai/dsh-tools';
import { scan, cleanup } from '../data/maintenance.js';
import { assertId } from '../shared/valid.js';

/**
 * 造工具。
 *
 * @param {{paths:object, registry:object, config?:object}} deps
 */
export function makeDataMaintenanceTool(deps) {
  return defineTool({
    name: 'data_maintenance',
    description: '数据维护：按注册表的 retentionDays 找出/清理过期日志与缓存。默认只看不动（dry-run），apply=true 才把过期文件移到归档（可恢复）。仅主人可用。',
    parameters: {
      requested_by: { type: 'string', required: true, description: '发起人 openid（必须在 ownerIds 里）。' },
      apply: { type: 'boolean', description: 'true = 真清理（移到 archive/trash）；不填=只看。' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          applied: { type: 'boolean', description: '是否真的动了文件' },
          scanned: { type: 'integer', description: '扫描的文件数' },
          totalBytes: { type: 'integer', description: '这些文件总大小' },
          expiredFiles: { type: 'integer', description: '过期文件数' },
          expiredBytes: { type: 'integer', description: '过期文件总大小' },
          moved: { type: 'integer', description: '已移动的文件数' },
          movedBytes: { type: 'integer' },
          trashDir: { type: 'string', description: '移到哪个归档目录' },
          items: {
            type: 'array',
            description: '有过期文件的条目',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                section: { type: 'string', required: true },
                id: { type: 'string', required: true },
                days: { type: 'integer', required: true },
                files: { type: 'integer', required: true },
                bytes: { type: 'integer', required: true },
                expired: { type: 'integer', required: true },
                expiredBytes: { type: 'integer', required: true },
              },
            },
          },
          error: { type: 'string' },
        },
      },
      render: (_a, v) => {
        if (!v.ok && v.error) return [{ type: 'text', text: '维护失败：' + v.error }];
        const head = v.applied
          ? '已清理：移动 ' + v.moved + ' 个文件（' + Math.round(v.movedBytes / 1024) + 'K）到归档'
          : '扫描 ' + v.scanned + ' 个文件，过期 ' + v.expiredFiles + ' 个（' + Math.round(v.expiredBytes / 1024) + 'K）';
        const body = v.items.length ? '｜' + v.items.map((x) => x.section + '.' + x.id + ' ' + x.expired).join('、') : '';
        return [{ type: 'text', text: head + body }];
      },
    },
    execute(args) {
      const requester = assertId(args.requested_by, 'requested_by');
      const owners = (deps.config && Array.isArray(deps.config.ownerIds)) ? deps.config.ownerIds : [];
      if (!owners.includes(requester)) {
        return Promise.resolve({ ok: false, applied: false, scanned: 0, totalBytes: 0, expiredFiles: 0, expiredBytes: 0, moved: 0, movedBytes: 0, trashDir: '', items: [], error: '只有主人能做数据维护' });
      }

      if (args.apply !== true) {
        const p = scan(deps);
        return Promise.resolve({
          ok: true, applied: false, scanned: p.scanned, totalBytes: p.totalBytes,
          expiredFiles: p.expiredFiles, expiredBytes: p.expiredBytes,
          moved: 0, movedBytes: 0, trashDir: '',
          items: p.items.filter((r) => r.expired > 0).map((r) => ({
            section: r.section, id: r.id, days: r.days, files: r.files, bytes: r.bytes,
            expired: r.expired, expiredBytes: r.expiredBytes,
          })),
        });
      }

      const plan = scan(deps);
      const r = cleanup(deps, { apply: true });
      return Promise.resolve({
        ok: r.ok, applied: true,
        scanned: plan.scanned, totalBytes: plan.totalBytes,
        expiredFiles: plan.expiredFiles, expiredBytes: plan.expiredBytes,
        moved: r.moved, movedBytes: r.movedBytes, trashDir: r.trashDir,
        items: r.items.map((x) => ({
          section: x.section, id: x.id, days: x.days, files: x.files, bytes: x.bytes,
          expired: x.expired, expiredBytes: x.expiredBytes,
        })),
        ...(r.errors.length ? { error: r.errors.slice(0, 3).join('; ') } : {}),
      });
    },
  });
}
