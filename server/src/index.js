/**
 * App entrypoint.
 * Important: mount LINE router (with raw body) BEFORE express.json() to preserve signature verification.
 * Serves the web dashboard and exposes APIs + /api/logs for the Debug Console.
 */
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const { initDB } = require('./db');
const { parseIntent } = require('./intent');
const { createLineRouter } = require('./linebot');
const logs = require('./logs');

const PORT = process.env.PORT || 3000;
const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', '..', 'data', 'app.db');
const OLLAMA_HOST = process.env.OLLAMA_HOST || null;

const app = express();

// Mount LINE first to keep raw body for signature verification
app.use('/line', createLineRouter({ handleUserQuery }));

// Then enable JSON for the rest of the app
app.use(express.json());
app.use(cors());

const store = initDB(DB_PATH);

// Serve static web UI (Non-Docker: resolve to project folder)
const webDir = path.resolve(__dirname, '../../web');
app.use('/', express.static(webDir));

app.get('/api/health', (req, res) => {
  res.json({ ok:true, ts:new Date().toISOString(), ollama: OLLAMA_HOST ? 'configured' : 'disabled' });
});

app.get('/api/logs', (req, res) => {
  const since = parseInt(req.query.since || '0', 10);
  res.json({ items: logs.since(since) });
});

app.get('/api/items', (req, res) => {
  const q = req.query.search || '';
  const rows = store.searchItems(q);
  logs.info('GET /api/items', { q, found: rows.length });
  res.json(rows);
});

app.get('/api/expiring', (req, res) => {
  const days = parseInt(req.query.days || '7', 10);
  const list = store.expiring(days);
  logs.info('GET /api/expiring', { days, count: list.length });
  res.json(list);
});

app.get('/api/stats', (req, res) => {
  res.json(store.stats());
});

// Unified ingest endpoint: in/out/scan (all optional EPC/UID fields allowed)
app.post('/api/events/ingest', (req, res) => {
  const {
    type,
    tag_uid,
    name,
    qty = 1,
    location = null,
    expiry_date = null,
    category = null,
    epc = null,
    uid = null,
    location_epc = null,
    location_uid = null
  } = req.body || {};

  if (!type || !tag_uid) return res.status(400).json({ error:'type and tag_uid required' });
  const item = store.upsertItemByTag({ tag_uid, name, category, location, epc, uid, location_epc, location_uid });

  if (['in','inventory_in','fridge_in'].includes(type)) {
    store.changeInventory(item.id, Math.abs(qty), null, expiry_date);
    store.recordMovement(item.id, 'in', Math.abs(qty), { expiry_date, epc, uid, location, location_epc, location_uid });
  } else if (['out','inventory_out','fridge_out'].includes(type)) {
    store.changeInventory(item.id, -Math.abs(qty));
    store.recordMovement(item.id, 'out', -Math.abs(qty), { epc, uid, location, location_epc, location_uid });
  } else if (type === 'scan') {
    store.recordMovement(item.id, 'scan', 0, { epc, uid, location, location_epc, location_uid });
  }
  logs.info('POST /api/events/ingest', { type, tag_uid, name, qty });
  res.json({ ok:true, item });
});

app.post('/api/borrow', (req, res) => {
  const { tag_uid, borrower, qty=1, due_at=null } = req.body || {};
  if (!tag_uid || !borrower) return res.status(400).json({ error:'tag_uid and borrower required' });
  try {
    const r = store.borrowItem(tag_uid, borrower, qty, due_at);
    logs.info('POST /api/borrow', { tag_uid, borrower, qty });
    res.json(r);
  } catch (e) {
    logs.error('POST /api/borrow error', { message:e.message });
    res.status(400).json({ error:e.message });
  }
});

app.post('/api/return', (req, res) => {
  const { tag_uid, qty=1 } = req.body || {};
  if (!tag_uid) return res.status(400).json({ error:'tag_uid required' });
  try {
    const r = store.returnItem(tag_uid, qty);
    logs.info('POST /api/return', { tag_uid, qty });
    res.json(r);
  } catch (e) {
    logs.error('POST /api/return error', { message:e.message });
    res.status(400).json({ error:e.message });
  }
});

// Simple intent-driven LINE reply
async function handleUserQuery(text) {
  logs.info('handleUserQuery in', { text });
  const intent = await parseIntent(text, OLLAMA_HOST);
  logs.info('handleUserQuery intent', intent);
  if (!intent) return 'Sorry, I did not catch that.';
  if (intent.intent === 'list_expiring') {
    const days = intent.days || 7;
    const list = store.expiring(days).slice(0, 20);
    if (list.length === 0) return `Nothing expiring in the next ${days} days.`;
    const msg = list.map(r => `${r.name || r.tag_uid}: ${r.quantity}${r.unit || ''}, exp ${r.expiry_date || 'N/A'}, loc ${r.location || 'N/A'}`).join('\n');
    logs.info('handleUserQuery out', { preview: msg.slice(0,120) });
    return msg;
  }
  if (intent.intent === 'check_stock') {
    const q = intent.item_name || intent.q || '';
    const list = store.searchItems(q);
    if (!list.length) return `No items matched "${q}".`;
    const best = list[0];
    const msg = `${best.name || best.tag_uid} qty ${best.quantity}, location ${best.location || 'N/A'}`;
    logs.info('handleUserQuery out', { preview: msg });
    return msg;
  }
  if (intent.intent === 'check_location') {
    const q = intent.item_name || intent.q || '';
    const list = store.searchItems(q);
    if (!list.length) return `No items matched "${q}".`;
    const best = list[0];
    const msg = `${best.name || best.tag_uid} at "${best.location || 'N/A'}"`;
    logs.info('handleUserQuery out', { preview: msg });
    return msg;
  }
  if (intent.intent === 'search') {
    const list = store.searchItems(intent.q || '');
    const msg = JSON.stringify(list.slice(0,20).map(i => ({ name:i.name, location:i.location, qty:i.quantity })), null, 2);
    logs.info('handleUserQuery out', { preview: msg.slice(0,120) });
    return msg;
  }
  return 'OK';
}

app.listen(PORT, () => {
  logs.info('API started', { port: PORT, db: DB_PATH, ollamaHost: OLLAMA_HOST || 'disabled' });
  console.log(`Static web at http://0.0.0.0:${PORT}/`);
});
