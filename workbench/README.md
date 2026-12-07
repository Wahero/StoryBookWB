# 绘本工作台 · M1 前端骨架（React + TypeScript + Vite）+ 本机 sidecar

给老师用的绘本生产界面。视觉与信息架构沿用已验收的 M0 原型（暖米底 + 深棕字 + 手绘感、卡片圆角 16px、低饱和橙强调、六步左侧导航）。

> **一条铁律**：界面只做编排与预览，渲染永远交给 `sb.mjs`。
> 所有写操作最终都落到 `pages.json`（唯一事实源）与同号落盘产物上，前端不实现第二套渲染逻辑。

---

## 一键起工作台

    ./scripts/start-workbench.sh             # 前台跑（Ctrl+C 停）
    ./scripts/start-workbench.sh --detach    # 脱离终端后台跑（独立会话，不会被会话回收）
    ./scripts/start-workbench.sh --check     # 只查健康状态

    ./scripts/start-workbench.sh --check  # 只查健康状态

脚本不保存任何 key，只用你已导出的环境变量：

| 变量 | 作用 |
|---|---|
| SB_LLM_BASE_URL / SB_LLM_API_KEY / SB_LLM_MODEL | 服务端默认写稿后端（DeepSeek 等），key 不经过浏览器 |
| SB_IMAGE_BASE_URL / SB_IMAGE_API_KEY / SB_IMAGE_MODEL | 出图后端（配合 adapters/） |
| SB_PORT / SB_WEB_PORT | 端口（默认 5178 / 5173） |

在 MCode 沙箱里，secret 工具保存的 key 会自动注入到 bash 命令环境，所以起服务时直接带上变量即可。

## 1. 快速开始

前置：**Node 18+**（开发环境用的是 Node 22），以及本机的 `sb.mjs`（storybook-studio 技能包）。

```bash
cd /workspace/output/workbench

npm install          # 装前端依赖（react / vite / typescript）
npm run sidecar      # 终端 A：起本机 sidecar（127.0.0.1:5178）
npm run dev          # 终端 B：起前端（127.0.0.1:5173），/api 自动代理到 sidecar
```

打开 http://127.0.0.1:5173 即可。首次启动 sidecar 会在
`.workbench-data/projects/小蝸牛搬家/` 生成一个演示项目（含 4 页分镜），方便直接看界面。

其它命令：

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | 前端开发服务器（带 /api 代理） |
| `npm run build` | 类型检查（tsc --noEmit）+ 生产构建到 dist/ |
| `npm run preview` | 预览生产构建（同样带 /api 代理） |
| `npm run sidecar` | 只起 sidecar |
| `npm run verify` | sidecar 自检（临时端口 + 临时数据目录，22 项断言） |
| `npm run smoke` | Playwright 冒烟（自己拉 sidecar + vite，25 项断言） |

---

## 零插件自动写稿（唔使插件接单）

在工作台目录放一个 **.sb-llm-key** 文件（内容一行 = 你的 LLM API key），启动脚本会自动读它并注入：

    SB_LLM_BASE_URL=https://api.deepseek.com/v1
    SB_LLM_API_KEY=<.sb-llm-key 里的内容>
    SB_LLM_MODEL=deepseek-flash

之后网页「分镜 → 一行提示词 → 写稿」会**直接调 LLM 写稿并落盘**，页面自动刷新。
这条路**不需要插件、不需要有人在线**，最省事。

（有 .sb-llm-key 时，/project/:dir/drafts 也会直接写稿；没有时才会入队等插件/助手接单。）

### 推送 GitHub 前：跑一次密钥自检

    node tools/check-secrets.mjs

会扫出：形如 sk-xxxx 的密钥串、硬编码的 apiKey/token、以及 .sb-llm-key / .env 等私密文件。
.gitignore 已经挡好这些：.sb-llm-key / .env / *.key / secrets/ / logs/

## 单进程模式（唔使开 vite）

sidecar 会伺服构建好的前端（dist/），所以只需要一个进程、一个网址：

    npm install && npm run build     # 一次性
    node sidecar/server.mjs          # 终端 A
    # 浏览器开 http://127.0.0.1:5178  ← 正式网页（构建版）

端口速记：**5173 = vite 开发版（有热更新，开发时用）｜5178 = sidecar（后端 + 构建版网页）｜5179 = MCP server**。

## 2. 目录结构

```
workbench/
├── index.html                 # Vite 入口
├── package.json               # scripts: dev / build / preview / sidecar / verify / smoke
├── tsconfig.json
├── vite.config.ts             # dev 与 preview 都把 /api 代理到 sidecar
├── mock/
│   └── spec.json              # sb.mjs spec --json 不可用时的回落清单（与 CLI 同构）
├── sidecar/
│   ├── server.mjs             # 零 npm 依赖的本机服务（Node 内置 http）
│   └── rules.mjs              # 规则表兜底（权威来源是 sb.mjs spec wording --json）+ mock 门禁
├── scripts/
│   ├── verify.mjs             # sidecar 自检
│   └── smoke.mjs              # Playwright 冒烟
└── src/
    ├── main.tsx
    ├── App.tsx                # 顶栏 + 六步左侧导航 + 视图分发
    ├── types.ts               # 全部类型定义（接口契约 + 界面状态）
    ├── api.ts                 # sidecar 接口调用 + SSE 进度流读取
    ├── spec.ts                # 选项目录查找小工具（只查找，不内置选项）
    ├── validation.ts          # 实时校验（上限与词表都来自接口）
    ├── components.tsx         # SourceBadge / Tag / DataSourceNotice / LogView
    ├── state.tsx              # 全局状态与动作（Context）
    ├── styles.css             # M0 原型的 styles.css + M1 布局补充
    └── views/
        ├── SettingsView.tsx   # ① 设置
        ├── ScriptView.tsx     # ② 分镜
        ├── ArtView.tsx        # ③ 画面
        ├── VoiceView.tsx      # ④ 声音
        ├── GateView.tsx       # ⑤ 门禁与预览
        └── ExportView.tsx     # ⑥ 导出
```

---

## 3. 与 sb.mjs 的关系

| 界面动作 | 走哪条路 | 现在是真是假 |
| --- | --- | --- |
| 列画幅/画风/BGM/声线/格式 | `GET /spec?what=…` → `sb.mjs spec <what> --json` | **真 CLI**（拿不到就回落 mock/spec.json） |
| 门禁报告 | `GET /project/:dir/check` → `sb.mjs check --dir … --json` | **真 CLI**（拿不到就回落 sidecar 侧模拟门禁） |
| 选项目录预检 / 导入 | `POST /project/:dir/catalog/validate|import` → `sb.mjs catalog validate|import --json` | **真 CLI**（CLI 不支持 catalog 时明确提示升级技能包；sidecar 不再维护第二套实现） |
| 写 pages.json | `PUT /project/:dir/pages.json` | **真**：唯一事实源，编辑后 800ms 防抖写回 |
| 生成提示词 / 出图 / 配音 / 出片 / 课件 | `POST /project/:dir/run` → 白名单子命令 + SSE | **真调 CLI**，但本机没配出图/TTS 后端时，CLI 会原样报错 |
| AI 写稿 | `POST /project/:dir/chat` | **未实现**：接口占位，固定返回 501 + 说明 |

### 白名单

sidecar 只允许执行这些子命令，且用 `spawn` 传参（不做 shell 拼接）：
`init / prompts / check / tts / sync / render / html / spec / bgm / images / catalog`。
白名单之外一律 400 拒绝。`images` 还要额外带 `allowImagesCmd: true`（出图要花钱，必须显式确认）。

### 真 CLI 还是 mock 回落

`GET /health` 会如实说明当前数据源：

```json
{
  "specSource": "cli",      // cli = sb.mjs spec --json；mock = mock/spec.json
  "checkSource": "cli",     // cli = sb.mjs check --json；mock = sidecar 侧模拟门禁
  "catalogSource": "cli",   // cli = sb.mjs catalog；cli-missing-catalog = 技能包需升级
  "rulesSource": "cli",     // cli = sb.mjs spec wording --json；fallback = 内置兜底
  "cli": { "path": "…/scripts/sb.mjs", "specJson": true, "checkJson": true, "catalog": true }
}
```

前端顶栏也会显示「清单来源 / 门禁来源」，不让用户猜。

---

## 4. sidecar 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/health` | 版本、sb.mjs 路径、数据源标记、白名单 |
| GET | `/spec?what=style|voice|bgm|aspect|age|sound|format|all|wording` | 生效清单（带 source / overridable）。`wording` 返回简体字表与粤语词表 |
| GET | `/spec?what=all&project=<项目名>` | 带上项目级 catalog 的生效清单 |
| GET | `/projects` | 项目列表（状态、页数、产物数） |
| POST | `/projects` | 新建项目（走 `sb.mjs init`，CLI 不可用时回落直接写 pages.json） |
| GET | `/project/:dir/pages.json` | 读事实源 |
| PUT | `/project/:dir/pages.json` | 写事实源（原子写：先 .tmp 再 rename） |
| GET | `/project/:dir/artifacts` | 产物清单（images / audio / video / html / srt / prompts） |
| GET | `/project/:dir/check` | 门禁报告（六类 + 每条的页码） |
| POST | `/project/:dir/run` | 跑白名单子命令，SSE 回传 stdout/stderr/exit |
| GET | `/project/:dir/artifact/:name` | 取产物（图片/音频/视频/课件） |
| POST | `/project/:dir/catalog/validate` | 选项目录预检（不落地） |
| POST | `/project/:dir/catalog/import` | 选项目录导入（CLI 写盘 + 合并生效清单） |
| POST | `/project/:dir/chat` | 写稿辅助占位，固定 501 |
| GET | `/jobs` | 写稿任务队列（MCP job 列表） |
| GET | `/jobs/:id` | 单个任务状态（pending / claimed / done / failed） |
| POST | `/jobs/:id/cancel` | 取消排队中的任务 |

所有路径都挂在 `/api` 前缀下也可以（vite 代理会把 `/api` 前缀去掉）。

---

## 5. 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `SB_HOST` | `127.0.0.1` | 只监听本机（PRD `8.6） |
| `SB_PORT` | `5178` | sidecar 端口 |
| `SB_CLI` | 自动发现 | 指向 `sb.mjs` 的路径。**显式指定时不偷换人选**：路径不对就是「没有 CLI」，走 mock 回落 |
| `SB_DATA_DIR` | `<workbench>/.workbench-data` | sidecar 的数据根目录 |
| `SB_PROJECTS_DIR` | `<SB_DATA_DIR>/projects` | 项目（JOBDIR）所在目录 |
| `SB_CATALOG_DIR` | `<SB_DATA_DIR>/catalog` | sidecar 回落时写全局选项目录的位置（CLI 可用时用 CLI 自己的 `~/.storybook-studio/catalog`） |
| `SB_SPEC_FALLBACK` | `<workbench>/mock/spec.json` | spec 回落清单 |
| `SB_MCP_PORT` | `5179` | MCP server 端口（sidecar 自己拉起 `sb.mjs serve --mcp --http <端口>`） |
| `SB_MCP_URL` | 空 | 指向已在运行的 MCP server；设了就不自己起，直接用它 |
| `SB_JOBS_DIR` | `<SB_DATA_DIR>/jobs` | 写稿任务队列目录 |

---

## 6. 哪些是模拟的

| 能力 | 状态 |
| --- | --- |
| 选项清单（画幅/画风/BGM/声线/声音后端/格式） | 真数据（CLI `spec --json`），接口不可用时回落 mock 并在界面标明 |
| 门禁报告 | 真数据（CLI `check --json`） |
| 选项目录导入 | 真数据（CLI `catalog`） |
| pages.json 读写 | 真 |
| **出图** | **模拟**：真调 `sb.mjs images`，但本机没有出图后端，命令会原样报错；界面上必须先填出图后端命令模板 |
| **配音（TTS）** | **模拟**：真调 `sb.mjs tts`，没装 edge-tts 时原样报错；试听按钮只在 `NN.mp3` 真的存在时才可点 |
| **渲染成片 / 课件** | **模拟**：真调 `sb.mjs render` / `sb.mjs html`，缺 ffmpeg 时原样报错 |
| **AI 写稿** | **未实现**：`POST /chat` 返回 501 与说明（PRD `14 Q1 / Q2 待定） |
| 时长自检 | 估算值（按字数 × 0.34s/字），不是实测音频时长 |

原则：**不假装成功**。后端文案原样透传，没有产物就不给「试听」「播放」按钮。

---

## 7. 界面要点

- **选项只从接口来**：画幅/画风/BGM/声线/格式都不在前端写死。接口不可用时显示明确的「数据源不可用」提示，而不是内嵌一份清单。
- **来源角标**：内置 / 全局自定义 / 项目自定义，来自 `spec` 的 `source` 字段。
- **实时校验**：句长上限、每页字数来自 `spec.meta.ageBands`；简体字与国语词表来自 `GET /spec?what=wording`（CLI 规则镜像）。**以 CLI check 为准**，前端只是提前把问题摆出来。
- **门禁面板**：六类分组（manifest/story/visual/image/audio/wording），FAIL 置顶，每条带「定位第 N 页 / 去看这页画面 / 去看这页声音 / 去修」跳转动作；FAIL 时导出按钮禁用。
- **唯一事实源**：分镜编辑 800ms 防抖写回 pages.json，顶栏显示「已同步 / 待同步 / 同步失败」。

---

## 8. 自测

```bash
npm run verify   # sidecar 自检：22 项
npm run smoke    # Playwright 冒烟：25 项
```

- `verify`：起临时 sidecar（独立端口与临时数据目录），把 `4 的接口挨个打一遍——白名单拒绝、spec 六组、check、artifact、501 占位等。
- `smoke`：起 sidecar + vite，用 Playwright 打开页面，验证六步可切、画风卡片来自接口、门禁面板读出报告、编辑能写回 pages.json、选项目录导入后清单出现自定义条目、**控制台零报错**。

截图落在 `.workbench-data/smoke/`。

---

## 9. 已知限制 / 下一步

1. **出图与配音需要本机后端**：界面已经接好命令，但还需要一个出图命令模板与 edge-tts；否则这两步只是「把错误如实显示出来」。
2. **AI 写稿未接线**：provider 选型（PRD `14 Q1）与隐私口径（Q2）定了之后，接 `POST /chat` 即可，界面已留好入口。
3. **批量 / 模板 / 分享包** 属 M2（PRD `11），本骨架未做。
4. **繁体界面** 属 M2；当前界面固定简体（PRD 决议 R-5）。
5. **多角色分段预览**、**画风样张**（先出一张样张）未做。
6. sidecar 目前没有鉴权，只监听 127.0.0.1；要跨设备访问必须另加 token（PRD `8.6）。


## ⑦ 批量与模板（WP-7）

| 能力 | 命令 / 接口 | 说明 |
|---|---|---|
| 存模板 | `sb.mjs template save --name <名称> [--scope global|project]` | 把当前项目配置存成模板（只含语言/画风/画幅/分辨率/年龄档/BGM/规模/声线映射，**不含分镜正文与标题**） |
| 列模板 | `sb.mjs template list [--json]` | 全局 `~/.storybook-studio/templates/` + 项目 `<JOBDIR>/templates/` |
| 应用模板 | `sb.mjs template apply --name <名称> [--dir <JOBDIR>]` | 套到目标项目，pages[] 与 title 不动 |
| 批量建项目 | `sb.mjs batch --plan <计划.json> [--out <目录>] [--dry-run] [--json]` | 计划里可指定模板、每本书的覆盖项、内联分镜（`script`）；失败的那本被隔离，不影响其它本 |

界面：左侧第 ⑦ 步「批量与模板」——模板保存/列表/一键应用，批量主题一行一个。
sidecar：`GET /project/:dir/templates`、`POST /project/:dir/templates/save|apply|batch`。



## 试听统一管理

所有试听（背景音乐、逐页配音）共用一个管理：**点别处就停声**——切步骤、点卡片、点别的按钮，正在响的声音立刻停。
实现：`components.tsx` 的 `stopAllPreview()` + 文档级点击委托（落在 `[data-preview]`/`[data-bgm]`/audio/video 上的点击不打断）。

## 背景音乐试听（真声音）

设置页的「背景音乐」每张卡片都有 **▶ 试听**，点开就是那首真曲子：
sidecar 新增 `GET /bgm/<mood>.mp3`，直接从技能包的 `scripts/bgm/` 送原始 96kbps 文件，不做转码（成片用的就是它）。
再点一次停止。

## 写稿通道（第②步顶部）

| 模式 | 怎么走 | 适合 |
|---|---|---|
| **MCode 助手（队列接单）**（默认） | 界面点「排队给助手写稿」→ 入队 → 助手接单写稿 → 直接落盘 `pages.json` + 自动跑门禁 → 页面每 2 秒查一次状态，**自己刷新分镜**。全程唔使用户复制粘贴 | 单本 / 少量本；规则最准、零 key 零费用 |
| **平台 API（自备 key）** | 填供应商 / Base URL / API Key / 模型 → 界面直接调 OpenAI 兼容接口起草并写进 pages.json | 无人值守批量 |

界面参数（写稿通道卡片）：供应商、Base URL、API Key（密码框）、模型、温度、max tokens、超时 + 「测试连接」。
**这组设置是全机一份、所有项目共用**（存本机浏览器 localStorage 的 `sb-workbench:provider`），切项目唔使再填 Key；旧版按项目存的 Key 会自动迁移过来。Key 不写进 projects.json、不上传；团队共享场景建议改用环境变量或服务端代理。

接口：`POST /project/:dir/drafts`（mcode 模式 → 入队并返回 `{id, job, instruction, queue:"mcp"}`；api 模式直接写稿）、`GET /jobs`、`GET /jobs/:id`、`POST /jobs/:id/cancel`、`POST /project/:dir/provider/test`。
MCP 队列由技能包的 `sb.mjs serve --mcp` 提供（10 个工具，见 SKILL.md）；sidecar 启动时自动拉起，MCP 不可用会自动退回「复制指令」模式，并在界面说明原因。
平台模式的系统提示词直接取 CLI 的规则表（`sb.mjs spec wording --json` 的简体字表 + 国语词对照），所以模型产出的稿子与门禁口径一致。

### 自动发现技能包（不再需要设 SB_CLI）

sidecar 会按顺序找 sb.mjs：环境变量 SB_CLI → 工作台同级 skills/storybook-studio → 工作台里面
→ 上一级 / 再往上几级 → plugins/*/skills/* → node_modules → ~/StorybookStudio/skills。

所以只要把技能包解压成下列任一布局，就直接能跑：
- <workbench>/skills/storybook-studio
- <workbench>/../skills/storybook-studio
- <workbench>/storybook-studio

真係搵唔到先手动指定（Windows cmd）：

    set SB_CLI=D:\path\to\storybook-studio\scripts\sb.mjs

## 粤语配音：两条路线（Windows 没 Python 也能配）

| 路线 | 命令 | 前提 |
|---|---|---|
| A edge-tts（默认） | node scripts/sb.mjs tts --dir <JOBDIR> | 装得到 Python3 + edge-tts |
| **B MiniMax TTS** | node tools/tts-minimax.mjs --dir <JOBDIR> | 只需要 MiniMax key，**不用 Python** |

路线 B 做的事：读 pages.json → 按【角色】切段 → 每段调 adapters/minimax-tts.mjs 出 mp3
→ 按页用 ffmpeg 合并成 NN.mp3 → 再跑 sb.mjs sync 生成同源 NN.srt / NN.txt 并做时长自检。

凭据（与出图共用同一把 MiniMax key）：

    set SB_IMAGE_API_KEY=sk-xxxx      # 或 MINIMAX_API_KEY
    set SB_TTS_BASE_URL=https://api.minimax.chat
    set SB_TTS_MODEL=speech-02-hd

粤语声线（voice_id）：Cantonese_GentleLady（默认旁白）/ Cantonese_KindWoman / Cantonese_PlayfulMan /
Cantonese_CuteGirl / Cantonese_ProfessionalHost（M、F）。
旁白按 pages.json 的 voices 映射角色，其余角色按出现顺序轮换。

> 路线 B 只支持粤语（pages.json 的 lang=yue）；国语稿请用 edge-tts 或其他后端。

## 自备 API 后端（key 不经过浏览器）

工作台支持两种后端，都可以用「自己的 key」，而且 key 可以完全唔经过浏览器：

| 用途 | 环境变量 | 说明 |
|---|---|---|
| 写稿（LLM） | SB_LLM_BASE_URL / SB_LLM_API_KEY / SB_LLM_MODEL | 起 sidecar 时注入。浏览器「平台 API」模式留空字段就自动走它；填了则以浏览器填的为准。/health 的 llm 段会显示是否已配置 |
| 生图 | SB_IMAGE_BASE_URL / SB_IMAGE_API_KEY / SB_IMAGE_MODEL | 配合 adapters/ 下的适配器使用 |

适配器（契约一致：读参数文件 → 落盘 {out}）：

| 适配器 | 目标 | 备注 |
|---|---|---|
| adapters/platform-image.mjs | 平台图像接口 | 需账户有购买额度（至少 100 credits 预授权） |
| adapters/minimax-image.mjs | MiniMax image_generation（image-01） | 返回 JPEG，适配器用 ffmpeg 转成真 PNG |
| adapters/openai-image.mjs | OpenAI 兼容 /v1/images/generations | 可用 SB_IMAGE_BODY_TEMPLATE 自定义请求体（占位 prompt / size / model） |

出图命令（串行，一次一页，已有画面自动跳过）：

    node scripts/sb.mjs images --dir <JOBDIR> \
      --arg-template config/platform-image.template.json \
      --cmd "node adapters/minimax-image.mjs --args-file {args_file} --out {out}"

注意：sb.mjs images 会校验落盘图片的尺寸与比例（与 pages.json 的画幅偏差超过 2% 即判失败）。

## 写稿通道（sidecar 直连，不走插件）

网页点「写稿」→ sidecar 直接调 LLM（读 `.sb-llm-key`）→ 落盘 `pages.json` → 跑门禁 → 页面自动刷新。**不经 MCode 插件。**

- 自备 key 直连（现行主线路径）：key 放喺仓库根目录嘅 `.sb-llm-key`，或设环境变量 `SB_LLM_API_KEY` / `SB_LLM_BASE_URL` / `SB_LLM_MODEL`
- 技能包 CLI：`sb.mjs serve --mcp`（11 个工具，stdio 或 `--http 5179`），供助手/外部 MCP client 调同一套流水线
- 原本的 MCode 插件接单扩展（每 30 秒查队列、派子 Agent）**已弃用**，封装归档在 `OLD-FILE/`，不入库

## 平台生图后端（已接好，等额度）

`sb.mjs images` 现在支持 `--arg-template`：脚本按模板把提示词写进 `prompts/args/NN.json`，
命令里用 `{args_file}` 引用——提示词全文不进对话，重跑也不用重发。

现成的一对（都在本目录）：

| 文件 | 作用 |
|---|---|
| `config/platform-image.template.json` | 平台参数模板（`requests[].prompt/aspect_ratio/area/output_format`） |
| `adapters/platform-image.mjs` | 适配器：调平台生图 → 拿 node_id → 取直链 → 下载到 `{out}` |

界面里填两处即可：**参数模板路径** = `config/platform-image.template.json`，
**出图后端命令模板** = `node adapters/platform-image.mjs --args-file {args_file} --out {out}`。

> 当前状态：链路已验证到「平台应答」这一步，平台返回 **需要至少 100 credits 或等值计划额度**——
> 这是账户额度问题，不是流程问题。充值后即可出图；或改用本地后端（见 setup.md 的本地生图配方）。
> 换别的平台只需换适配器脚本，CLI 不用动。

