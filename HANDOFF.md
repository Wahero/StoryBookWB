# HANDOFF · 绘本工作台（storybook-studio）

> 这份是**云端沙箱**做出来的全部成果的交接文档。带到本地会话（或新会话）照着做即可继续。
> 最后更新：2026-12-06 21:40（本地接手后修订：见 §3.2「本地接手后的变化」）

---

## 0. 一句话现状

已建成一套「一行提示词 → LLM 写稿 → 出图 → 配音 → 成片 + 离线课件」的粤语有声绘本流水线：
技能包（CLI + MCP server）+ 本机网页工作台（前端 + sidecar + 写稿队列）+ MCode 插件（接单员）。
**已产出第一本完整成片《月亮船》**（12 页 · 115.2 秒 · 门禁 PASS 零问题）。
云端阶段剩下的主要是**体验打磨**与**本机落地**（见 §4 待办）。

---

## 1. 系统全貌

### 1.1 组件与路径

| 组件 | 路径（云端；本地对应你自己的目录） | 作用 |
|---|---|---|
| 技能包 | /workspace/.skills/storybook-studio/ | 核心流水线 CLI（唯一事实源 pages.json）+ MCP server |
| 工作台 | /workspace/output/workbench/ | 网页前端（Vite+React+TS）+ sidecar（零依赖 REST/SSE）+ 适配器 + 启动脚本 |
| 插件（已弃用） | /workspace/output/plugin-storybook-studio/ | MCode 插件：写稿接单员。**2026-12-06 起不走这条路**，封装置于 OLD-FILE/（不入库） |
| 原型 | /workspace/output/prototype/ | **已冻结**（初期界面确认存档） |
| 交付包 | /workspace/output/*.zip | 技能包 / 工作台 / 插件 / 原型 / 成片 / 讲稿包 |
| 文档 | /workspace/output/*.md | PRD、开发计划、交接文档、Windows 指引、选项目录 |

### 1.2 架构（关键设计原则）

        浏览器（工作台网页 / 或公开原型）
              │  REST + SSE（127.0.0.1:5178 sidecar）
              ▼
        sidecar（Node 零依赖，本机）
              │  ├─ MCP client（stdio/http）→ MCP server（sb.mjs serve --mcp）
              │  ├─ 写稿队列（jobs 目录，JSON 文件）
              │  └─ 静态伺服 dist/（构建版前端，一个进程一个网址）
              ▼
        sb.mjs（唯一实现：prompts / check / tts / sync / render / html / images）
              ▼
        pages.json（唯一事实源）→ NN.png / NN.mp3 / NN.srt → 成片 mp4 + 课件 html

**不可动摇的原则**（继续做时请守住）：

1. 渲染只有一份实现（sb.mjs）；门禁只有一份实现（check --json）；选项单一来源（spec --json）。
2. 事实源永远是 <JOBDIR>/pages.json；所有产物（画面/音频/字幕/成片）都是派生物。
3. 不许代码修图/占位图当交付物；门禁 FAIL 不许交付；后端额度与错误原样转达。
4. 粤语稿必须繁体 + 粤语词；字幕默认不带拼音注音；国语稿 --ruby 才带。
5. 铁律：写稿规范（每页 ≤42 字、每句 ≤28 字 @5-6 岁、角色外貌逐页逐字复述、禁指代词与抽象词、每 3–4 页记忆点与提问、结尾亲子互动）。

### 1.3 关键数字（别再重新推导）

| 项 | 数值 |
|---|---|
| 简体专用字表 | **2483**（会报警）；剔除 113 个「一简对多繁」；国语词 47 条 |
| 年龄档句长/每页字数 | 5-6 岁：句 ≤28、页 ≤42；规模控制 4–40 页 / 8–120 字 |
| 写稿速度 | DeepSeek deepseek-flash：8.7–10 秒出 4–5 页（含落盘+门禁） |
| 出图速度 | MiniMax image-01：约 30 秒/张，1280×720，比例零偏差 |
| 配音 | edge-tts（需 Python）或 MiniMax TTS（无需 Python）；粤语 3 音色 |
| 队列 | 写稿队列 = jobs 目录 JSON；插件扩展 30 秒轮询；网页 2.5 秒轮询 |
| 端口 | 5173 = vite 开发版｜5178 = sidecar（后端 + 构建版网页）｜5179 = MCP server |
| 自检 | doctor 全绿 / sidecar 29/29 / 前端冒烟 28/28 / 队列闭环 9/9 / 原型 7 套全绿 |

---

## 2. 已完成（都已实测）

### 2.1 技能包 storybook-studio

- **CLI** scripts/sb.mjs，14+ 子命令：init prompts check tts sync render html spec doctor bgm images catalog template batch serve --mcp
- **代码结构**：scripts/lib/{util,options,rules,catalog-io,effective,catalog,args,production,mcp}.mjs，依赖链直线，无环
- **JSON 输出**：spec --json（合并后生效清单）、check --json、bgm --json、images --json、spec wording --json（规则表）
- **MCP server**：sb.mjs serve --mcp（stdio 默认 / --http <port>），10 个工具：
  sb_draft_create / sb_draft_jobs / sb_draft_claim / sb_draft_submit / sb_draft_fail / sb_pages / sb_check / sb_spec / sb_wording / sb_project_list
  - 交稿时调子进程 sb.mjs check --json（**门禁只有一份实现**）
  - 队列目录定位顺序：SB_JOBS_DIR → 探测本机 sidecar /jobs 回传的 jobsDir → 从技能目录向上找 .workbench-data → ~/.storybook-studio
- **规则表是生成物**：scripts/tools/gen-simp-table.py（需 pip install opencc-python-reimplemented）
  原理：对全部 CJK 做 简→繁 转换，字形变了即简体专用字；再剔除「繁体本来就这么写」（游 in 上游、着 in 着急）与「一简对多繁」（发 in 头发→頭髮）
- **Windows 可移植性**：python 探测加 python / py -3；edge-tts 脚本目录加 Scripts\；字体查 %WINDIR%\Fonts（msjh.ttc → 微软正黑体）

### 2.2 工作台 workbench

- **前端**：七步（设置/分镜/画面/声音/门禁/导出/批量与模板）
  - 分镜页：**「一行提示词 → 写稿」栏**（起稿/续写 + 页数），写完自动 reloadPages() 刷新分镜
  - 分镜页提示块：**两栏各管一样**（旁白→配音字幕 / visual→画面）+ 改动成本表
  - 写稿通道设置：**全机一份**（localStorage sb-workbench:provider，旧按项目存的 key 自动迁移）
  - 队列态提示：需装接单员插件或助手在线；页面 2.5 秒轮询任务状态
- **sidecar**（127.0.0.1:5178，零依赖）
  - 自动拉起 MCP server（SB_MCP_PORT 默认 5179，SB_MCP_URL 可指外部）
  - /jobs、/jobs/:id、/jobs/:id/cancel、/activity（页面心跳）、POST /project/:dir/write（写稿 + 自动重试最多 3 次）
  - POST /project/:dir/drafts 选「平台 API」但无凭据时**自动转队列**（不再报「没填 Base URL」）
  - 静态伺服 dist/（一个进程一个网址）；Access-Control-Allow-Private-Network: true（Chrome PNA，公网页面访问本机必需）
  - 端口占用给友好提示（不再 EADDRINUSE 扑街）
- **适配器**（契约一致：读参数文件 → 落盘 {out}）
  - adapters/platform-image.mjs（平台，需 100 credits 购买额度）
  - adapters/minimax-image.mjs（image-01；JPEG → ffmpeg 转真 PNG）
  - adapters/openai-image.mjs（OpenAI 兼容，支持 SB_IMAGE_BODY_TEMPLATE 自定义请求体）
  - adapters/minimax-tts.mjs（MiniMax 粤语 TTS，6 条粤语声线）
- **工具**：tools/mcp-cli.mjs（命令行调 MCP）、tools/doctor.mjs（免路径体检）、tools/check-secrets.mjs（提交前密钥自检）、tools/tts-minimax.mjs（无 Python 出粤语配音）
- **脚本**：scripts/start-production.cmd/.ps1（一键：关旧进程→装依赖→构建→起服务→开浏览器）、scripts/start-workbench.cmd/.ps1、scripts/{verify,smoke,smoke-queue}.mjs
- **门禁报告**：六类（manifest/story/visual/image/audio/wording），每条带页码，界面有「定位第 N 页 / 去修」

### 2.3 写稿通道（插件已弃用，改为 sidecar 直连）

- **现行主线**：网页按「写稿」→ sidecar 直接调 LLM（读 `.sb-llm-key` → `SB_LLM_API_KEY`）→ 落盘 `pages.json` → 跑 `check` 门禁 → 页面自动刷新。**不经插件。**
- **技能包已独立成 `skills/storybook-studio/`**（`sb.mjs` + `scripts/lib/` + `references/` + `scripts/bgm/`），是整条流水线的唯一实作；sidecar `cli-path.mjs` 候选清单会自动发现它（`<repo>/skills/storybook-studio/scripts/sb.mjs`）。
- **插件封装的去留**：2026-12-06 决定不走插件接单路线 → `plugin-storybook-studio/` 整棵从仓库移除（历史里仍查得到，副本在 `OLD-FILE/`，该目录不入版本库）。
- 仍可用但非主线：`sb.mjs serve --mcp`（11 个工具，stdio 或 `--http 5179`），供助手/外部 MCP client 调同一套流水线。
- 原 `tools/check-queue.mjs`（插件接单诊断）随插件一并归档；查技能包路径改用 `workbench/tools/doctor.mjs --where`。

### 2.4 产出物

| 产物 | 内容 |
|---|---|
| **《月亮船》成片** | 12 页粤语 · 115.2 秒 · 1280×720 · 句级字幕 · 垫乐 gentle · 门禁 PASS 零问题 · 月亮船-成片.zip（mp4 + 离线课件 html + 讲稿 + 12 段配音 + 提示词 + 交付说明） |
| 《小蝸牛搬家》 | 12 页稿 + 12 段真 edge-tts 粤语配音，**未出图**（等额度或走 MiniMax） |
| 选项目录文档 | 选项目录-README.md / 选项目录-导入指引.md / catalog-examples/ |
| 文档 | PRD_绘本工作台前端_v1.md/.docx（§16 写稿通道 v2、§17 原型冻结）、开发计划_绘本工作台.md（WP-9 正式网页主线）、绘本工作台-进度与待办-2026-12-06.md（v3） |

---

## 3. 用户环境事实（本地会话直接用）

- **Windows 11 + Chrome 154.0.8037.98**（MCode 用 Chrome 扩展 → 本机 Runtime；localhost 页面官方建议用 MCode 内置浏览器）
- **目录布局**：
  - 工作台：D:\AI\@project\StoryBookWB\workbench\（内含 package.json / vite.config.ts / sidecar\ / scripts\）
  - 技能包：D:\AI\@project\StoryBookWB\skills\storybook-studio\（插件已弃用，原封装置于 OLD-FILE\plugin-storybook-studio\）
  - 工作台数据目录：D:\AI\@project\StoryBookWB\workbench\.workbench-data\{jobs,projects}
- **两把自备 key**（云端已存 secret；本地只写在 .sb-llm-key）
  - DeepSeek（deepseek-flash）→ **写稿**（base https://api.deepseek.com/v1）
  - MiniMax（image-01）→ **出图**（https://api.minimax.chat/v1/image_generation）；同 key 亦可做粤语 TTS（/v1/t2a_v2）
- **平台额度仍未开通**：平台生图返 402（需 ≥100 credits **购买额度**；签到免费额度不可用于生图）→ 出图改用自备 MiniMax key
- **插件扩展已弃用**（2026-12-06 决定不走插件路线）：日志/扩展那套（每 30 秒查队列、派子 Agent）连同插件封装一并归档到 `OLD-FILE/`，仓库只留 `skills/storybook-studio/` 技能包。**主线改用 .sb-llm-key 路线，不依赖插件。**

### 3.2 本地接手后的变化（2026-12-06 19:00–21:40，本地会话修订）

云端 §3 描述的是**云端沙箱**的事实。本地接手后有这些变化，继续做时以本节为准：

**① 仓库已建立并推送**：`https://github.com/Wahero/StoryBookWB`（公开仓库，main 分支）。
本地目录 `D:\AI\@project\StoryBookWB` 已 `git init`，工作区与远端同步。

**② 写稿主线的「插件扩展跑不起来」问题已不是阻塞项**：
云端记录「插件扩展在本机未跑起来 → 主线改用 .sb-llm-key 路线」。本地实测：
`.sb-llm-key` 路线**完全通**（见 ③），插件扩展也**已能跑**（本地 MCode 已加载本地插件，
扩展日志有内容）。两条路都通，主线仍建议走 `.sb-llm-key`（更短、更少依赖）。

**③ 写稿已实测跑通（本地）**：
`.sb-llm-key` → sidecar 注入 `SB_LLM_API_KEY` → 页面按「写稿」→ 直接出稿落盘 → 自动跑门禁。
实测 4 页国语稿约 10 秒，`mode=api`（不是队列）。**之前「按写稿只显示已入队」是 bug，已修**（见 ⑥）。

**④ 插件路径不再写死本机绝对路径**：
`storybook-studio.mcp.json` 的 `SB_JOBS_DIR` / `SB_PROJECTS_DIR` 已清空。目录解析改为三自动发现：
① 环境变量（支持**相对路径**，以技能目录为基准）→ ② 向本机 sidecar 探测（带 5 秒重试，
sidecar 迟启动也能找到）→ ③ 从技能目录向上找 `.workbench-data` / `.storybook-studio`，
另加「同级 workbench」自动发现。插件装在 `~/.minimax/plugins/`（与 workbench 不同树）也能正确定位。

**⑤ edge-tts 版本问题已修（本地）**：
云端环境 edge-tts 7.2.7 会被 Bing 端 **403**（缺 DRM token，粤语配音全失败）。
本地修法：`sb.mjs` 的 `detectEdgeTts()` 改为**优先用 `SB_DEPS` 独立环境**并做**版本检查**
（< 7.1 视为过时）；`doctor --install` 改用 **venv** 装最新版（原来的 `pip --target` 装法
依赖解析不全）。已在 `~/.cache/storybook-studio/python` 建 venv 装 edge-tts 7.4.2。
**本地 4 页粤语配音 + 字幕已实测全部成功。**

**⑥ 本地修的 4 个 bug（都在本仓库有 commit）**：

| 症状 | 根因 | 修法 |
|---|---|---|
| 按「写稿」显示「已入队」，冇人接单 | sidecar 启动时 `.sb-llm-key` 未被读到 | 启动脚本改为 workbench/ 与仓库根目录**两处都搵** |
| 同上（另一层原因） | sidecar 是 `.sb-llm-key` 存在**之前**启动的 | 换代码后必须重启进程（已知老坑，见 §6.6） |
| 出图报 `spawnSync mcode-tools ENOENT` | `execFileSync` 不会解析 Windows 的 `.cmd` 批次档 | adapter 改经 `cmd.exe /c` 调用 |
| 扩展加载失败 `EXTENSION_CALL_SHAPE_INVALID` | 把 `ctx` 当值传进辅助函数 | 逻辑 inline 进 `ctx.clock.every()` 回调；`ctx` 只能用完整形式 |

**⑦ 出图仍被付费墙挡住（唯一未通的一环）**：

| 通路 | 状态 |
|---|---|
| 平台生图 `connector__matrix__generate_image` | **402** — 需 ≥100 credits **购买额度**（签到免费额度不可用于生图） |
| MiniMax `image-01`（用自备 key） | **2056** — 已达 Token Plan 用量上限 |
| 本地 FLUX | 未装（需 ~15GB，磁碟剩余空间不足：C: 15.8GB / D: 2.6GB） |

**⑧ 本地已完成**：4 页稿 + 4 段粤语配音（edge-tts 7.4.2）+ 4 段同源字幕（srt/txt）+ 4 个出图提示词。
门禁状态：manifest / visual / audio / wording **全过**，story 1 条提示（页数 4 低于 5-6 档建议 12–16 页），
image 4 项阻断（**就是缺 01–04.png，唯一未通项**）。

**⑨ 两把 key 已在本机落位**（`.sb-llm-key` / `.sb-image-key`，都在仓库根目录）。
两把都已被 `.gitignore` 挡住，**从不上库**；仓库里只有 `.example` 模板。

**⑩ 成品不入库**：成片影片、离线课件、原型稿、已交付讲稿包都已加进 `.gitignore`。
历史已重写（filter-branch + force push），**每个 commit 都扫过，零残留**。仓库只放源码与文档。

**⑪ 粤语音质已诊断，长远优化方案已成文**（2026-12-06 21:45，**仅评估，未安装任何引擎**）：
用户实反馈两个问题 ——「个别字音错、不自然」＋「语速固定、死板」。
详见 `粵語語音優化方案.md`（技术细节见 `技術棧清單.md`）。要点：
- **阶段 1（现在就能做，零安装零风险）**：加发音修正表（解字音错）+ 逐句拆段配语气 rate/pitch
  + 停顿时长按标点分（解死板）。**这些改动到 CosyVoice 时代一样有用，不会白做。**
- **阶段 2（磁碟扩充后）**：本地引擎，**CosyVoice2-0.5B 首选**（官方文件明确写 18+ 中文方言含 Guangdong，
  支持音色克隆 + 指令控制情感）；0.5B 模型 16GB VRAM 跑得动，走 WSL2。
  现有 adapter 契约（读参数档 → 落盘 {out}）不用改流水架构。
- **关键约束**：edge-tts 会 `escape()` 文字 → **SSML 用不了**；且只有 3 个粤语音色、冇情绪参数
  → 「角色固定一把声」同「表情」必须换引擎。
- **易踩坑**：Azure TTS 同 edge-tts 共用同一批微软音色 → 转 Azure **不会**改善音质。

**⑫ 插件封裝已整棵移除，技能包獨立成 `skills/storybook-studio/`**（2026-12-06 21:50）：
- 決定：**唔走插件接單路線**。插件擴展（`hooks/register.tsx`）只係為咗「定時查隊列 → 派子 Agent」而存在，
  而家寫稿由 sidecar 直接調 LLM 完成，冇咗插件嘅存在意義。
- 做法：技能包 28 個檔複製到 `skills/storybook-studio/`（內容 hash 一致）→ `plugin-storybook-studio/` 38 個檔刪走。
  插件封裝嘅副本留喺 `OLD-FILE/plugin-storybook-studio/`（該目錄 `.gitignore` 咗，唔入版本庫）。
- **實測**：sidecar `cli-path.mjs` 候選清單第 3 條 `../skills/storybook-studio/scripts/sb.mjs` 命中；
  `sb.mjs doctor` 由新位置獨立執行正常（ffmpeg / ffprobe / edge-tts / 背景樂 / 字型全綠）；
  `workbench/scripts/start-production.cmd` 嘅 `SB_CLI` 已改指新路徑。
- **注意**：`sb.mjs` 依賴 `scripts/lib/mcp.mjs`（`serve --mcp` 用），所以呢個檔要跟住技能包一齊留低；
  佢入面 `PLUGIN_ROOT` 喺新結構下解析到**倉庫根**（`skills/storybook-studio/scripts` 向上三層），`sb_log` 寫 `logs/extension.log` 仍然正常。

**⑬ 舊版技能包 `storybook-kit技能包_…/` 亦已由倉庫移除**（2026-12-06 22:10）：
- 理由：`skills/storybook-studio/` 已經係**功能超集** —— `references/setup.md` §一之三 有完整對照表，
  14 種畫風、6 首 BGM、9 檔聲線、5 份 reference、12 個腳本全部「✓ 全在」；
  6 首 BGM 更是 **byte 一模一樣**（重複佔約 2.7MB）。留兩份日後一定會分歧。
- 做法：25 個檔先逐個複製入 `OLD-FILE/storybook-kit技能包_…/`（逐檔 SHA256 核對，0 mismatch），
  再 `git rm -r` 由工作區同倉庫移除。**歷史仍然查得到，完整副本亦喺 OLD-FILE。**
- 連帶更新 `README.md` 資料夾清單（刪走「舊版技能包」一行）＋ 註腳說明歸檔位置。

**⑭ 出圖畫風漂移已實測修好，亂碼/水印有明確規矩**（2026-12-08 01:45，MiniMax 額度恢復後實測）：

實測方法：同一個故事、同一模型、**每組只改一個變數**，逐張出圖肉眼對照。共出 15 張。

| 變數 | 結果 |
|---|---|
| `prompt_optimizer` `true` → `false` | **畫風漂移完全修好**。修正前 4 頁畫風各異（寫實油畫／扁平水彩／日式動漫）；修正後 4 頁同一 Q 萌手繪風，角色外貌跨頁一致 |
| 尾巴提「文字」 | **有害，已還原**。模型會主動加標題、題字、頁角水印，亂碼由 1 處變 3 處 |
| 尾巴加「滿幅鋪開 + 繪本內頁插畫」 | **頁角簽名水印消失**（純正面表述，唔用否定句） |
| 正面指定畫面文字 | **冇用**，image-01 寫中文必然亂碼（「終點」寫成「㐅斬佬居」） |

- 最終設定：`prompt_optimizer=false` ＋ `LOCK_TAIL` 加滿幅構圖句、**唔提文字**；`seed` 保留做可選 knob（本次冇用上）。
- 規矩已寫死喺 `craft.md` §五第 2 條同 §六，實測對照表見 `技術棧清單.md`。
- **已知殘留**：image-01 有時仲會喺頁角加落款、喺有字載體（計時牌／終點帶／地面）寫亂碼。呢個係模型層面缺陷，提示詞解決唔到 —— 只能重出，或者喺 `visual` 避開有字物件、由字幕承載信息。


---

## 4. 待办（按优先级，每项附完成标准）

### P0 · 体验打磨（正式网页主线，最值得做）

1. **写稿结果可对比/可撤销**：起稿会替换全部分镜 → 加「保留旧稿 / 撤销一次」
   - 完成标准：起稿前有确认，写后能一键回退
2. **门禁一键修复**：门禁面板已有「定位第 N 页 / 去修」→ 加「自动改写这句」按钮（调 /write 带 brief 局部重写）
3. **出图进度可视化**：现在逐页跑 images 无进度 → 加 SSE 进度条 + 「只重出失败页」
4. **批量与模板实测**：用真实项目跑一遍 template save/apply + batch --plan，修真实问题
   - 完成标准：批量跑通并出记录

### P1 · 内容产出

5. **《小蝸牛搬家》出图出片**（复用 MiniMax 通路，12 张 ≈ 6 分钟）
   - 完成标准：成片 mp4 + 课件 html 交付，门禁 PASS
   - ⚠️ **本地状态：被付费墙挡住**（平台 402 / MiniMax 2056，见 §3.2 ⑦）。解锁前这步做不了。
   - 📌 本地已完成的部分：4 页稿 + 4 段粤语配音 + 4 段字幕 + 4 个出图提示词（`prompts/01–04-chibi.md`）
   - 📌 出图一旦有额度，命令见 §5.3（**必须逐页串行**，画风才不会漂）
6. **《月亮船》三处画面偏差按页重出**（月亮船被画成新月形船 / 第 6 页窗外像太阳 / 第 1 页模型自加物件）
   - 完成标准：--only NN 重出后画面与旁白一致

### P2 · 平台化

7. **繁体界面开关**（M2 遗留项，PRD D-10）
8. **画风 id 别名兼容**：flatheal → flatheat（已加别名表，需端到端验证）
9. **画风示例图 14 张**（等额度或走 MiniMax 出图后人工挑）

### P3 · 形态与生态

10. **插件扩展在本机跑起来**：查 MCode 加载 extension 的条件（开发者模式 / 本地安装 / 清单字段）
11. **原生应用形态**（PRD WP-8）：把工作台做成可安装应用，方便教师长期用
12. **原型冻结维护**：只修阻断性问题，不再加功能

---

## 5. 操作手册（本地直接照做）

### 5.1 起工作台（一个进程一个网址）

    cd D:\AI\@project\StoryBookWB\workbench
    # .sb-llm-key 已放好（一行 DeepSeek key）；.sb-image-key 同理（MiniMax 出图/配音）
    .\scripts\start-production.cmd
    # 浏览器自动开 http://127.0.0.1:5178

启动脚本会自动做齐这些事（本地已修，见 §3.2 ⑥）：
- 读 `.sb-llm-key` / `.sb-image-key`（workbench/ 与仓库根目录**两处都搵**）→ 设 `SB_LLM_API_KEY` / `SB_IMAGE_API_KEY`
- 设 `SB_DEPS`（CLI 依赖的固定位置）、`SB_CLI`（指向真正的技能 CLI）
- 关旧进程 → 装依赖 → 构建前端 → 起服务 → 开浏览器

开发时（要热更新）用 scripts\start-workbench.cmd 起 sidecar + vite（5173 开发版）。

> ⚠️ 换完代码**一定要重启 sidecar 进程**（旧进程跑的是内存里的旧代码）。`start-production.cmd` 会帮你关旧进程。

### 5.2 写稿（网页）

分镜页 → 顶部填一行提示词 → 页数（先 4–5 页）→「写稿」
→ sidecar 调 DeepSeek 出稿（10–25 秒）→ 落盘 + 自动门禁 → 页面自动刷新

### 5.3 出图（命令行，MiniMax）

    # key 已由启动脚本注入；手动跑时先设：
    $env:SB_IMAGE_API_KEY = "<你的 minimax key>"
    cd D:\AI\@project\StoryBookWB\workbench
    # 12 页逐页做（串行，画风不漂）
    node ".\adapters\minimax-image.mjs" --args-file "<项目目录>\prompts\args\01.json" --out "<项目目录>\01.png"

参数文件由 sb.mjs prompts --dir <JOBDIR> --emit-args --arg-template config/platform-image.template.json 生成。

> 本地当前状态：**平台 402 / MiniMax 2056，两条路都撞付费墙**（§3.2 ⑦）。
> 本地生图（FLUX）也没装 —— 磁碟空间不够。

### 5.4 配音（粤语）

    # 本地已通：edge-tts 7.4.2（装在 ~/.cache/storybook-studio/python）
    node "<skill>\sb.mjs" tts --dir "<项目目录>"
    node "<skill>\sb.mjs" sync --dir "<项目目录>"    # 生成同源 srt/txt + 时长自检

    # 无 Python 路线（需 MiniMax 额度）
    node .\tools\tts-minimax.mjs --dir "<项目目录>"
    node "<skill>\sb.mjs" sync --dir "<项目目录>"

### 5.5 成片 + 课件

    node "<skill>\sb.mjs" render --dir "<项目目录>"
    node "<skill>\sb.mjs" html   --dir "<项目目录>"

### 5.6 诊断

    node .\scripts\verify.mjs      # sidecar 29/29
    node .\scripts\smoke.mjs       # 前端 28/28
    node .\scripts\smoke-queue.mjs # 队列闭环 9/9
    node .\tools\check-secrets.mjs # 提交前密钥自检
    node <plugin>\tools\check-queue.mjs   # 插件接单诊断（含扩展日志）

---

## 6. 走过的弯路（继续做时别再踩）

1. **先定「写稿执行体从哪来」再选机制**。当时因为「页面不能调模型（平台无文本 LLM）+ 无外部唤醒通道」就直奔插件，结果绕了一圈；用户有自备 key 时，sidecar 直接注入 SB_LLM_* 写稿是最短路径。
2. **规则表唔可以手写**。手写 653 字简体表漏掉「蜗」；用 OpenCC 按字形反推会误报「游/划/发」（一简对多繁）→ 最终按词组字典判定：2483 报警 + 113 剔除。
3. **.cmd 必须纯 ASCII，.ps1 必须 UTF-8 BOM**。cmd.exe 按 ANSI/GBK 读 .cmd，中文注释变乱码并被当成命令执行（一堆 is not recognized）。
4. **输入框 change 里调 render() 会吃掉随后那一次点击**：mousedown 在旧按钮、mouseup 在新按钮 → click 派发给共同祖先 → onclick 丢失。解法：输入不重绘 + data-act + document 事件委托。
5. **调本机服务一定要有超时 + 降级**：file:// 页面 fetch 127.0.0.1 可能挂起 → 界面无声卡住。加 withTimeout 后 1.5 秒内必有结果。
6. **sidecar 换代码必须重启进程**：旧进程跑的是内存里的旧代码，解压新文件对它无效（用户踩了两次）。
7. **npx vite 会拉不兼容的大版本**（vite 8 vs 项目的 vite 5）→ 用 npm install + npm run dev，或直接用项目本地 node_modules\.bin\vite.cmd。
8. **平台生成接口是有条件的**：连接器目录 24 个工具**无文本 LLM**；出图需 ≥100 credits 购买额度（签到免费额度不可用）。
9. **官方没有外部唤醒 agent 的通道**（无 webhook/callback；MCP 是 client→server；sampling 未文档化）→ 别假设「网页能叫醒助手」。
10. **插件扩展的 `ctx` 不能当值传**（本地踩了三次）：扩展沙箱禁止把 `ctx` 传进辅助函数，
    只能用完整形式 `ctx.state.get(...)` / `ctx.mcp.call('server','tool',args)`。
    日志要写文件也不能用 `node:fs`（沙箱禁止），得透过 MCP server 写（本地新增 `sb_log` 工具）。
11. **Windows 上 `execFileSync` 唔会解析 `.cmd`**：调 `mcode-tools` 这类批次档要经 `cmd.exe /c`，
    否则 `spawnSync ... ENOENT`（本地踩过）。
12. **edge-tts 版本会决定成唔成功**：7.0 以前嘅版本被 Bing 端 403（缺 DRM token），
    表现为「粤语配音全失败但冇明显错误提示」。要 >= 7.1，且装喺独立环境（`SB_DEPS`）而非系统 Python。
13. **插件装喺 `~/.minimax/plugins/` 同 workbench 唔同树**：向上搵唔到 `.workbench-data`，
    必须靠 sidecar 探测；而且 sidecar 探测**只做一次唔够**（sidecar 可能迟启动）→ 要加重试。

---

## 7. 记忆与文档索引

| 位置 | 内容 |
|---|---|
| MEMORY.md（约 52KB，agent scope） | 23 条 storybook 条目：技能重构、MCP 队列、插件、写稿通道、出图方案、简体字表、Windows 修复、方向决定 |
| /workspace/output/绘本工作台-进度与待办-2026-12-06.md | v3 交接文档（顶部有「方向决定：原型冻结」） |
| /workspace/output/PRD_绘本工作台前端_v1.md/.docx | PRD v1.1（§16 写稿通道 v2、§17 原型冻结） |
| /workspace/output/开发计划_绘本工作台.md | 开发计划（WP-6 完成、WP-9 正式网页主线） |
| /workspace/output/绘本工作台-Windows11-安装指引.md | Windows 安装 + 编码提醒 + 密钥自检 |

> 注：memory topic storybook-studio 曾尝试创建但接口返「Insufficient resources」，内容已在 MEMORY.md。

---

## 8. 安全注意

- .sb-llm-key（工作台目录，一行 plaintext）**唔可以提交**：.gitignore 已挡（.sb-llm-key / .env / *.key / secrets/ / logs/），提交前跑 node tools/check-secrets.mjs
- 打包命令已排除 .sb-llm-key 与 logs/；7 个交付 zip 已扫描 → 0 处 key
- 误提交过：git rm --cached .sb-llm-key 并考虑轮换 key

---

## 9. 交接一句话

> **主线**：本机工作台（正式网页，127.0.0.1:5178）+ `.sb-llm-key` 自动写稿 + 出图额度到位后出片。
> **已完成**：写稿、粤语配音、字幕、门禁（除出图外全过）；仓库已上 GitHub（public）。
> **唯一未通**：出图 —— 平台 402、MiniMax 2056、本地 FLUX 未装（磁碟空间不足）。
> **下一步**：① 解决出图额度 → 出《小蝸牛搬家》成片；② P0 体验打磨第 1、2 项（写稿可撤销 + 门禁一键改写）。
> **不要**再在原型上加功能（已冻结）；主线唔好再依赖插件扩展（`.sb-llm-key` 更短）。
