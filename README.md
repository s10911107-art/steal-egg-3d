# 偷一顆蛋 3D｜獨立多人連線專案

這個資料夾是獨立專案，不會修改 NEON BLADE ARENA。

## 本機測試（需要 Node.js 18 或更新版本）

```bash
npm install
npm start
```

然後用 Chrome 開啟 `http://localhost:3000`。不要直接雙擊 `public/index.html`，也不要用 `file://` 網址；那樣瀏覽器無法連到公開多人伺服器。

## 部署到 Render

1. 將整個 `steal_egg_multiplayer` 資料夾內容放進一個**新的 GitHub repository**，不要覆蓋 NEON BLADE ARENA。
2. 在 Render 建立新的 **Web Service**，連接這個新 repository。
3. Build Command：`npm install`
4. Start Command：`npm start`
5. Runtime 選 Node。部署完成後，用 Render 提供的 `https://...onrender.com` 網址開啟遊戲。

專案已附 `render.yaml` 與 `/health` 健康檢查路徑。伺服器與網頁由同一個 Node 服務提供，HTTPS 網頁會自動使用 WSS WebSocket 連線。

## 多人功能
- 公開大廳最多 7 位玩家
- 共用蛋的刷新與偷取狀態
- 伺服器驗證偷蛋距離、速度門檻、放入基地與孵化
- 寵物收入、速度訓練與升級由伺服器同步
- 玩家金幣、速度、已孵化寵物與基地蛋存於伺服器 JSON 檔
- 斷線後遊戲會自動重試連線

## 注意
這是多人遊戲原型。Render 免費服務可能在閒置後休眠，第一次開啟可能要等伺服器喚醒。資料目前存在服務本機檔案，若主機重建可能遺失；正式長期營運應改用資料庫。