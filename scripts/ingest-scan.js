#!/usr/bin/env node
// Simple CLI to simulate ingest events to the local API.
const axios = require('axios');
async function main(){
  const base = process.env.API_BASE || 'http://localhost:3000';
  const [,,type, tag, name, qty='1'] = process.argv;
  if (!type || !tag) {
    console.log('Usage: ingest-scan <in|out|scan|inventory_in|inventory_out|fridge_in|fridge_out> <tag_uid> [name] [qty]');
    process.exit(1);
  }
  const body = { type, tag_uid: tag, name: name || undefined, qty: parseFloat(qty) };
  const r = await axios.post(base+'/api/events/ingest', body);
  console.log(r.data);
}
main().catch(e=>{ console.error(e.response?.data || e.message); process.exit(1); });
