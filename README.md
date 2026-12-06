# StoryBookWB · 繪本工作台

做兒童繪本的**一條龍工作台**：出故事稿 → 出畫面 → 出粵語配音 → 燒字幕 → 變成影片。

同一個故事可以出**粵語版**同**國語版**。預設係粵語（香港聲線、繁體字、口語用字）。

---

## 呢個倉庫有咩

```
StoryBookWB/
├─ workbench/                    ← 網頁工作台（老師用嘅介面）
├─ plugin-storybook-studio/      ← MCode 插件（寫稿接單員，自動幫你寫稿）
├─ storybook-kit技能包_.../      ← 舊版技能包（渲染/配音工具）
├─ 繪本工作台原型-M0.html        ← 介面原型（純網頁，開個檔就睇到）
├─ 繪本工作台原型 M1.4 ...        ← 最新介面原型
└─ 月亮船.html / 小蝸牛搬家.../   ← 已經做出來嘅成品範例
```

**兩樣嘢要分清楚：**

| | 做咩 | 幾時用 |
|---|---|---|
| `workbench/` | 網頁介面 + 後端，俾老師睇稿、改稿、睇門禁 | 日常操作 |
| `plugin-storybook-studio/` | MCode 插件。網頁按「寫稿」之後，佢自動接單寫稿 | 想全自動搵人接單 |

**寫稿而家走 sidecar 直接出稿**（唔使插件接單）：`.sb-llm-key` → sidecar 讀入 `SB_LLM_API_KEY` → 網頁按「寫稿」就直接叫 LLM 出稿、落盤、跑門禁。
插件接單嗰條路仍然喺度（冇 key 時會自動跌返入隊），但係主線唔靠佢。

---

## 快速開始（Windows）

### 一鍵開工

```
workbench\scripts\start-production.cmd
```

雙擊就得。佢會自動：關咗舊 server → 裝依賴 → 砌好網頁 → 起服務 → 開瀏覽器。

**開完之後用 http://127.0.0.1:5178**

### 手動開（想改程式碼時）

```powershell
cd workbench
npm install
npm run build          # 砌網頁到 dist\
node .\sidecar\server.mjs
```

### 開發模式（改完即時見到）

```powershell
cd workbench
npm run dev            # vite 開發伺服器，開 http://127.0.0.1:5173
node .\sidecar\server.mjs
```

---

## 埠頭速記

| 埠 | 係咩 | 要唔要自己開 |
|---|---|---|
| **5178** | **正式網頁**（後端 + 砌好嘅前端） | ✅ 日常用呢個 |
| 5173 | vite 開發版（有熱更新） | 開發先用 |
| 5179 | MCP server（寫稿隊列） | 唔使，sidecar 自己起 |

> 撞到 `EADDRINUSE 5178` = 已經有一個在跑。直接用佢就得，唔使再起。
> 想換新版：先 `start-production.cmd`（佢會幫你關舊 process）。

---

## 兩把密鑰（唔好 commit）

出稿同出圖要用 API key。**佢哋唔喺 repo 入面**，淨係喺環境變數同瀏覽器 localStorage：

| 環境變數 | 用途 | 對應檔案 |
|---|---|---|
| `SB_LLM_API_KEY` | 寫稿用（任何 OpenAI 相容 API，預設 DeepSeek `deepseek-flash`） | `.sb-llm-key` |
| `SB_IMAGE_API_KEY` | 出圖 + 出粵語配音用（MiniMax `image-01` / `speech-02-hd`） | `.sb-image-key` |

**最方便：直接寫檔案，唔使設環境變數。**

```powershell
# 寫稿用嘅 key（一行）
'sk-xxxxxxxx' | Set-Content -Encoding UTF8 -NoNewline D:\AI\@project\StoryBookWB\.sb-llm-key

# 出圖／粵語配音用嘅 key（一行）
'sk-cp-xxxxxxxx' | Set-Content -Encoding UTF8 -NoNewline D:\AI\@project\StoryBookWB\.sb-image-key
```

兩個檔案可以放喺**倉庫根目錄**或 **`workbench/` 入面** —— `start-production.cmd` 兩處都會搵。
啟動腳本會自動讀取，設成 `SB_LLM_API_KEY` / `SB_IMAGE_API_KEY`（後者同時設 `MINIMAX_API_KEY`）。

`.gitignore` 已經擋住 `.sb-llm-key` / `.sb-image-key` / `*.key` / `.env` / `credentials.json` / `.npmrc`。
提交前可以跑一次自檢：

```powershell
node workbench\tools\check-secrets.mjs .
```

### 現時各步驟嘅狀態

| 步驟 | 狀態 | 備註 |
|---|---|---|
| 寫稿 | ✅ 通 | DeepSeek `deepseek-flash`，4–5 頁約 10 秒 |
| 出粵語配音 | ✅ 通 | edge-tts（粵語 3 音色），需 7.1+ 版本 |
| 字幕 | ✅ 通 | `sb.mjs sync` 生成同源 `.srt` / `.txt` |
| 門禁 | ✅ 通 | manifest / visual / audio / wording 全部過 |
| **出圖** | ⚠️ **受阻** | 平台生圖要買 credits（402）；MiniMax 要 Token Plan 額度（2056） |

出圖係唯一未通嘅一環 —— 兩條付費路都撞額度牆。本機冇裝本地生圖模型（FLUX 要 ~15GB，磁碟剩餘空間唔夠）。
解決方法：① 平台買 ≥100 credits；② MiniMax 充值；③ 裝本地 FLUX（要先騰出磁碟空間）。

---

## 裝插件（寫稿接單員）

裝完之後，網頁按「寫稿」就會自動入隊，插件接單寫稿、落盤、跑門禁，頁面自動刷新。

1. 解壓 `plugin-storybook-studio.zip`
2. 抄去 `~/.minimax/plugins/storybook-studio/`
3. MCode 插件管理 → 重新載入

**睇下接唔接得到單：**

```powershell
cd plugin-storybook-studio
node tools\check-queue.mjs
```

會印四段：磁碟上搵到嘅資料目錄 → sidecar 狀態 → 插件解析到嘅隊列目錄 → 接單器日誌。最下面會話「一致」就 OK。

---

## 規矩（唔好打破）

1. **只有一個事實源**：文案只寫喺 `pages.json` 嘅 `pages[]`。其他全部由佢衍生。
2. **同號配對**：第 N 頁嘅畫面/音頻/字幕一定要同號（`01.png` / `01.mp3` / `01.srt`）。
3. **唔准用程式改圖**：畫面唔靚就改提示詞重出。
4. **門禁唔過就唔可以交貨**：`check` 有 FAIL 就唔算完成。
5. **語言即產品**：粵語稿要繁體 + 粵語用字（唔 咗 嘅 佢 睇 食），唔可以淨係用繁體字形。

---

## 資料夾說明

### `workbench/`

```
├─ src/              React + TypeScript 前端（六步導航：寫稿/分鏡/出圖/配音/門禁/匯出）
├─ sidecar/server.mjs 本機後端（淨係用 Node 內置 http，零 npm 依賴）
├─ tools/            doctor.mjs（體檢）、mcp-cli.mjs、tts-minimax.mjs（MiniMax 配音）
├─ adapters/         出圖後端（MiniMax / OpenAI 相容）
├─ scripts/          start-production.cmd / .ps1（一鍵開工）
└─ mock/spec.json    真 CLI 唔喺度時嘅後備規格
```

### `plugin-storybook-studio/`

```
├─ hooks/register.tsx    接單器：每 30 秒查隊列 → 有單就派子 Agent 寫稿
├─ skills/storybook-studio/  寫稿規範 + 門禁 CLI（sb.mjs）
├─ tools/check-queue.mjs    接單診斷工具
└─ storybook-studio.mcp.json  MCP server 設定（11 個工具）
```

---

## 自己做埋嗰啲

- **改寫稿規則** → `plugin-storybook-studio/skills/storybook-studio/references/craft.md`
- **改介面** → `workbench/src/`，砌完 `npm run build`
- **改簡體字表** → `plugin-storybook-studio/skills/storybook-studio/scripts/tools/gen-simp-table.py`
  （要 `pip install opencc-python-reimplemented`，表係生成物，唔好手改）

---

## 文字編碼提醒（Windows 專用）

中文 Windows 嘅 `cmd.exe` 會用 GBK 解讀 `.cmd` 檔，所以：

- **`.cmd` 一律淨係寫英文**（純 ASCII）
- **`.ps1` 一律存 UTF-8 with BOM**

唔照做嘅話，中文註釋會變亂碼，cmd 會當佢係指令執行，然後滿屏 `is not recognized`。

---

## 授權

源碼可自由取用。`storybook-kit` 內嘅 BGM 見 `assets/bgm/CREDITS.md`。
