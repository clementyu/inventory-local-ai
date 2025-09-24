/**
 * Simple intent parsing: try LLM (Ollama) first if configured, then regex fallback.
 */
const axios = require('axios');
const logs = require('./logs');

async function llmIntent(ollamaHost, text) {
  const prompt = `You are a function calling router. Read the user query and output ONLY a minified JSON with keys: intent, item_name(optional), days(optional), borrower(optional).
Examples:
- "我還有沒有 3 號起子？" -> {"intent":"check_stock","item_name":"3號起子"}
- "雞胸肉幾天後到期？" -> {"intent":"check_expiry","item_name":"雞胸肉"}
- "哪些東西7天內到期？" -> {"intent":"list_expiring","days":7}
- "上週借出去的萬用板在哪？" -> {"intent":"check_location","item_name":"萬用板"}
User: ${text}`;
  try {
    logs.info('LLM call -> /api/generate', { host: ollamaHost });
    const r = await axios.post(`${ollamaHost}/api/generate`, {
      model: process.env.OLLAMA_MODEL || 'llama3.1:8b',
      prompt,
      stream: false
    }, { timeout: 20000 });
    const out = r.data.response?.trim?.() || '';
    const m = out.match(/{.*}/s);
    if (m) return JSON.parse(m[0]);
  } catch (e) {
    logs.warn('LLM call failed, fallback to regex', { message: e.message });
  }
  return null;
}

function regexIntent(text) {
  if (/到期|expire/i.test(text)) {
    const m = text.match(/(\d+)[天日]/);
    const days = m ? parseInt(m[1],10) : 7;
    return { intent: 'list_expiring', days };
  }
  if (/在哪|位置|where/i.test(text)) {
    return { intent: 'check_location', item_name: text.replace(/.*(在哪|位置|where)/i,'').trim() || text };
  }
  if (/還有沒有|有沒有|庫存|stock|數量/i.test(text)) {
    return { intent: 'check_stock', item_name: text.replace(/.*(還有沒有|有沒有|庫存|stock|數量)/i,'').trim() || text };
  }
  return { intent: 'search', q: text };
}

async function parseIntent(text, ollamaHost = null) {
  if (ollamaHost) {
    const r = await llmIntent(ollamaHost, text);
    if (r) return r;
  }
  return regexIntent(text);
}

module.exports = { parseIntent };
