/**
 * llm/index.js — 宿主 LLM 调用（唯一实现）
 *
 * 插件通过 inject 拿到 `llm` 服务（DSH 的 dsh-llm），这里统一处理：
 *   · 选路由：先问服务（listProviders/listModels），失败回落 state/model-default.json
 *   · 组消息：system + 单条 user（与旧实现一致）
 *   · 收流：**排除 reasoning / tool-call delta**，只拼正文
 *   · 超时：超时返回失败，不挂住任务
 *   · 失败一律返回结构化结果，不抛
 *
 * 所有生成类（群史/日记/生活流/小传/回忆录）都必须走这里，不许各写一份。
 *
 * @module dsh-bnnbot/llm
 */

import { fileEntryOf } from '../data/registry.js';
import { readJson } from '../data/io/read.js';

/** 默认超时（毫秒）。 */
export const DEFAULT_TIMEOUT_MS = 20_000;
/** 默认 maxTokens。 */
export const DEFAULT_MAX_TOKENS = 400;

/**
 * 取 llm 服务（没注入时返回 null）。
 *
 * @param {{ctx?:object}} deps
 * @returns {object|null}
 */
export function llmOf(deps) {
  try {
    const ctx = deps && deps.ctx;
    if (!ctx || typeof ctx.get !== 'function') return null;
    const llm = ctx.get('llm');
    return llm && typeof llm.stream === 'function' ? llm : null;
  } catch {
    return null;
  }
}

/**
 * 从 state/model-default.json 读兜底路由（注册表 `states.modelDefault`）。
 *
 * @param {{paths:object, registry:object}} deps
 * @returns {{provider:string, model:string}|null}
 */
export function routeFromConfig(deps) {
  try {
    const { read } = fileEntryOf(deps, 'states', 'modelDefault');
    if (!read) return null;
    const cfg = readJson(read, null);
    if (!cfg || cfg.enabled === false) return null;
    const provider = String(cfg.provider || '').trim();
    const model = String(cfg.model || '').trim();
    if (!provider || !model) return null;
    return { provider, model };
  } catch {
    return null;
  }
}

/**
 * 选路由：先问服务，再回落配置文件。
 *
 * @param {object} llm
 * @param {{paths:object, registry:object}} deps
 * @returns {Promise<{provider:string, model:string}|null>}
 */
export async function resolveRoute(llm, deps) {
  try {
    const providers = typeof llm.listProviders === 'function' ? await llm.listProviders() : null;
    const list = Array.isArray(providers) ? providers : [];
    for (const p of list) {
      const provider = String(p?.id || p?.provider || '').trim();
      if (!provider) continue;
      const models = typeof llm.listModels === 'function' ? await llm.listModels(provider) : null;
      const arr = Array.isArray(models) ? models : [];
      for (const m of arr) {
        const model = String(m?.id || m?.model || '').trim();
        if (model) return { provider, model };
      }
    }
  } catch { /* 服务查询失败就走配置 */ }
  return routeFromConfig(deps);
}

/**
 * 收流成文本：只取正文，排除思考与工具片段。
 *
 * @param {AsyncIterable|Iterable} stream
 * @returns {Promise<string>}
 */
export async function collectText(stream) {
  let out = '';
  for await (const chunk of stream) {
    if (typeof chunk === 'string') { out += chunk; continue; }
    if (!chunk || typeof chunk !== 'object') continue;
    const t = String(chunk.type || '');
    if (t === 'reasoning-delta' || t === 'reasoning') continue;
    if (t === 'tool-call' || t === 'tool-call-delta') continue;
    if (typeof chunk.text === 'string') { out += chunk.text; continue; }
    if (typeof chunk.delta === 'string') { out += chunk.delta; continue; }
    if (chunk.delta && typeof chunk.delta.text === 'string') { out += chunk.delta.text; continue; }
  }
  return out;
}

/**
 * 带超时的收流（超时不取消流，由 GC 处理）。
 *
 * @param {AsyncIterable|Iterable} stream
 * @param {number} ms
 * @returns {Promise<string|null>}
 */
export async function collectTextWithTimeout(stream, ms) {
  let timer;
  try {
    return await Promise.race([
      collectText(stream),
      new Promise((resolve) => { timer = setTimeout(() => resolve(null), Math.max(1, Number(ms) || DEFAULT_TIMEOUT_MS)); }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * 调一次大模型，拿一段正文。
 *
 * @param {{paths:object, registry:object, ctx?:object}} deps
 * @param {{system?:string, prompt:string, maxTokens?:number, timeoutMs?:number, tag?:string}} p
 * @returns {Promise<{ok:boolean, text?:string, error?:string}>}
 */
export async function callText(deps, p = {}) {
  const llm = llmOf(deps);
  if (!llm) return { ok: false, error: '没有 llm 服务（插件未 inject llm 或 ds-llm 未启用）' };
  const route = await resolveRoute(llm, deps);
  if (!route) return { ok: false, error: '没有可用模型路由' };

  const timeoutMs = Number(p.timeoutMs) > 0 ? Number(p.timeoutMs) : DEFAULT_TIMEOUT_MS;
  const maxTokens = Number(p.maxTokens) > 0 ? Number(p.maxTokens) : DEFAULT_MAX_TOKENS;
  try {
    const stream = llm.stream({
      provider: route.provider,
      model: route.model,
      system: String(p.system || ''),
      messages: [{
        id: 'bnnbot-' + String(p.tag || 'gen') + '-' + Date.now(),
        role: 'user',
        content: [{ type: 'text', text: String(p.prompt || '') }],
        source: { kind: 'plugin:bnnbot-' + String(p.tag || 'gen') },
      }],
      maxTokens,
    });
    const text = await collectTextWithTimeout(stream, timeoutMs);
    if (text === null) return { ok: false, error: '超时（' + timeoutMs + 'ms）' };
    const trimmed = String(text).trim();
    if (!trimmed) return { ok: false, error: '模型返回空' };
    return { ok: true, text: trimmed };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
