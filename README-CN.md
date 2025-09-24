# RFID × Local AI Starter

本專案是一個「RFID/庫存管理 × 本地 LLM (Ollama) × LINE Bot」的最小實作（含 Web 儀表板與 Debug Console）。  
支援 **非 Docker** 與 **Docker** 兩種啟動方式。

---

## 功能總覽
- Express API + SQLite (`better-sqlite3`)。
- 與本地 LLM（Ollama）串接做簡易意圖解析（Regex 與 LLM 混合）。
- LINE Messaging API Webhook：`POST /line/webhook`（含健康檢查 `GET /line/_health`）。
- Web 儀表板：`http://localhost:3000`，內建 **Debug Console**（輪詢 `/api/logs`）。
- ngrok 對外公開網址（可用固定網域）以供 LINE Webhook 使用。
- ✅ **擴充的可選屬性**（皆 *optional*）：
  - 物品屬性：`epc`（RFID Tag EPC）、`uid`（NFC Tag UID）。
  - 位置屬性：`location_epc`、`location_uid`。

> 備註：資料表啟動時自動偵測與 `ALTER TABLE` 加欄位，**不破壞既有資料**。

---

## 系統需求

### 非 Docker 執行
- Node.js 20+
- 編譯工具：  
  - macOS：`xcode-select --install`  
  - Linux (Debian/Ubuntu)：`sudo apt-get install -y python3 make g++`
- Ollama（本地模型服務）：<https://ollama.ai>
- ngrok：<https://ngrok.com>（建議預留固定網域）

### Docker 執行（可選）
- Docker Desktop / Docker Engine（含 Compose v2）

---

## 快速開始（非 Docker）

> 適合本機開發與除錯。

### 1) 安裝依賴與模型
```bash
# 進入專案根目錄
cd rfid-local-ai-starter

# 安裝 Node 依賴
cd server
npm i
cd ..

# 安裝 / 使用 Ollama 並拉模型（一次）
ollama pull llama3.1:8b
# 確認服務（預設 http://localhost:11434）
curl -s http://localhost:11434/api/tags | jq
```

### 2) 設定環境變數
```bash
# 建立資料庫目錄（專案根）
mkdir -p data

# 建立 API .env
cp server/.env.sample server/.env
# 編輯 server/.env，至少確認：
# DB_PATH=../data/app.db
# OLLAMA_HOST=http://localhost:11434
# （要啟用 LINE 回覆請加入）
# LINE_CHANNEL_SECRET=...
# LINE_CHANNEL_ACCESS_TOKEN=...
```

### 3) 啟動 API
```bash
cd server
npm run dev      # 或：node src/index.js
```
- 儀表板：<http://localhost:3000>（最下方 **Debug Console** 會滾動 log）

### 4)（可選）灑入示範資料
```bash
cd server
node src/seed.js
```
或用 API 新增一筆：
```bash
curl -X POST http://localhost:3000/api/events/ingest \
  -H "Content-Type: application/json" \
  -d '{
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

### 5) 啟動 ngrok（非 Docker）
```bash
# 一次性設定 authtoken
ngrok config add-authtoken <你的-ngrok-token>

# 建議：使用固定網域（需先於 ngrok 後台保留）
ngrok http --scheme=https --domain=<你的固定網域> 3000

# 若無固定網域，可先用隨機網址測試
# ngrok http 3000
```
> Webhook URL：`https://<你的 ngrok 網域>/line/webhook`

---

## 快速開始（Docker）

### 1) 設定 `.env`
```bash
cp .env.sample .env
# 編輯 .env：
# NGROK_AUTHTOKEN=你的 token
# NGROK_DOMAIN=你預留的 ngrok 固定網域（例：yact2t-rfid.ngrok.app）

cp server/.env.sample server/.env
# 若用容器內 Ollama，保留： OLLAMA_HOST=http://ollama:11434
# 並可加入 LINE_CHANNEL_SECRET / LINE_CHANNEL_ACCESS_TOKEN
```

### 2) 啟動
```bash
docker compose up -d ollama
docker exec -it rfid_local_ai_ollama ollama pull llama3.1:8b
docker compose up -d api ngrok
```
- 儀表板：<http://localhost:3000>  
- ngrok UI：<http://localhost:4040>  
- Webhook URL：`https://<NGROK_DOMAIN>/line/webhook`

> 專案的 `ngrok` 服務用 **command** 帶入變數（Compose 會展開），避免在設定檔中 `${...}` 不展開的問題。

---

## 設定 LINE Webhook

1. LINE Developers Console → Messaging API Channel。  
2. **Use webhook**：開啟。  
3. Webhook URL 填：`https://<你的 ngrok 網域>/line/webhook`。  
4. **Verify**：Console 的驗證請求可能不帶可用的 reply token，屬正常；正式測試請在手機 1:1 對話中傳訊息。  
5. 請先將 Bot **加為好友**，push 訊息才收得到。

---

## API 速查

### 健康檢查
```bash
curl -s http://localhost:3000/api/health | jq
```

### 查詢統計
```bash
curl -s http://localhost:3000/api/stats | jq
```

### 搜尋品項（支援 name / tag_uid / location / epc / uid / location_epc / location_uid）
```bash
curl -s "http://localhost:3000/api/items?search=起子" | jq
```

### 即將到期
```bash
curl -s "http://localhost:3000/api/expiring?days=7" | jq
```

### 入/出庫/掃描（全部屬性皆 *optional*）
```bash
curl -X POST http://localhost:3000/api/events/ingest \
  -H "Content-Type: application/json" \
  -d '{
    "type":"in",                     // in | out | scan | inventory_in | inventory_out | fridge_in | fridge_out
    "tag_uid":"TAG-DRV-3",
    "name":"3號起子",
    "qty":3,
    "location":"綠色抽屜",
    "expiry_date":"2025-10-01",
    "category":"tool",
    "epc":"EPC-ITEM-DRV3-001",
    "uid":"04:A2:BC:12:34:56",
    "location_epc":"EPC-LOC-DRWR-GREEN",
    "location_uid":"04:11:22:33:44:55"
  }'
```

---

## 除錯與常見問題

### 1) `http://localhost:3000` 空白頁（非 Docker）
請確認 `server/src/index.js` 用的是：
```js
const path = require('path');
const webDir = path.resolve(__dirname, '../../web');
app.use('/', express.static(webDir));
```

### 2) LINE 回「Invalid reply token」
- 常見於：Console 的 Verify/Test、回覆超過 1 分鐘、重複使用同一 replyToken。
- 本專案已內建策略：先 `replyMessage`，若失敗或偵測到無效 token，**自動改用 `pushMessage`** 到 `userId/groupId/roomId`。
- 確保你已把 Bot **加為好友**。

### 3) LLM 沒被呼叫
- 非 Docker：`server/.env` 請設 `OLLAMA_HOST=http://localhost:11434`。
- Docker：預設 `http://ollama:11434`。
- Log 看到 `LLM call -> /api/generate` 表示有打到。
- 模型：`ollama pull llama3.1:8b`。

### 4) `better-sqlite3` 編譯失敗
- macOS：`xcode-select --install`
- Linux：`sudo apt-get install -y python3 make g++`
- 之後 `cd server && npm rebuild better-sqlite3 --build-from-source`

---

## 專案結構
```
.
├─ docker-compose.yml           # (Docker 用)
├─ .env.sample                  # ngrok 變數（Docker 用）
├─ data/                        # SQLite DB（非 Docker 時）
├─ server/
│  ├─ Dockerfile                # (Docker 用)
│  ├─ package.json
│  ├─ .env.sample               # API 環境變數樣板
│  └─ src/
│     ├─ index.js               # 入口：API + 靜態頁 + /api/logs
│     ├─ db.js                  # SQLite 存取（含 EPC/UID 擴充）
│     ├─ intent.js              # 意圖解析（Regex / Ollama）
│     ├─ linebot.js             # LINE webhook（驗簽 + push fallback）
│     ├─ logs.js                # 記憶體 log（前端 Debug Console 來源）
│     └─ seed.js                # 範例資料
└─ web/
   ├─ index.html                # 儀表板（含 Debug Console）
   ├─ styles.css
   └─ app.js
```
