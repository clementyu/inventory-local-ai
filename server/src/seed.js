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
    { name: '紅色十字起子', tag_uid: 'TAG-DRV-3', category:'tool', location:'1號抽屜', epc:'E28069150000401F7AB90DBB', uid:'04:11:22:33:44:55', location_epc:'E28069150000401F7AB929BB', location_uid:'04:11:22:33:44:55' },
    { name: 'IC卡讀卡機', tag_uid: 'TAG-CR-3', category:'tool', location:'2號抽屜', epc:'E28069150000401F7DB90DBB', uid:'04:11:22:33:44:56', location_epc:'E28069150000401F5AB929BB', location_uid:'04:11:22:33:44:58' },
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
