/**
 * Seed a few items and quantities for quick testing.
 */
require('dotenv').config();
const path = require('path');
const { initDB } = require('./db');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', '..', 'data', 'app.db');
const store = initDB(DB_PATH);

function seed() {
  const addDays = (n)=> new Date(Date.now()+n*86400000).toISOString().slice(0,10);
  const items = [
    { name: 'Screwdriver #3', tag_uid: 'TAG-DRV-3', category:'tool', location:'Green Drawer', epc:'EPC-ITEM-DRV3-001', uid:'04:A2:BC:12:34:56', location_epc:'EPC-LOC-DRWR-GREEN', location_uid:'04:11:22:33:44:55' },
    { name: 'Protoboard', tag_uid: 'TAG-PROT-1', category:'electronic', location:'Bin A' },
    { name: 'Chicken Breast', tag_uid: 'TAG-FD-CHICKEN', category:'food', location:'Fridge Top Shelf' },
  ];
  for (const it of items) {
    const item = store.upsertItemByTag(it);
    if (it.category === 'food') store.changeInventory(item.id, 4, 'in', addDays(2), 'pkg');
    else store.changeInventory(item.id, 10, 'in', null, 'pcs');
  }
  store.borrowItem('TAG-PROT-1', 'Clement', 2, addDays(7));
  console.log('Seed completed');
}
seed();
