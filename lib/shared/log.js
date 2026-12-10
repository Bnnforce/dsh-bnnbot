/**
 * log.js — 极简日志（不引第三方）
 *
 * 约定：日志只写 stderr / 可选文件，**不打印用户内容原文**（隐私）。
 *
 * @module dsh-bnnbot/shared/log
 */

/**
 * 创建 logger。
 *
 * @param {{debug?:boolean, prefix?:string, sink?:(line:string)=>void}} [opts]
 * @returns {{info:Function,warn:Function,error:Function,debug:Function}}
 */
export function createLogger(opts = {}) {
  const prefix = opts.prefix || '[bnnbot]';
  const sink = typeof opts.sink === 'function' ? opts.sink : (line) => console.error(line);
  const emit = (level, msg) => {
    try { sink(prefix + ' ' + level + ' ' + String(msg)); } catch { /* 日志失败不影响主流程 */ }
  };
  return {
    info: (m) => emit('INFO', m),
    warn: (m) => emit('WARN', m),
    error: (m) => emit('ERROR', m),
    debug: (m) => { if (opts.debug) emit('DEBUG', m); },
  };
}
