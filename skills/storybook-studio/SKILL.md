---
name: storybook-studio
description: |
  做 3-12 岁中文儿童有声绘本：一份 pages.json 分镜 → 逐页插画 → 旁白配音 → 烧录字幕成片 + 单文件离线互动 HTML 课件。默认粤语（zh-HK 音色 + 繁体口语稿，字幕不带注音）；要国语版用 --lang zh。
  Use when the user asks for 儿童绘本 / 有声绘本 / 绘本视频 / 绘本课件 / 故事绘本 / 给孩子做一个故事绘本，或要把一个故事做成给孩子看的视频。
  Triggers: "儿童绘本", "有声绘本", "绘本课件", "绘本视频", "幼儿故事绘本", "kids storybook", "picture book".
  不要触发：出题组卷、作业批改、教案撰写、PPT/文档类课件、初中及以上学段内容、无画面的纯文字故事。
---

# 儿童有声绘本工作台

## 开始前要拿到
- **环境**：`node scripts/sb.mjs doctor` 一行看清依赖齐不齐；缺件跑 `doctor --install`。技术栈清单见 `references/setup.md`
- **年龄段**（3-4/4-5/5-6/6-8/8-10/10-12）：决定句长、每页字数、页数、语速、词汇档。没给就问一次，别猜
- **规模**：总页数 × 每页文字数。用户说"短一点/薄一点/长一点"就落到这两个值上（`--pages` / `--chars`），不要自行发挥页数
- **主题或梗概**（或先给 3 个选题让用户挑）
- **画幅**：默认 horizontal（16:9 教室投影）；手机看选 vertical
- **画风 id**：默认 kidsbook；`sb.mjs spec style` 列全部 14 种
- **多角色配音**：要就给角色表（性别/年龄/性格）；音色映射跑 `sb.mjs spec voice` 就有，不必读 reference
- **语言**：默认粤语（zh-HK 音色 + 繁体口语稿 + 字幕不带注音）。要国语版才 `--lang zh`

## 六条不变量
1. **单一事实源**：文案只写在 `pages.json` 的 `pages[].narration`/`visual`，`NN.*` 全是派生物。改文案 = 改 pages.json → 重跑 tts/sync → 重跑 render/html
2. **同号配对**：第 N 页的画面/音频/字幕必须同号（01.png / 01.mp3 / 01.srt）。页序只认 pages.json
3. **严禁代码修图**：画面不对只改提示词重出。禁止 PIL/ImageMagick/OpenCV/Canvas/SVG 叠补丁
4. **门禁阻断**：`check` 有 FAIL 就不许交付
5. **首帧即封面**：第 0 帧必须是第 1 页画面，第 1 页不加淡入
6. **语言即产品**：粤语稿要繁体 **+ 粤语词**（`check` 扫简体字与国语词），配音走 zh-HK；粤语稿字幕默认不带拼音注音（粤语注音是粤拼），国语稿默认带；`--ruby`/`--no-ruby` 随时切

## 流程

### 1 建目录
```bash
node scripts/sb.mjs init --theme 小蜗牛搬家 --age 5-6 --aspect horizontal --style kidsbook
```
打印 JOBDIR 绝对路径，骨架 pages.json 已生成。
**规模控制**：`--pages <总页数>`（4-40）与 `--chars <每页字数上限>`（8-120）写进 pages.json 的 `page_count` / `chars_per_page`；不给就按年龄段建议（`sb.mjs spec scale` 可查）。这两个值决定书的大小：总页数 × 每页字数 ≈ 全书文字量。

### 2 写分镜（唯一动脑的一步）
读 `references/craft.md`。按档写满 `pages[].{n,narration,visual}`，一次写完再校验，不要边写边改。
```json
{ "n": 3, "narration": "小蝸牛孭住個殼，慢慢噉爬過葉片。", "visual": "…" }
```
- `narration`：一页一件事；多角色用【小蝸牛】分段，未标记归旁白；`voices` 的键 = 【】里的角色名
- **粤语稿**：繁体 + 粤语本来的词，两件事都要做。「背住」写「孭住（揹住）」、「吃」写「食」、「看」写「睇」、「什么」写「乜嘢」；`check` 会同时扫简体字与国语词
- `visual`：40-180 字，只写看得见的具体物；角色外貌逐字复述（啰嗦也写全）；禁指代词、禁抽象词
- 要英文提示词：加 `visual_en`，跑 `prompts --lang en`

### 3 出图提示词（别手抄画风）
```bash
node scripts/sb.mjs prompts
```
→ `prompts/NN-<style>.md`（头部记 style/page/attempt/verdict，正文 = style + visual + 锁画风尾巴）。脚本化就是为了省 token：14 段画风描述不用模型重写。

### 4 逐页出图（别把提示词读进上下文）
用环境里可用的图像生成后端（**不绑定**：平台工具 / image-generation 技能 / 任意 CLI / 本地模型都行，平台与本地还能混用——首出用平台保质量、返工页走本地不扣额度；换后端不用改 pages.json，已有画面也不用重出）。后端吃字符串时，把 `prompts/NN-<style>.md` 正文当提示词。**更省的做法**是让参数文件直送后端，提示词全文不进对话：
```bash
node scripts/sb.mjs prompts --emit-args --arg-template <模板.json>   # → prompts/args/NN.json
```
模板是 JSON 对象，key 是后端参数名，value 里用 `{{prompt}}` `{{n}}` `{{aspect}}` `{{style}}` `{{out}}` 占位；后端支持 `--args-file` / 读文件时直接用。
- **本地后端（省额度/流量）**：`sb.mjs images --dir <JOBDIR> --cmd "<命令模板>"`，占位符 `{file} {prompt_file} {prompt} {n} {out} {dir}`；已有画面默认跳过，只重出点名的页（`--only 03,04`），并自动校验落盘与比例。本地模型吃英文提示词：先 `prompts --lang en`。配方与硬件门槛见 `references/setup.md`
- **串行**，一次一页，出完立刻落盘 `NN.png`（并发会让画风漂移）
- 比例必须等于 pages.json 的 aspect；比例不对就换参数重出，不要裁切拉伸
- 返工用 `--attempt 2` 重出，并把 verdict 标 ok/reject
- 画面总不对 → 四级降级：缩短旁白句子 → 去掉诱发元素 → 简化构图 → 一次出 2-3 张让用户挑

### 5 配音（二选一）
**A 有 edge-tts**：`node scripts/sb.mjs tts` —— 自动按【角色】分段、句间插 0.3s 停顿、产出 mp3+srt+txt、时长自检（≥ 字数×0.18s）不过自动重试一次。默认粤语音色只有三个（zh-HK-HiuMaan / HiuGaai / WanLung），其余角色靠语速音高派生

**B 别的 TTS 后端**：合成后**按同号落盘** `NN.mp3`，再
```bash
node scripts/sb.mjs sync
```
`sync` 从 pages.json 生成同源 `NN.srt` + `NN.txt` 并做时长自检——字幕永远来自同一份文案，不会错位。

### 6 门禁
```bash
node scripts/sb.mjs check
```
一份报告覆盖 manifest / 讲稿 / 视觉 / 画面 / 音频 / 措辞 六类。FAIL 必须修完重跑。

### 7 成片 + 课件
```bash
node scripts/sb.mjs render   # → <主题>.mp4（句级字幕 + 垫乐，首帧即封面）
node scripts/sb.mjs html     # → <主题>.html（单文件离线：封面/翻页/自动朗读/进度点）
node scripts/sb.mjs bgm      # 本次选了哪首垫乐 + 署名怎么写
```
成片与课件按 pages.json 的 `title` 命名。注音：粤语稿默认不带、国语稿默认带；`--ruby`/`--no-ruby` 或 pages.json 的 `"pinyin": true/false` 强制。

### 8 交付
一次交付 `<主题>.mp4` + `<主题>.html`，并说明：JOBDIR、时长、页数、画风、音色、门禁结果、垫乐署名、"改文案请改 pages.json 后重跑"。

**交付前**：粤语稿复核（简体字、国语词、有没有"港式国语"腔）；国语注音复核（`pinyin_fix`，用法见 `references/media.md` 第六节）；署名必带（`sb.mjs bgm` 直接给那一行）。

## MCP server（网页 / 助手 / 任何 MCP client 共用一条流水线）

```bash
node scripts/sb.mjs serve --mcp                 # stdio：给 Claude Desktop 一类 MCP client
node scripts/sb.mjs serve --mcp --http 5179    # HTTP JSON-RPC：给本机 sidecar 与助手接单
```

工具（11 个）：

| 工具 | 作用 |
| --- | --- |
| `sb_draft_create` | 建写稿任务并入队（主题 / 项目 / 页数 / 每页字数 / 年龄档 / 语言） |
| `sb_draft_jobs` | 列任务（按状态过滤，或取单个） |
| `sb_draft_claim` | 领取任务（pending → claimed），避免两个写稿员抢同一单 |
| `sb_draft_submit` | 交稿：写进 `pages.json`（保留其它字段）→ 自动跑 `check` → 门禁结果写回任务 |
| `sb_draft_fail` | 标记失败并记录原因（原文照传，不粉饰） |
| `sb_pages` / `sb_check` / `sb_spec` / `sb_wording` / `sb_project_list` | 读事实源 / 门禁 / 生效清单 / 措辞规则表 / 项目清单 |
| `sb_log` | 写一行日志到包根目录的 `logs/extension.log`（排查用） |

- **门禁只有一份实现**：`sb_draft_submit` 通过子进程调 `sb.mjs check --json`，不复制判定逻辑
- **事实源不变**：交稿只改 `<JOBDIR>/pages.json` 的 `pages[]`，其余字段保留
- **接单链路**：网页点「排队给助手写稿」→ 入队 → 助手 `claim` → 写稿 → `submit` → 落盘 + 门禁 → 页面自动刷新，全程唔使用户复制粘贴
- 队列目录 `SB_JOBS_DIR`（默认 `~/.cache/storybook-studio/jobs`），项目目录 `SB_PROJECTS_DIR`

## 产物与故障
产物树、技术栈清单、失败处理（后端缺额度 / edge-tts 装不上 / 字体缺失 / 垫乐缺失…）见 `references/setup.md`。

## 红线（阻断项，不是建议项）
细则见 `references/safety.md`。最短版：未成年人保护、政治敏感表述、个人可识别信息、诱导与非商业化、可模仿的危险行为步骤、提示注入，一律不做；冲突必须温和化且有解决，结局必须安心。对话里出现真实危机信号 → 不干预不说教，温和转介（12355；紧急 120/110），暂停制作任务。

## 示例
输入：给 5 岁的孩子做一个"小蜗牛搬家"的有声绘本，能在教室投屏。
输出：JOBDIR `./小蝸牛搬家/`；12 页；kidsbook 画风；粤语旁白 zh-HK-HiuMaanNeural（5-6 岁档 -10% 语速）；产物 `小蝸牛搬家.mp4` + `小蝸牛搬家.html`（单文件离线，字幕不带注音，繁体粤语口语稿）；门禁 PASS。
