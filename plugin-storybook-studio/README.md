# 绘本工作台 · 写稿接单员（MCode 插件）

让绘本工作台的写稿队列**全自动**：你在网页点「排队给助手写稿」，插件每 30 秒查一次队列，
发现新任务就派一个子 Agent 去写稿、落盘、跑门禁，网页自动刷新。

**空闲时零模型调用** —— 查队列是插件里的本地定时器，不是模型轮询。

---

## 1. 它解决什么问题

| 旧做法 | 本插件 |
|---|---|
| 复制指令 → 粘贴到助手 → 助手写稿 → 回来刷新 | 网页点一下，30 秒内自动接单，网页自己刷新 |
| 空闲时每 3 分钟唤醒一次模型（≈9,000 token/小时） | **0 token**（定时器回调不调模型） |
| 助手要人开口才动 | 派子 Agent（\`ctx.agent.spawn\`）自动动手 |

---

## 2. 安装（3 步）

### 第 1 步：让工作台跑在本机

写稿队列、\`pages.json\`、MCP server 都在本机，所以工作台要跑在**同一台机器**：

\`\`\`bash
cd workbench
npm install        # 首次
npm run sidecar    # 另开一个终端，保持运行（127.0.0.1:5178）
\`\`\`

### 第 2 步：装插件

把这个包解压到你的 MCode 插件目录，或用「插件管理 → 本地插件」导入：

- 默认位置：\`~/.minimax/plugins/storybook-studio/\`
- 或解压到工作台里：\`<workbench>/plugins/storybook-studio/\`（放在工作台里面，队列目录会自动认到，不用填路径）

装完重启 MCode（或重新加载插件）。

### 第 3 步：确认接线

在插件目录里跑一次自检（不需要模型）：

\`\`\`bash
node tools/mcp-stdio-client.mjs sb_draft_jobs '{"status":"pending"}'
\`\`\`

看到 \`{"jobs": [...]}\` 就说明 MCP server 找得到你工作台的队列。

---

## 3. 怎么用

1. 网页打开工作台 → 分镜页 → 填主题 → 点 **「排队给助手写稿」**
2. 插件每 30 秒查一次队列，发现新任务就派子 Agent 接单
3. 子 Agent：\`sb_draft_claim\` 领取 → 按 skill 规范写稿 → \`sb_draft_submit\` 交稿（自动跑门禁）
4. 交稿后网页轮询到 \`done\`，**自动刷新分镜**
5. 页面上的「取消任务」仍然有效（取消后插件不会接这一单）

> 门禁里「缺画面 / 缺配音」属正常（那两步未做）；若有 **wording / story** 类 FAIL，
> 子 Agent 会改稿重交（最多两次），并在汇报里照实写出 FAIL 条目。

---

## 4. 目录怎么定位（一般不用管）

插件的 MCP server 按这个顺序找队列：

1. 环境变量 \`SB_JOBS_DIR\` / \`SB_PROJECTS_DIR\`（\`storybook-studio.mcp.json\` 里的 \`env\` 字段可填绝对路径）
2. 探测本机 sidecar：\`http://127.0.0.1:5178/jobs\`（sidecar 在跑就自动问到队列在哪）
3. 从插件目录向上找 \`.workbench-data\` / \`.storybook-studio\`

所以**把插件解压到工作台目录里，或让 sidecar 开着**，都不用手填路径。

---

## 5. 包内结构

\`\`\`text
storybook-studio/
├── .minimax-plugin/plugin.json      # 插件清单（含 hooks 声明）
├── storybook-studio.mcp.json        # MCP server 声明（stdio → sb.mjs serve --mcp）
├── icon.png                         # 插件图标
├── hooks/
│   ├── hooks.json                   # { "modules": ["./register.tsx"] }
│   ├── register.tsx                 # 扩展入口：定时查队列 + 派子 Agent
│   └── state.ts                     # 会话状态（busyJob / agentId）
├── skills/storybook-studio/         # 技能包（SKILL.md + references + scripts）
│   └── scripts/sb.mjs               # 同一个 CLI：serve --mcp 就是 MCP server
├── tools/mcp-stdio-client.mjs       # 自检/调试用的小客户端
└── README.md
\`\`\`

MCP 工具（11 个）：\`sb_draft_create\` / \`sb_draft_jobs\` / \`sb_draft_claim\` / \`sb_draft_submit\` /
\`sb_draft_fail\` / \`sb_pages\` / \`sb_check\` / \`sb_spec\` / \`sb_wording\` / \`sb_project_list\` /
\`sb_log\`（写接单器日志到 \`logs/extension.log\`）。

门禁判定只有一份实现：\`sb_draft_submit\` 调 \`sb.mjs check --json\`，唔会另写一套规则。

---

## 6. 已知限制

- **扩展代码要宿主跑**：\`hooks/register.tsx\` 由 MCode 宿主编译运行；本包只保证结构与官方
  quickstart 一致（MCP server 部分已实测通过，扩展部分需在你的客户端里跑起来才算验证）。
- **官方「投稿上架」不接受带 Extension 的插件**；本插件定位是**本机自用**，不走市场。
- **网页与 sidecar 要同机**：队列与 \`pages.json\` 在本机，插件靠 MCP 工具读写。
- 页面若开在 Chrome 里访问 \`127.0.0.1\`，官方建议改用 MCode 内置浏览器预览与验收。
