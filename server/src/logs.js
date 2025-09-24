/**
 * Tiny in-memory ring buffer logger.
 * Exposed via GET /api/logs for the Web Debug Console.
 */
const MAX_LOGS = 2000;
let nextId = 1;
const buffer = [];

/** Push a log entry and mirror it to console. */
function _push(level, msg, meta) {
  const entry = { id: nextId++, ts: new Date().toISOString(), level, msg, meta: meta || null };
  buffer.push(entry);
  if (buffer.length > MAX_LOGS) buffer.splice(0, buffer.length - MAX_LOGS);
  console.log(`[${entry.ts}] [${level}] ${msg}${meta ? ' ' + JSON.stringify(meta) : ''}`);
  return entry;
}

exports.info  = (m,meta)=>_push('INFO', m, meta);
exports.warn  = (m,meta)=>_push('WARN', m, meta);
exports.error = (m,meta)=>_push('ERROR', m, meta);

/** Return logs since id (or last 200). */
exports.since = (id=0)=> id ? buffer.filter(e=>e.id>id).slice(-200) : buffer.slice(-200);
