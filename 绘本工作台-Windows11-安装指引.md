# 绘本工作台 · Windows 11 安装指引

> 目标：喺 Windows 11 上装好绘本工作台（网页 + sidecar + MCP 写稿队列 + 插件），做到「网页点一下 → 助手接单 → 自动落盘 → 页面自己刷新」。
>
> 说明：呢份指引基于代码审阅 + 官方文档写成；我嘅环境係 Linux 沙箱，**Windows 实机未跑过**，但代码已按 Windows 路径修好（pip 脚本目录、python/py 探测、系统字体目录）。

---

## 0. 需要准备

| 项 | 要求 | 检查 |
|---|---|---|
| Node.js | 18 或以上（带 npm） | 打开 cmd 跑 `node -v` |
| Python | 3.10+（只给 edge-tts 配音用；冇可以跳过，用其他 TTS 后端） | `python --version` |
| 中文字体 | Windows 11 自带「微软正黑体」；**建议另装 Noto Sans CJK TC**（否则繁体字幕可能出豆腐块） | 见第 6 节 |
| 磁盘 | ~300MB（依赖 + 字体 + 出图缓存） | — |

---

## 1. 解压两样东西

建议放同一个目录，方便相对路径：

你实际的目录（已验证可用）：

    D:\AI\@project\StoryBookWB\
    ├─ plugin-storybook-studio\    ← 插件（内含技能副本：skills\storybook-studio\scripts\sb.mjs）
    └─ workbench\workbench\        ← 工作台（sidecar + 前端）

**技能包放喺插件目录里面都 OK** —— 插件包里自带一份技能副本，
sidecar 同 doctor.mjs 都识自动搵到（认 plugin-storybook-studio\ 这种摆法）。

也可以另外解压 storybook-studio.zip，摆成下面任一位置：
- <工作台>\skills\storybook-studio
- <工作台>\..\skills\storybook-studio
- <工作台>\storybook-studio

**关键**：技能包放喺「工作台嘅上一层」嘅 skills\storybook-studio —— sidecar 会自动搵到佢，**唔使再设 SB_CLI**。
（自动搵找顺序：SB_CLI 环境变量 → 工作台同级 skills\storybook-studio → 工作台里面 → 上一级 → plugins\* → node_modules → ~/StorybookStudio\skills）

重要：解压 **plugin-storybook-studio.zip** 时，要确保 **\.minimax-plugin\plugin.json** 在解压出来的**第一层**（不是多套一层目录）。

---

## 2. 装工作台依赖

打开 cmd：

    cd /d D:\AI\@project\StoryBookWB\workbench\workbench
    npm install

（首次运行 `start-workbench.cmd` 也会自动跑这一步。）

---

> **Windows 编码提醒**：.cmd 文件要用**纯英文/ASCII**（cmd.exe 按系统 ANSI/GBK 代码页读 .cmd，
> 中文会变乱码并被当成命令执行）；.ps1 要存成 **UTF-8 带 BOM**（PowerShell 5.1 只认 BOM）。
> 本包的 start-production.cmd 已是纯 ASCII，start-production.ps1 已是 UTF-8 BOM + CRLF。

### 2.4 最省事：一键启动（推荐）

    workbench\scripts\start-production.cmd      ← 直接双击这个
    # 或 PowerShell：.\scripts\start-production.ps1

它会自动：关掉占住 5178 的旧 sidecar → 装依赖（缺才装）→ 构建前端到 dist → 起服务 → 开浏览器
（http://127.0.0.1:5178）。

---

### 2.5 单进程模式（唔使开 vite）

新版 sidecar 会直接伺服构建好的前端，所以**只需要一个进程、一个网址**：

    cd D:\AI\@project\StoryBookWB\workbench
    npm install          # 第一次（或更新依赖后）
    npm run build        # 构建前端到 dist/（一次就够，代码改了再 build）
    node .\sidecar\server.mjs

然后开 **http://127.0.0.1:5178** —— 呢个就系正式网页（构建版，功能同开发版一样）。

端口速记：**5173 = vite 开发版（有热更新，开发时用）｜5178 = sidecar（后端 + 构建版网页）｜5179 = MCP server**。

---

## 3. 体检技能包

> **逐行执行**：每行一条命令，**唔好连说明文字一齐贴入 cmd**（贴错会变成 node 去加载一段中文，当成模块名 → MODULE_NOT_FOUND）。

**最简单（唔使填路径）**：在工作台目录跑

    node .\tools\doctor.mjs --install

（若你嘅工作台係旧版、冇 tools\doctor.mjs，就直接用插件里嘅技能副本：）

    node "D:\AI\@project\StoryBookWB\plugin-storybook-studio\skills\storybook-studio\scripts\sb.mjs" doctor --install

它会自动找技能包；找不到会如实话你知，并列出「应该放在哪」。

想自己看路径（PowerShell）：

    node .\tools\doctor.mjs --where

或者直接全盘搜（PowerShell）：

    Get-ChildItem -Path "D:\AI" -Filter sb.mjs -Recurse -File -ErrorAction SilentlyContinue | Select-Object -ExpandProperty FullName

技能包必须放在下面任一位置（sidecar 与 doctor.mjs 共用同一份查找逻辑）：

    <工作台>\skills\storybook-studio\scripts\sb.mjs        ← 推荐
    <工作台>\..\skills\storybook-studio\scripts\sb.mjs
    <工作台>\storybook-studio\scripts\sb.mjs
    <工作台上一级的上一级>\skills\storybook-studio\scripts\sb.mjs
    <任意上级目录>\plugin-storybook-studio\skills\storybook-studio\scripts\sb.mjs   ← 插件自带技能副本

`--install` 会把 ffmpeg / edge-tts 等装到 `%USERPROFILE%\.cache\storybook-studio`（可用 `SB_DEPS` 改）。
期望看到：ffmpeg ✓、ffprobe ✓、edge-tts ✓、中文字体 ✓。

> Windows 上 `python` 而唔系 `python3`、pip 脚本装喺 `Scripts\` 唔系 `bin\` —— 技能包已按 Windows 路径处理。

---

## 3.5 Windows 上用 cmd 还是 PowerShell？

PowerShell（你看到的蓝色窗口就係）同 cmd 语法唔同。以下係 PowerShell 版：

| 目的 | cmd | PowerShell |
|---|---|---|
| 找 sb.mjs | for /r "D:\AI\@project\StoryBookWB" %i in (sb.mjs) do @echo %i | Get-ChildItem -Path "D:\AI\@project\StoryBookWB" -Filter sb.mjs -Recurse -File | Select-Object -ExpandProperty FullName |
| 切目录 | cd /d D:\path | Set-Location "D:\path" |
| 设环境变量 | set SB_LLM_API_KEY=sk-xxx | $env:SB_LLM_API_KEY="sk-xxx" |
| 起工作台 | scripts\start-workbench.cmd | .\scripts\start-workbench.ps1 |
| 查状态 | scripts\start-workbench.cmd --check（不支持） | .\scripts\start-workbench.ps1 -Check |
| 停进程 | taskkill /PID xxx /F | Stop-Process -Id xxx |

执行策略报错（"running scripts is disabled"）用：

    powershell -ExecutionPolicy Bypass -File .\scripts\start-workbench.ps1

路径含 @ 时一定要加引号，而且 @ 前面的反斜杠唔可以少：D:\AI\@project\StoryBookWB

### 3.2 没 Python 也能配粤语（Windows 最省事嘅路）

体检如果显示「edge-tts 缺失 → Python was not found」，有两条路：

**路线 B（推荐，唔使 Python）**：用你嘅 MiniMax key 出粤语配音

    set SB_IMAGE_API_KEY=sk-xxxx
    node .\tools\tts-minimax.mjs --dir "<项目目录>"
    node "<技能包路径>\sb.mjs" sync --dir "<项目目录>"

第一句出每页 NN.mp3（粤语声线），第二句生成同源 NN.srt / NN.txt 并做时长自检。

**路线 A（想用 edge-tts）**：装 Python（**唔好用 Microsoft Store 嘅 python 别名**）

    winget install Python.Python.3.12
    # 装完重开终端；再到 设置 → 应用 → 高级应用设置 → 应用执行别名 → 把 python.exe / python3.exe 关掉
    node "<技能包路径>\sb.mjs" doctor --install

**字体**：体检显示 Microsoft YaHei 表示你部机冇「微软正黑体」。装 Noto Sans CJK TC（免费）最稳，
或设 SUBTITLE_FONT 指向一个存在的字体文件（例如 C:\Windows\Fonts\msjh.ttc，若存在）。

## 4. 装插件（写稿接单员）

### 4.1 主路径：MCode 插件管理

1. 打开 MCode → 插件管理 → 本地插件 / 导入插件
2. 选 `plugin-storybook-studio.zip`
3. 装完重载插件（或重启 MCode）

装好后 MCP 工具 `sb_draft_create / sb_draft_jobs / sb_draft_claim / sb_draft_submit / sb_draft_fail / sb_pages / sb_check / sb_spec / sb_wording / sb_project_list` 就会出现。

### 4.2 保底路径：手动配 MCP（唔用插件也行）

编辑 `%USERPROFILE%\.minimax\mcp.json`：

    {
      "mcpServers": {
        "storybook-studio": {
          "type": "stdio",
          "command": "node",
          "args": ["C:\\Users\\<你的用户名>\\StorybookStudio\\skills\\storybook-studio\\scripts\\sb.mjs", "serve", "--mcp"],
          "enabled": true,
          "timeout": 30000
        }
      }
    }

效果：MCP 工具一样可用；写稿自动化改用「助手接单」路径（网页排队 → 你讲一句「接单」→ 助手落盘 → 页面自动刷新）。

---

## 5. 起工作台

双击 `workbench\scripts\start-workbench.cmd`，会开两个窗口（sidecar + 前端）：

    前端    http://127.0.0.1:5173
    sidecar http://127.0.0.1:5178

想用服务端默认写稿后端（页面「平台 API」留空即用，key 唔经过浏览器），先设环境变量再起：

    set SB_LLM_BASE_URL=https://api.deepseek.com/v1
    set SB_LLM_API_KEY=sk-xxxx
    set SB_LLM_MODEL=deepseek-flash
    workbench\scripts\start-workbench.cmd

（永久生效：`系统属性 → 环境变量 → 新建`；PowerShell 用 `$env:SB_LLM_API_KEY="sk-xxxx"`。）

---

## 6. 字幕字体（繁体字要留意）

字幕用 libass 渲染，Windows 上走 DirectWrite，靠**字体族名**找字体。技能包已按优先级找：
`Microsoft JhengHei`（微软正黑体）→ `Noto Sans CJK TC` → `Microsoft YaHei`。

- 想要最稳：装 **Noto Sans CJK TC**（免费，Google Fonts），装完重跑 `doctor` 应该显示「Noto Sans CJK TC」
- 也可以直接指定字体文件路径（env）：
  `set SUBTITLE_FONT=C:\Windows\Fonts\msjh.ttc`
- 出现豆腐块（方框）＝ 字体缺字，先装字体再重跑 render

---

## 7. 出图（可选，用你自备 key）

    set SB_IMAGE_API_KEY=sk-xxxx
    set SB_IMAGE_BASE_URL=https://api.minimax.chat
    set SB_IMAGE_MODEL=image-01

出图命令（路径含空格要加引号）：

    node "%SB_CLI%" images --dir "<项目目录>" ^
      --arg-template "C:\Users\<你的用户名>\StorybookStudio\workbench\config\platform-image.template.json" ^
      --cmd "node C:\Users\<你的用户名>\StorybookStudio\workbench\adapters\minimax-image.mjs --args-file {args_file} --out {out}"

页面「画面」步填同一条命令就变成点一下出图。

---

## 8. 自检清单（逐条跑）

    node -v
    cd /d C:\Users\<你的用户名>\StorybookStudio\workbench
    node scripts\verify.mjs          # sidecar 自检，应 29/29
    node scripts\smoke-queue.mjs     # 队列闭环，应 9/9
    node tools\mcp-stdio-client.mjs sb_draft_jobs   # MCP 接线，应看到 {"jobs": [...]}

浏览器打开 http://127.0.0.1:5173 → 分镜页 → 填主题 → 点「排队给助手写稿」。

---

## 9. 常见坑

| 症状 | 原因 / 解法 |
|---|---|
| 搵唔到 node | 装 Node.js 18+ 后要重开终端（PATH 未刷新） |
| npm install 报权限 | 用 `npm install` 而唔好加 sudo；或用 `npm config set cache C:\npm-cache` |
| 路径含空格/中文 令命令报错 | 命令行参数一律用双引号包住 |
| edge-tts 唔见 | 跑 `doctor --install`；或先 `pip install edge-tts` |
| 字幕出豆腐块 | 装 Noto Sans CJK TC；或设 `SUBTITLE_FONT=C:\Windows\Fonts\msjh.ttc` |
| 5178 端口被占 | `netstat -ano | findstr :5178` 睇占用进程；或设 `SB_PORT=5180` |
| 页面开唔到 | sidecar 窗口睇下有无报错；`node sidecar\server.mjs` 手跑一次 |
| MCP 工具唔见 | 查 `%USERPROFILE%\.minimax\mcp.json` 有没有写错路径；`/mcp` 命令可以查、`/doctor` 可以诊断 |
| 插件装完但队列读唔到 | 插件 MCP server 会探测 `http://127.0.0.1:5178/jobs` 找队列 → **sidecar 必须开着**且在同一台机 |

---

## 10. 一句话流程

    装 Node → 解压三样东西 → npm install → doctor --install
    → 装插件（或手配 mcp.json）→ start-workbench.cmd
    → 网页点「排队给助手写稿」→ 助手接单 → 自动落盘 + 页面自动刷新
