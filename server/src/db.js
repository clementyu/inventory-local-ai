/**
 * SQLite access layer using better-sqlite3.
 * Backward-compatible schema with optional EPC/UID columns for item and location.
 */
const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

function initDB(dbPath) {
  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const db = new Database(dbPath);

  // Base schema
  db.exec(`
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT,
      tag_uid TEXT UNIQUE,
      category TEXT,
      location TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS inventory_lots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_id INTEGER NOT NULL,
      quantity REAL DEFAULT 0,
      unit TEXT DEFAULT 'pcs',
      expiry_date DATE,
      note TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(item_id) REFERENCES items(id)
    );
    CREATE TABLE IF NOT EXISTS borrowers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE,
      contact TEXT
    );
    CREATE TABLE IF NOT EXISTS borrows (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_id INTEGER NOT NULL,
      borrower_id INTEGER NOT NULL,
      qty REAL DEFAULT 1,
      borrowed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      due_at DATETIME,
      returned_at DATETIME,
      FOREIGN KEY(item_id) REFERENCES items(id),
      FOREIGN KEY(borrower_id) REFERENCES borrowers(id)
    );
    CREATE TABLE IF NOT EXISTS movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_id INTEGER NOT NULL,
      type TEXT NOT NULL,
      qty REAL DEFAULT 0,
      meta TEXT,
      ts DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(item_id) REFERENCES items(id)
    );
    CREATE INDEX IF NOT EXISTS idx_items_tag ON items(tag_uid);
    CREATE INDEX IF NOT EXISTS idx_inv_item ON inventory_lots(item_id);
    CREATE INDEX IF NOT EXISTS idx_borrows_item ON borrows(item_id);
  `);

  // Backward-compatible column extension
  const hasColumn = (table, col) => db.prepare(`PRAGMA table_info(${table})`).all().some(r => r.name === col);
  const ensureColumn = (table, col, type) => { if (!hasColumn(table, col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`); };

  ensureColumn('items', 'epc', 'TEXT');            // Item RFID EPC
  ensureColumn('items', 'uid', 'TEXT');            // Item NFC UID
  ensureColumn('items', 'location_epc', 'TEXT');   // Location RFID EPC
  ensureColumn('items', 'location_uid', 'TEXT');   // Location NFC UID

  const touchUpdated = db.prepare('UPDATE items SET updated_at=CURRENT_TIMESTAMP WHERE id=?');

  /** Upsert by tag_uid; optional fields are only applied when provided (COALESCE). */
  function upsertItemByTag({ tag_uid, name, category, location, epc, uid, location_epc, location_uid }) {
    const sel = db.prepare('SELECT * FROM items WHERE tag_uid=?').get(tag_uid);
    if (sel) {
      const sql = `UPDATE items SET
        name=COALESCE(?, name),
        category=COALESCE(?, category),
        location=COALESCE(?, location),
        epc=COALESCE(?, epc),
        uid=COALESCE(?, uid),
        location_epc=COALESCE(?, location_epc),
        location_uid=COALESCE(?, location_uid),
        updated_at=CURRENT_TIMESTAMP
        WHERE id=?`;
      db.prepare(sql).run(name, category, location, epc, uid, location_epc, location_uid, sel.id);
      return db.prepare('SELECT * FROM items WHERE id=?').get(sel.id);
    } else {
      const ins = db.prepare(`
        INSERT INTO items (name, tag_uid, category, location, epc, uid, location_epc, location_uid)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
      const info = ins.run(name || 'Unnamed', tag_uid, category || null, location || null, epc || null, uid || null, location_epc || null, location_uid || null);
      return db.prepare('SELECT * FROM items WHERE id=?').get(info.lastInsertRowid);
    }
  }

  /** Inventory change is tracked as lots; movements table records high-level events. */
  function changeInventory(item_id, qty, note=null, expiry_date=null, unit='pcs') {
    db.prepare('INSERT INTO inventory_lots (item_id, quantity, unit, expiry_date, note) VALUES (?, ?, ?, ?, ?)')
      .run(item_id, qty, unit, expiry_date, note);
    touchUpdated.run(item_id);
  }

  /** Net available quantity = sum(lots) - open borrows. */
  function getQuantity(item_id) {
    const row = db.prepare('SELECT COALESCE(SUM(quantity),0) as total FROM inventory_lots WHERE item_id=?').get(item_id);
    const b = db.prepare('SELECT COALESCE(SUM(qty),0) as out FROM borrows WHERE item_id=? AND returned_at IS NULL').get(item_id);
    return (row.total || 0) - (b.out || 0);
  }

  /** Full-text-ish search across multiple columns including EPC/UID. */
  function searchItems(q) {
    if (!q) {
      const rows = db.prepare('SELECT * FROM items ORDER BY updated_at DESC LIMIT 200').all();
      return rows.map(r => ({...r, quantity:getQuantity(r.id)}));
    }
    const like = `%${q}%`;
    const rows = db.prepare(`
      SELECT * FROM items
      WHERE name LIKE ? OR tag_uid LIKE ? OR location LIKE ?
         OR epc LIKE ? OR uid LIKE ? OR location_epc LIKE ? OR location_uid LIKE ?
      ORDER BY updated_at DESC LIMIT 200
    `).all(like, like, like, like, like, like, like);
    return rows.map(r => ({...r, quantity:getQuantity(r.id)}));
  }

  function expiring(days=7) {
    return db.prepare(`
      SELECT i.*, l.expiry_date, l.quantity, l.unit
      FROM inventory_lots l
      JOIN items i ON i.id=l.item_id
      WHERE l.expiry_date IS NOT NULL
        AND DATE(l.expiry_date) <= DATE('now', '+'||?||' day')
      ORDER BY l.expiry_date ASC
    `).all(days);
  }

  function recordMovement(item_id, type, qty=0, meta=null) {
    db.prepare('INSERT INTO movements (item_id, type, qty, meta) VALUES (?, ?, ?, ?)')
      .run(item_id, type, qty, meta ? JSON.stringify(meta): null);
  }

  function borrowItem(tag_uid, borrowerName, qty=1, due_at=null) {
    const item = db.prepare('SELECT * FROM items WHERE tag_uid=?').get(tag_uid);
    if (!item) throw new Error('Item not found');
    const available = getQuantity(item.id);
    if (available < qty) throw new Error('Not enough quantity');
    const bsel = db.prepare('SELECT * FROM borrowers WHERE name=?').get(borrowerName);
    let borrower_id = bsel ? bsel.id : db.prepare('INSERT INTO borrowers (name) VALUES (?)').run(borrowerName).lastInsertRowid;
    db.prepare('INSERT INTO borrows (item_id, borrower_id, qty, due_at) VALUES (?, ?, ?, ?)')
      .run(item.id, borrower_id, qty, due_at);
    recordMovement(item.id, 'borrow', qty, { borrower: borrowerName, due_at });
    return { ok:true, item };
  }

  function returnItem(tag_uid, qty=1) {
    const item = db.prepare('SELECT * FROM items WHERE tag_uid=?').get(tag_uid);
    if (!item) throw new Error('Item not found');
    const open = db.prepare('SELECT * FROM borrows WHERE item_id=? AND returned_at IS NULL ORDER BY borrowed_at ASC').all(item.id);
    let remaining = qty;
    for (const row of open) {
      const use = Math.min(remaining, row.qty);
      if (use <= 0) break;
      db.prepare('UPDATE borrows SET qty=qty-? WHERE id=?').run(use, row.id);
      if ((row.qty - use) <= 0) db.prepare('UPDATE borrows SET returned_at=CURRENT_TIMESTAMP WHERE id=?').run(row.id);
      remaining -= use;
    }
    recordMovement(item.id, 'return', qty, {});
    return { ok:true, item };
  }

  function stats() {
    const itemCount = db.prepare('SELECT COUNT(*) as c FROM items').get().c;
    const borrowOpen = db.prepare('SELECT COUNT(*) as c FROM borrows WHERE returned_at IS NULL').get().c;
    const exp7 = db.prepare(`
      SELECT COUNT(*) as c FROM inventory_lots
      WHERE expiry_date IS NOT NULL
        AND DATE(expiry_date) <= DATE('now', '+7 day')
    `).get().c;
    return { itemCount, borrowOpen, expiringWithin7Days: exp7 };
  }

  return { db, upsertItemByTag, changeInventory, getQuantity, searchItems, expiring, recordMovement, borrowItem, returnItem, stats };
}

module.exports = { initDB };
