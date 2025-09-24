# RFID × Local AI Starter (English)

A minimal reference project combining **RFID/NFC inventory**, **local LLM with Ollama**, and a **LINE Messaging API bot**, plus a small **Web dashboard** and **Debug Console**.

- Works **without Docker** (Node.js directly) or with **Docker Compose**.
- Backward-compatible schema: optional EPC/UID fields for both **item** and **location**.
- LINE webhook signature verification with robust **reply -> push** fallback.
- Web dashboard at `http://localhost:3000` with live logs (polls `/api/logs`).

## Features
- Express API + SQLite (`better-sqlite3`).
- Intent parsing via regex and optionally a local LLM (Ollama).
- LINE webhook: `POST /line/webhook`, health: `GET /line/_health`.
- Optional attributes (all **optional**):
  - Item: `epc` (RFID EPC), `uid` (NFC UID)
  - Location: `location_epc`, `location_uid`

> On startup, the DB migrates **in-place** by adding missing columns (no data loss).

---

## Requirements

### Non‑Docker
- Node.js 20+
- Build tools:
  - macOS: `xcode-select --install`
  - Debian/Ubuntu: `sudo apt-get install -y python3 make g++`
- Ollama (local LLM): https://ollama.ai
- ngrok (for public webhook): https://ngrok.com

### Docker (optional)
- Docker Desktop / Engine (Compose v2)

---

## Quick Start — Non‑Docker

### 1) Install deps & model
```bash
cd server && npm i && cd ..

ollama pull llama3.1:8b
curl -s http://localhost:11434/api/tags | jq
```

### 2) Env
```bash
mkdir -p data
cp server/.env.sample server/.env
# Edit server/.env:
# DB_PATH=../data/app.db
# OLLAMA_HOST=http://localhost:11434
# (Optional for LINE)
# LINE_CHANNEL_SECRET=...
# LINE_CHANNEL_ACCESS_TOKEN=...
```

### 3) Run API
```bash
cd server
npm i
npm run dev     # or: node src/index.js
```
Open: http://localhost:3000 (Debug Console at bottom).

### 4) Seed (optional)
```bash
cd server
node src/seed.js
```
Or add an item via API:
```bash
curl -X POST http://localhost:3000/api/events/ingest   -H "Content-Type: application/json"   -d '{
    "type":"in",
    "tag_uid":"04:12:23:34:54:55",
    "name":"No.3 Screw Driver",
    "qty":5,
    "location":"Green Drawer",
    "epc":"E28069150000401F7AB90DBB",
    "uid":"04:A2:BC:12:34:56",
    "location_epc":"E28069150000401F7AB929BB",
    "location_uid":"04:11:22:33:44:55"
  }'
```


### 5) ngrok (Non‑Docker)

```bash
ngrok config add-authtoken <YOUR_TOKEN>
ngrok http --scheme=https --domain=<your-fixed-domain> 3000
# or: ngrok http 3000
```
We are using the IM service,  `Line` , in this sample code. 
Visit https://developers.line.biz/console and set up the webhook 
Webhook URL: `https://<your-domain>/line/webhook`

---

## Quick Start — Docker

### 1) Env
```bash
cp .env.sample .env
# .env:
# NGROK_AUTHTOKEN=...
# NGROK_DOMAIN=<reserved-domain>.ngrok.app

cp server/.env.sample server/.env
# Keep OLLAMA_HOST=http://ollama:11434 (in-container)
# Optionally set LINE secrets
```

### 2) Up
```bash
docker compose up -d ollama
docker exec -it rfid_local_ai_ollama ollama pull llama3.1:8b
docker compose up -d api ngrok
```
- Dashboard: http://localhost:3000
- ngrok UI:  http://localhost:4040
- Webhook:   `https://<NGROK_DOMAIN>/line/webhook`

The Compose uses an `ngrok` **command** with env var expansion (no YAML var leak).

---

## LINE Webhook Setup

1. LINE Developers Console → Messaging API Channel.
2. Enable **Use webhook**.
3. Set Webhook URL to `https://<your-domain>/line/webhook`.
4. **Verify** may not include a usable reply token (expected); please test from a real 1:1 chat on your phone.
5. You must add the bot as a **friend** to receive push messages.

---

## API Cheatsheet

Health:
```bash
curl -s http://localhost:3000/api/health | jq
```

Stats:
```bash
curl -s http://localhost:3000/api/stats | jq
```

Search (supports name/tag_uid/location/epc/uid/location_epc/location_uid):
```bash
curl -s "http://localhost:3000/api/items?search=screw" | jq
```

Expiring:
```bash
curl -s "http://localhost:3000/api/expiring?days=7" | jq
```

In/Out/Scan (all optional fields supported):
The options of `type` are  `in | out | scan | inventory_in | inventory_out | fridge_in | fridge_out`

```bash
curl -X POST http://localhost:3000/api/events/ingest   -H "Content-Type: application/json"   -d '{
    "type":"in",   
    "tag_uid":"04:12:23:34:54:55",
    "name":"No.3 Screw Driver",
    "qty":5,
    "location":"Green Drawer",
    "epc":"E28069150000401F7AB90DBB",
    "uid":"04:A2:BC:12:34:56",
    "location_epc":"E28069150000401F7AB929BB",
    "location_uid":"04:11:22:33:44:55"
  }'
```

---

## Troubleshooting

### Blank page at `http://localhost:3000` (Non‑Docker)
Ensure static path points to the project `web/` folder:
```js
const path = require('path');
const webDir = path.resolve(__dirname, '../../web');
app.use('/', express.static(webDir));
```

### LINE “Invalid reply token”
- Happens with Console Verify/Test, >1 min processing, or reusing the same token.
- This project: tries `replyMessage` first; on failure or invalid token, **falls back to `pushMessage`** (userId/groupId/roomId).
- Ensure you added the bot as a friend.

### LLM not called
- Non‑Docker: `server/.env` should set `OLLAMA_HOST=http://localhost:11434`.
- Docker: default `http://ollama:11434`.
- Look for `LLM call -> /api/generate` in logs.
- Pull model: `ollama pull llama3.1:8b`.

### `better-sqlite3` build errors
- macOS: `xcode-select --install`
- Linux: `sudo apt-get install -y python3 make g++`
- Then: `cd server && npm rebuild better-sqlite3 --build-from-source`

---

## Layout
```
.
├─ docker-compose.yml
├─ .env.sample
├─ data/
├─ server/
│  ├─ Dockerfile
│  ├─ package.json
│  ├─ .env.sample
│  └─ src/
│     ├─ index.js        # Entry; mounts LINE first, then JSON; serves web; APIs
│     ├─ db.js           # SQLite access (+ optional EPC/UID columns; auto-migrate)
│     ├─ intent.js       # Regex + LLM intent; logs LLM calls
│     ├─ linebot.js      # Webhook with signature verify and reply->push fallback
│     ├─ logs.js         # In‑memory ring buffer; surfaced via /api/logs
│     └─ seed.js         # Example data
└─ web/
   ├─ index.html         # Dashboard + Debug Console
   ├─ styles.css
   └─ app.js
```
