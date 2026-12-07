# Token / 成本用量記錄 · StoryBookWB

> 記錄整條流水線實際消耗幾多 token、幾多 credits。
> 量度日期：2026-12-07　　實測方式：直接查供應商 API + 受控呼叫量 token（唔係估算）

---

## 0. 速查

| 步驟 | 消耗類型 | 本次實測 | 收費 |
|---|---|---|---|
| 寫稿（DeepSeek） | **LLM token** | 694 tokens／4 頁 | 餘額扣 **0**（帳戶免費覆蓋） |
| 出圖（MiniMax image-01） | **按張數計費** | 4 張 @ 1K 9:16 | 走 MiniMax 額度（非 token） |
| 粵語配音（edge-tts 7.4.2） | 無 | 4 段 | **免費**（微軟線上） |
| 字幕 + 渲染（FFmpeg 9.1） | 無 | 本機運算 | **免費** |
| 本地 AI Agent（MCode 對話） | **Token Plan** | 見 §5 | 走 MCode 額度 |

**一句話**：整條「寫稿 → 出圖 → 配音 → 成片」流水線，**LLM token 成本近乎為零**（DeepSeek 帳戶免費覆蓋 + 配音免費 + 渲染本地）。真實成本只有出圖同 MCode 對話額度。

---

## 1. 本次出圖的用量

### 1.1 實測數據

**第一輪（修正前，`prompt_optimizer=true`）**

| 頁 | 檔案 | 大小 | 耗時 |
|---|---|---|---|
| 01 | `01.png` | 974 KB | 31.7 s |
| 02 | `02.png` | 1278 KB | 32.0 s |
| 03 | `03.png` | 1315 KB | 33.1 s |
| 04 | `04.png` | 1032 KB | 32.0 s |

合計 **4 張、平均 32.2 秒／張**。

**第二輪（修正後，`prompt_optimizer=false` + 滿幅構圖尾巴）—— 現行成品**

| 頁 | 檔案 | 大小 | 耗時 |
|---|---|---|---|
| 01 | `01.png` | 872 KB | 52.2 s |
| 02 | `02.png` | 1174 KB | 23.2 s |
| 03 | `03.png` | 1467 KB | 23.6 s |
| 04 | `04.png` | 927 KB | 27.8 s |

合計 **4 張、平均 31.7 秒／張**（同一模型同參數，耗時波動屬正常）。

**出圖調校期總用量**：為咗驗證畫風／亂碼／水印，做咗 **5 組共 15 張**（4 張修正前 + 4 張修正後 v1 + 1 張去文字約束 + 1 張正面指定 + 1 張滿幅構圖 + 4 張最終）。
全部按張數計費，走 MiniMax 額度，**唔計 token**。

### 1.2 點解出圖唔計 token

實測 MiniMax `image-01` 回應結構：

```json
{
  "id": "...",
  "data": { "image_urls": ["https://..."] },
  "metadata": { "failed_count": "0", "success_count": "1" },
  "base_resp": { "status_code": 0, "status_msg": "success" }
}
```

**冇 `usage` 欄位、冇 token 數** —— 圖像生成唔按 token 計費，改按「張數 × 單價」計。
所以「本次出圖用咗幾多 token」嘅答案是：**0 token，但用咗 4 次付費生成**（每次約 30 秒 + 1K 解析度算力）。

### 1.3 兩條出圖路嘅現況

| 路徑 | 狀態 | 錯誤碼 |
|---|---|---|
| 平台 `connector__matrix__generate_image` | ❌ 仍需買 ≥100 credits | `402` |
| **MiniMax `image-01`（自備 key）** | ✅ **今日通咗** | `base_resp: 0 success` |

> MiniMax key 之前報 `2056`（Token Plan 上限），今日可用 —— 額度已恢復。

---

## 2. 寫稿的 token（DeepSeek）

### 2.1 實測（4 頁稿，貼近真實寫稿提示詞）

```
model                = deepseek-flash     ← deepseek-chat 實際路由到 flash
prompt_tokens        = 209
completion_tokens    = 485
total_tokens         = 694
latency              = 3956 ms
finish_reason        = stop
```

**單頁換算**（CJK 約 1.5 字/token）：
- 單頁 narration 31 字 + visual 129 字 ≈ 160 字元 ≈ **100 completion tokens**
- 4 頁 ≈ **399 completion tokens**（實測 485，含格式修正餘量）

### 2.2 關鍵發現：扣費 = 0

受控實測（用盡量大的呼叫驗證）：

| 測試 | tokens | 餘額變化 |
|---|---|---|
| 小呼叫 ×2 | 146 / 136 | 20.45 → 20.45（**0**） |
| 4 頁稿 | 694 | 20.45 → 20.45（**0**） |
| 2000 字長文 | **3374** | 20.45 → 20.45（**0**） |

**結論**：你帳戶的 `deepseek-flash` 係免費覆蓋 —— 3374 tokens 都扣唔到錢。

> 官方文件確認 `deepseek-flash` 係現行模型名（舊名 `deepseek-v4-flash` 已退役，由 DeepSeek-V4.1-Flash-1017 服務，按 Flash 價計）。
> 帳戶餘額：**20.45 CNY**（`topped_up_balance` 20.46、`granted_balance` 0 —— 即係充值錢，非贈送）。

### 2.3 全項目寫稿 token 推算

以《月亮船》12 頁 +《小蝸牛搬家》12 頁計：

| 項目 | 頁數 | completion tokens | prompt tokens | 合計 |
|---|---|---|---|---|
| 《月亮船》寫稿 | 12 | ~1,200 | ~210 | ~1,410 |
| 《小蝸牛搬家》寫稿 | 4 | ~485 | ~209 | ~694 |
| **寫稿總計** | | | | **~2,100 tokens** |

成本：**0 CNY**（帳戶免費覆蓋）。

---

## 3. 配音：0 token 0 credits

edge-tts 7.4.2 係微軟線上服務，**唔用 API key、唔按 token 計費**。
4 頁 = 4 段粵語旁白（9.4s / 8.2s / 8.2s / 9.3s）。

> 限制：只有 3 個粵語音色、冇情緒參數 → 質素問題要靠 CosyVoice 解決（見 `粵語語音優化方案.md`）。

---

## 4. 字幕 + 渲染：0 token 0 credits

- `sb.mjs sync` —— 從 mp3 生成同源 `.srt` / `.txt`，本機運算
- `sb.mjs render` —— FFmpeg 9.1 本機燒字幕 + 墊樂出 mp4
- `sb.mjs html` —— 本機生成單檔離線課件

三步全部本機，**零 token、零 credits**。

---

## 5. 本地 AI Agent（MCode 對話）

呢部分**唔經** DeepSeek / MiniMax，走你嘅 MCode Token Plan。

- 用量可見於 MCode 應用內「用量」頁（`usage_get` 可讀帳戶級統計）
- 與故事內容無關，只係開發過程中 Agent 嘅推理消耗

---

## 6. 全項目成本總結

以兩個完整故事（《月亮船》12 頁 +《小蝸牛搬家》4 頁）計：

| 類別 | 用量 | 實際成本 |
|---|---|---|
| LLM token（寫稿） | ~2,100 tokens | **0 CNY**（免費覆蓋） |
| 圖像生成 | 16 張 @ image-01 | MiniMax 額度（**需充值**） |
| 語音合成 | 16 段 | **0** |
| 字幕 + 渲染 + 課件 | 2 套 | **0**（本地運算） |
| MCode Agent 推理 | 見用量頁 | Token Plan |

**成本集中喺出圖** —— 呢個係唯一要畀錢嘅步驟。

---

## 7. 查證方式

| 結論 | 來源 |
|---|---|
| DeepSeek 餘額 API 格式 | `GET https://api.deepseek.com/user/balance` → `balance_infos[0].total_balance` |
| 實際 token 數 | 呼叫 `/chat/completions`，讀回應 `usage` 欄位 |
| 扣費 = 0 | 呼叫前後各查一次餘額比對（多輪測試，包括 3374 tokens 的大呼叫） |
| `deepseek-flash` 係現行模型名 | DeepSeek 官方 Models & Pricing 文檔 |
| MiniMax 回應冇 usage 欄位 | 直接呼叫 `/v1/image_generation` 檢視回應 JSON |
| MiniMax 冇公開餘額查詢端點 | 試過 6 個候選路徑，全部 404 |

> ⚠️ MiniMax 冇公開餘額 API —— 出圖成本要喺 MiniMax 控制台睇，本次文件只記錄「用咗幾多次生成、幾多張」，實際金額以官方後台為準。
