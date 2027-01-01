# LINE 官方帳號、Google AdSense 與單次解鎖變現開通指南

本專案（v4.0.0）已內建完整的 **LINE Messaging API Webhook**、**LINE LIFF 響應式前端**、**Google AdSense 合規路由（`/ads.txt`、`/privacy`、`/terms`、`/robots.txt`、`/sitemap.xml`）**，以及**單次解鎖碼＋伺服器端受控 AI 深度詳批管線**。

## 1. 環境變數設定（建議存於 NAS 私有 `.env.fortune`，權限 `0600`）

```bash
# 公開安全模式（關閉用戶自填端點防 SSRF）
TAIWAN_FORTUNE_PUBLIC=1
TAIWAN_FORTUNE_PUBLIC_URL=https://fortune.sunchiang.eu.cc

# LINE Messaging API + LIFF（於 LINE Developers 取得）
LINE_CHANNEL_SECRET=你的_Channel_Secret
LINE_CHANNEL_ACCESS_TOKEN=你的_Channel_Access_Token
LINE_LIFF_URL=https://liff.line.me/你的LIFF_ID

# Google AdSense（送審通過後填入）
ADSENSE_CLIENT_ID=ca-pub-xxxxxxxxxxxxxxxx
ADSENSE_SLOT_ID=1234567890
ADSENSE_PUB_ID=pub-xxxxxxxxxxxxxxxx

# 單次解鎖付費牆（收款頁可填 Portaly / Ko-fi / 綠界收款連結）
PAYMENT_CHECKOUT_URL=https://你的收款連結
PAYMENT_PRICE_LABEL=NT$99 單次解鎖（免訂閱）

# 伺服器端專屬深度 AI 詳批模型（例如區域網路 M5 Max oMLX，前端完全不可見、零 SSRF）
TAIWAN_FORTUNE_PREMIUM_LLM_URL=http://192.168.1.44:18083/v1
TAIWAN_FORTUNE_PREMIUM_LLM_KEY=你的_oMLX_Key
TAIWAN_FORTUNE_PREMIUM_LLM_MODEL=你的模型名稱
```

## 2. LINE Developers 快速設定（5 分鐘上線）
1. 建立 **Messaging API Channel**，開啟「Use webhook」，將 Webhook URL 設為：
   `https://fortune.sunchiang.eu.cc/api/line/webhook`
2. 關閉官方預設自動回覆訊息，開啟「回應訊息（Webhook）」。
3. 建立 **LINE Login Channel → LIFF App**（Size 選 `Full`），Endpoint URL 填：
   `https://fortune.sunchiang.eu.cc`
4. 聊天室輸入「抽一卦」「今日黃曆」即透過免費 Reply API 回覆 Flex 卡片，點按鈕無縫開啟 LIFF。

## 3. 發行單次付費解鎖碼（免訂閱、低門檻變現）
收款後（或匯入 Portaly／蝦皮／綠界自動發貨序號池），直接於 NAS 執行：
```bash
/usr/local/bin/node /volume1/homes/crazydb911/apps/bazi-engine/taiwan.js codegen --uses 1 --expires-days 30 --label "order-001"
```
查看已發行序號與剩餘次數：
```bash
/usr/local/bin/node /volume1/homes/crazydb911/apps/bazi-engine/taiwan.js codelist
```

## 4. Google AdSense 過審檢查清單
- `/privacy`、`/terms`、`/ads.txt`、`/robots.txt`、`/sitemap.xml` 均已就緒並回傳 HTTP 200。
- 全站採「台灣傳統曆法與民俗文化研究」定位，已明確標示非醫療／法律／財務建議。
- 填入 `ADSENSE_PUB_ID` 後，`/ads.txt` 會自動輸出標準 `google.com, pub-..., DIRECT, f08c47fec0942fa0`。
