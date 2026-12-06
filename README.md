# 台灣命理與民俗擇日多引擎系統（Taiwan Fortune Engine）

> **繁體中文 · 台灣在地禮俗與官方日曆 · 多源交叉比對 · 本機離線隱私優先**

整合五大開源曆法與命理引擎的**跨平台（Windows / macOS / Linux / Synology NAS）**台灣傳統命理與民俗擇日研究工具，提供統一 CLI 與現代博物館通書風格（*Archival Almanac*）的本機私有網頁版介面。

---

## 核心特色

1. **多引擎透明交叉比對（絕不掩蓋流派衝突）**
   - 主農曆與黃曆：`6tail/lunar-javascript`（MIT）
   - 獨立古典黃曆（選用）：`OPN48/cnlunar`（MIT，依《欽定協紀辨方書》系統）
   - 獨立天文曆法（選用）：`yuangu/sxtwl`（BSD-3-Clause，C++ 壽星天文曆，驗證 24 節氣秒差）
   - 真太陽時八字：`@mingora/bazi`（MIT）
   - 紫微斗數十二宮：`SylarLong/iztro`（MIT）
   - **優雅降級（Graceful Degradation）**：即使只安裝 Node.js 套件也可開箱即用，並在輸出中明確標示是否已啟用獨立交叉驗證引擎。

2. **台灣在地化擇日模型**
   - 嚴格區分 **嫁娶迎娶 (`wedding`)**、**台灣戶政結婚登記 (`registration`)**、**納采訂盟 (`engagement`)**、**安床 (`bed`)**、**入宅搬移 (`moving`)** 與 **開市 (`opening`)**。
   - 內建 **2026–2028 台灣行政院人事行政總處官方國定假日**、連休天數估算與戶政提前 3 個辦公日預約試算。
   - 支援雙方年支／日支直沖排除、父母年支提醒、可能出生時支警示、刑害關係標示、女命行嫁大利月、月忌／三娘煞標註。
   - 內建 **十二時辰吉凶與時辰宜忌**（早子～晚子共 13 時段，含黃道黑道神煞與命主避沖檢查）。

3. **八字真太陽時與大運排盤**
   - 內建台灣 15 個主要縣市經度快選，計算真太陽時均時差修正、四柱十神、藏干、納音、胎元、命宮、身宮、五行比例與十步大運。
   - 支援生辰不確定度（`--certainty approximate --uncertainty-minutes 60`），自動並列 `±分鐘數` 相鄰時辰情境，避免盲信模糊出生時刻。

4. **紫微斗數十二宮與運限**
   - 經典 4×4 環繞式繁體十二宮排盤：呈現主星、廟旺利陷亮度、生年四化（祿權科忌）、身宮標記、輔星雜曜、博士與長生十二神、大限與指定日期流年運限。
   - 網頁版支援**點擊任一宮位自動高亮三方四正**。

5. **互動式命理顧問對話室（混合模式：離線白話引擎 ＋ 自訂 AI 串流解盤）**
   - 一鍵同步排盤（八字＋紫微自動換算時辰），搭配 **2020–2035 流年時光機滑桿** 即時聯動大限與流年四化。
   - **零設定離線模式**：內建結構化白話命理規則引擎，直接引用你的真實四柱、五行、紫微十二宮與擇日結果進行一對一問答與延伸追問。
   - **AI 深度串流模式**：於網頁「AI 模型設定」填入任意 OpenAI 相容端點（本機 Ollama、oMLX、LM Studio、CLIProxyAPI 或雲端 API Key），自動偵測可用模型並以 SSE 逐字串流連續對談（設定僅存於瀏覽器本機，或透過環境變數 `TAIWAN_FORTUNE_LLM_URL` / `TAIWAN_FORTUNE_LLM_MODEL` / `TAIWAN_FORTUNE_LLM_KEY` 預先指定）。
   - 支援紫微宮位「問命理師這一宮」、擇日結果「帶入互動解盤室」與一鍵匯出 Markdown 對話紀錄。

6. **本機離線隱私優先**
   - 預設零雲端 API、零第三方追蹤、無須 API Key；僅在主動切換至 AI 模式時才會向您指定的端點送出對話。
   - 網頁版預設僅綁定 `127.0.0.1` 且採記憶體無狀態計算，不自動將生辰資料寫入磁碟；CLI 私有紀錄於 POSIX/NAS 環境自動維持 `0700` 目錄與 `0600` 檔案權限。

---

## 快速開始

### 1. 安裝 Node.js 核心（必要，開箱即用）
```bash
git clone https://github.com/crazydb911/taiwan-fortune-engine.git
cd taiwan-fortune-engine
npm install --ignore-scripts
```

### 2. 安裝獨立交叉驗證引擎（選用，強烈建議）
```bash
pip install -r requirements.txt
```
> 若系統環境暫無法編譯 `sxtwl`（例如部分 Windows Python 3.12 MSVC 環境），可單獨執行 `pip install cnlunar` 啟用雙黃曆交叉比對。

### 3. 啟動本機網頁版 UI
```bash
npm run web
# 預設啟動於 http://127.0.0.1:3888
# 若需於區網（如 Synology NAS）供手機／電腦瀏覽：
node bin/taiwan-fortune.cjs web --host 0.0.0.0 --port 3888
```

---

## CLI 指令範例

```bash
# 查看系統與五大引擎狀態
node bin/taiwan-fortune.cjs status

# 擇日區間篩選（可讀繁中報表）
node bin/taiwan-fortune.cjs search --from 2026-12-17 --to 2027-02-05 --event wedding --natal-year 子,戌 --natal-day 午,戌 --female-year 子 --top 10 --format text --no-save

# 單日戶政結婚登記＋十二時辰分析
node bin/taiwan-fortune.cjs day --date 2027-01-12 --event registration --format text --no-save

# 單日十二時辰吉凶表
node bin/taiwan-fortune.cjs hours --date 2027-01-12 --event wedding --format text

# 八字真太陽時四柱＋大運（支援台灣縣市快選與流年）
node bin/taiwan-fortune.cjs bazi --date 2000-08-16 --time 04:30 --city taipei --gender female --target-year 2026 --format text --no-save

# 紫微斗數十二宮＋指定日期大限流年運限
node bin/taiwan-fortune.cjs ziwei --date 2000-08-16 --time-index 2 --gender female --target-date 2026-12-06 --format text --no-save

# 獨立 24 節氣天文秒差比對（需 sxtwl）
node bin/taiwan-fortune.cjs terms --year 2027

# 執行自動化驗收測試
npm test
```

---

## 學術研究與版權聲明

- 本專案僅供**台灣傳統曆法、民俗文化與開源排盤演算法交叉對照研究**，不構成任何科學預測或醫療、法律、婚姻決策依據。
- **著作權邊界**：本專案參考公開學術目錄與古籍《欽定協紀辨方書》，**並未複製、掃描或重製**《繼成堂洪潮和通書》、《蔡炳圳七政經緯通書》等受著作權保護之現代付費年度通書頁表。完整史料與開源授權索引見 [docs/RESEARCH.zh-TW.md](docs/RESEARCH.zh-TW.md) 與 [docs/reference-catalog.json](docs/reference-catalog.json)。

## License

MIT License. See [LICENSE](LICENSE).
