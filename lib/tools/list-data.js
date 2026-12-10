/**
 * list-data.js — 列出全部用户数据（只读工具）
 *
 * 这是「管理面」给模型看的入口：有哪些类数据、各有多少、多大。
 * 不读内容，只读注册表 + 目录元信息。
 *
 * @module dsh-bnnbot/tools/list-data
 */

import { defineTool } from '@deepseek-ai/dsh-tools';
import { SECTIONS, stats, listEntries } from '../data/registry.js';

const SECTION_LABEL = Object.freeze({
  kinds: '内容',
  configs: '配置',
  states: '状态',
  logs: '日志',
  caches: '缓存',
  archive: '归档',
});

/**
 * 造工具。
 *
 * @param {{paths:Record<string,string>, registry:object}} deps
 */
export function makeListDataTool(deps) {
  return defineTool({
    name: 'list_data',
    description: '列出 bot 管理的全部用户数据：有哪些类别、各有多少条、占多大。只读管理视图，不含具体内容。',
    parameters: {
      section: {
        type: 'string',
        enum: [...SECTIONS],
        description: '只看某一类；不填看全部。',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          root: { type: 'string', required: true, description: '数据根路径' },
          totalEntries: { type: 'integer', required: true },
          sections: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                key: { type: 'string', required: true },
                label: { type: 'string', required: true },
                declared: { type: 'integer', required: true, description: '注册表登记几条' },
                present: { type: 'integer', required: true, description: '磁盘上实际几条' },
                bytes: { type: 'integer', required: true },
              },
            },
          },
          kinds: {
            type: 'array',
            required: true,
            description: '内容类清单（仅当 section 为空或 kinds 时返回）',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                id: { type: 'string', required: true },
                label: { type: 'string', required: true },
                format: { type: 'string', required: true },
                scope: { type: 'string', required: true },
                writable: { type: 'string', required: true },
              },
            },
          },
        },
      },
      render: (_args, v) => {
        const rows = v.sections.map((s) => `${s.label} ${s.present}/${s.declared}`);
        return [{ type: 'text', text: `用户数据共 ${v.totalEntries} 条：` + rows.join('，') }];
      },
    },
    execute(args) {
      const only = typeof args.section === 'string' && SECTION_LABEL[args.section] ? args.section : '';
      const per = stats(deps.paths, deps.registry);
      const sections = SECTIONS
        .filter((s) => (!only || s === only) && per[s])
        .map((s) => ({
          key: s,
          label: SECTION_LABEL[s],
          declared: per[s].declared,
          present: per[s].present,
          bytes: per[s].bytes,
        }));
      const wantKinds = !only || only === 'kinds';
      const kinds = wantKinds
        ? listEntries(deps.registry)
          .filter((x) => x.section === 'kinds')
          .map((x) => ({
            id: x.id,
            label: String(x.entry.label || x.id),
            format: String(x.entry.format || ''),
            scope: String(x.entry.scope || ''),
            writable: String(x.entry.writable || ''),
          }))
        : [];
      return Promise.resolve({
        root: deps.paths.userData,
        totalEntries: listEntries(deps.registry).length,
        sections,
        kinds,
      });
    },
  });
}
