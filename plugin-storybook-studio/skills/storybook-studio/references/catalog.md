# 选项目录（catalog）规格与 CLI 需求

> 面向**实现者与模型**的规格书。人读的导入指引与 README 在工作区 `output/` 目录。
> 目标：六组选项（画幅 / 画风 / BGM / 声线 / 声音后端 / 输出格式）都能靠**导入外部档**扩充，不必改代码、不必等发版。

## 一、总则

### 1.1 文件格式

| 格式 | 用途 | 适用组 |
|---|---|---|
| **JSON**（正式格式） | 全部六组 | 全部 |
| **极简文字档** | 描述型条目（每行一条） | 画风 / 声线 / BGM |

### 1.2 顶层结构

单组档：

```json
{
  "version": 1,
  "group": "style",
  "entries": [
    { "id": "chalk", "name": "粉笔画", "fit": "复古课本 / 黑板故事",
      "prompt": "粉笔黑板画风，粗白线条，黑板绿底，儿童手绘感",
      "promptEn": "chalk on blackboard style, thick white chalk lines, green board, childlike hand-drawn feel" }
  ]
}
```

多组档（一次导入多组）：

```json
{
  "version": 1,
  "groups": {
    "style":  [ { "id": "chalk", ... } ],
    "voice":  [ { "id": "narrator_warm", ... } ],
    "bgm":    [ { "id": "music_box", ... } ]
  }
}
```

- `version` 必填，当前只接受 `1`；未来版本号递增，旧版仍可读。
- `group` 与 `groups` 二选一；`group` 取值：`aspect` / `style` / `bgm` / `voice` / `sound` / `format`。
- `entries` 必填数组，可为空（空档合法，导入后无变化）。

### 1.3 通用字段

| 字段 | 类型 | 必填 | 规则 |
|---|---|---|---|
| `id` | string | ✅ | `^[a-z][a-z0-9_-]*$`，≤32 字符；组内唯一；小写蛇形或短横线 |
| `name` | string | ✅ | 显示名，1-24 字；不与内置项同名冲突（同 id 才是覆盖） |
| `desc` | string | ⭕ | 一句话说明，≤60 字 |
| `fit` | string | ⭕ | 适用题材，≤40 字（画风/BGM 尤其有用） |
| `op` | string | ⭕ | 仅 `"remove"`：从生效清单移除该 id（不做字段合并） |
| `source` | string | ❌ | **运行时注入**，导入档不要写；取值 `builtin` / `global` / `project` |
| `overridable` | bool | ❌ | **运行时注入**，内置项为 `true`（可被覆盖） |

**未知字段**：给警告不阻断（防止用户写错字段名后静默失效）。
**未提供字段**：覆盖内置项时按**深度合并**处理——用户没写的字段保留内置值（只改名字不会把画风的 `prompt` 冲掉）。

### 1.4 极简文字档语法

只支持画风 / 声线 / BGM 三组（描述型）：

```
# 井号开头是注释，空行忽略
chalk | 粉笔画 | 复古课本 / 黑板故事
narrator_warm | 温暖旁白 | 女声，语速 -10%
music_box | 音乐盒 | 温柔童话
```

规则：
- 每行 `id | 名称 | 说明`，用**半角竖线 + 空格**分隔；说明里不能再出现 `|`；
- 字段顺序固定：id → name → desc；只给前两段也可（`id | 名称`），说明留空；
- 极简档只能表达 `id`/`name`/`desc`，**不能**表达画风的 `prompt` 等结构化字段 → 导入后仍需 JSON 档补齐，否则该条目标记为「待补全」（见 §5 预检码 `E-CAT-012`）。

## 二、六组字段规格

### 2.1 画幅 aspect

| 字段 | 类型 | 必填 | 规则 |
|---|---|---|---|
| `id` `name` | string | ✅ | 通用规则 |
| `fit` | string | ⭕ | 适用场景，≤40 字 |
| `ratio` | number | ✅ | 宽高比，0.3 ≤ ratio ≤ 3.0，最多 3 位小数 |
| `w720` `h720` | int | ✅ | 720p 档像素；长边 ≤1920 |
| `w1080` `h1080` | int | ✅ | 1080p 档像素；长边 ≤1920 |

**一致性校验**：`ratio ≈ w720/h720` 且 `ratio ≈ w1080/h1080`，容差 0.005；两档比例必须相同。
**内置参照**：horizontal 16:9（1280×720 / 1920×1080）、vertical 9:16、square 1:1、classic 4:3、portrait43 3:4。

### 2.2 画风 style

| 字段 | 类型 | 必填 | 规则 |
|---|---|---|---|
| `id` `name` | string | ✅ | 通用规则 |
| `fit` | string | ⭕ | 适用题材，≤40 字 |
| `prompt` | string | ✅ | **中文画风描述**，≤120 字；只写视觉特征与材质，不写人物外貌与情节 |
| `promptEn` | string | ⭕ | **英文画风描述**，≤200 字符；缺失时 `--lang en` 回退到中文并给警告 |

**约束**：
- 锁定尾巴（"非真人照片"那段）由脚本统一追加，**导入档不要写 tail**；
- 不得要求画面出现文字（"带标题""带文字"一律违规，预检拦下）；
- 低龄禁用的画风关键词（霓虹 / 立体主义 / 像素 / 木刻 / 表现主义）命中时给警告，不阻断（导入者可能有正当理由）。

### 2.3 BGM bgm

| 字段 | 类型 | 必填 | 规则 |
|---|---|---|---|
| `id` `name` | string | ✅ | 通用规则 |
| `fit` | string | ⭕ | 情绪适配，≤40 字 |
| `file` | string | ✅ | 音频路径：相对技能包 `scripts/bgm/` 或绝对路径；也可只写文件名（项目内 `bgm.mp3`） |
| `duration` | number | ⭕ | 秒（用于预估循环与总时长） |
| `license` | string | ⭕ | 授权标识，如 `CC BY 4.0`；**留空 = 用户自备、授权自负** |
| `attribution` | string | ⭕ | 署名行原文；内置格式：`Music: <曲目> - <作者> (<站点>), Licensed under <许可>` |

**约束**：`attribution` 为空且 `license` 为空时，界面与渲染报告必须显示「授权自负」提示；对外发布时提醒补署名行。

### 2.4 声线 voice

| 字段 | 类型 | 必填 | 规则 |
|---|---|---|---|
| `id` | string | ✅ | 角色名或角色代号（作为 `pages.json.voices` 的键） |
| `name` | string | ✅ | 显示名，≤24 字 |
| `voice` | string | ✅ | 音色 id，如 `zh-HK-HiuMaanNeural`、`zh-CN-XiaoxiaoNeural` |
| `rate` | string | ⭕ | 语速，默认 `0%`；格式 `[+-]\d+%` |
| `pitch` | string | ⭕ | 音高，默认 `+0Hz`；格式 `[+-]\d+Hz` |
| `desc` | string | ⭕ | 听感描述，≤40 字 |
| `baseFreq` | int | ⭕ | 实测基频 Hz（参考用，不参与计算） |
| `lang` | string | ⭕ | `zh-HK` / `zh-CN` / `en-US`…；界面按绘本语言筛选用 |
| `backend` | string | ⭕ | 默认 `edge-tts`；其他后端填其 id（见 2.5） |

**内置参照**：粤语 6 档（zh-HK 三音色派生）、国语 9 档（zh-CN 六音色 + 参数配方）。
**角色名繁简互通**：`媽媽老師` 与 `妈妈老师` 解析到同一条；导入档里的 `id` 建议用繁体。

### 2.5 声音后端 sound

| 字段 | 类型 | 必填 | 规则 |
|---|---|---|---|
| `id` `name` | string | ✅ | 通用规则 |
| `kind` | string | ✅ | `platform` / `local` / `cli` |
| `command` | string | ⭕ | `kind` 为 `local`/`cli` 时必填；命令模板 |
| `argsTemplate` | string | ⭕ | 参数模板文件路径（JSON），供平台后端用 |
| `desc` | string | ⭕ | 说明，≤60 字 |
| `placeholders` | array | ❌ | 该后端支持的占位符白名单（不写则用全局白名单） |

**命令模板占位符（全局白名单）**：`{prompt_file}` `{prompt}` `{text}` `{voice}` `{rate}` `{pitch}` `{n}` `{out}` `{dir}`。
**安全约束**：命令里出现白名单之外的占位符 → 预检拦下；执行前界面必须显示完整命令并要求用户确认（后端命令等于本地执行权）。

### 2.6 输出格式 format

| 字段 | 类型 | 必填 | 规则 |
|---|---|---|---|
| `id` `name` | string | ✅ | 通用规则 |
| `type` | string | ✅ | `video` / `html` / `markdown` / `prompts` / `audio` / `text` |
| `ext` | string | ⭕ | 扩展名（不含点），默认按 `type` 取 |
| `desc` | string | ⭕ | 说明，≤40 字 |
| `default` | bool | ⭕ | 是否默认勾选，默认 `false`（video/html 为 `true`） |
| `note` | string | ⭕ | 使用提示（如「需先跑 prompts」） |

**用途**：交付物清单（成片 / 课件 / 分镜讲稿 / 提示词包 / 朗读稿 / 教师手册）可由外部档扩展。

## 三、合并与生效规则

### 3.1 三层来源

| 层 | 位置 | 优先级 |
|---|---|---|
| 项目级 | `<JOBDIR>/catalog/*.json` | 最高 |
| 全局级 | `~/.storybook-studio/catalog/*.json` | 中 |
| 内置 | 技能包内置常量 | 最低 |

同层多档按**文件名排序依次导入**，后者覆盖前者。

### 3.2 合并算法

1. 取内置清单 → 依次叠加全局档 → 依次叠加项目档；
2. 同 id：**深度合并**（逐字段覆盖，用户未提供的字段保留低层值）；`op: "remove"` 则从生效清单移除该 id（不进入合并，直接剔除）；
3. 生效条目带上 `source`（来自最高的那一层）与 `overridable`（内置项 true，用户项 false——用户项默认不可被更低层覆盖，但同层后导入的可以）；
4. **移除是单向的**：项目层可以移除内置项；内置层无法"移除"全局项（层级决定）。

### 3.3 生效清单的读取

- `sb.mjs spec <what> --json` 返回**合并后的生效清单**（不是内置清单），每条带 `source` / `overridable` / `sourceFile`；
- 未安装任何 catalog 时，返回值与现在**完全一致**（向后兼容，回归必须验证）。

## 四、导入流程（CLI 契约，待实现）

```
sb.mjs catalog validate --file <档> [--scope global|project] [--dir <JOBDIR>]
    只校验不落盘，输出预检报告

sb.mjs catalog import  --file <档> [--scope global|project] [--dir <JOBDIR>] [--dry-run]
    预检 → 快照 → 合并写入 → 输出变更摘要

sb.mjs catalog list     [--scope global|project] [--json]
    看生效清单（含来源标注）

sb.mjs catalog export  [--scope global|project] --out <档>
    把当前生效清单导出成一个档（团队共享用）

sb.mjs catalog rollback [--scope global|project] [--snapshot <id>]
    回滚到某次导入前的快照
```

**快照**：每次 import 前把目标目录的现状复制到 `<目录>/.snapshots/<ISO时间戳>/`，并写一个 `meta.json`（时间、来源档、变更条数）。回滚 = 用快照覆盖现状。

**原子性**：先写临时文件（`.tmp`）再改名；中途失败不留下半成品，已有清单不受影响。

**幂等**：同一份档重复导入，生效清单结果一致（第二次报告「无变化」）。

## 五、预检清单与错误码

| 码 | 级别 | 条件 | 提示要点 |
|---|---|---|---|
| E-CAT-001 | 阻断 | JSON 解析失败 / 顶层结构不对 | 指明行号与期望结构 |
| E-CAT-002 | 阻断 | `version` 不支持 | 当前支持 version=1 |
| E-CAT-003 | 阻断 | `group`/`groups` 取值未知 | 列出六组合法取值 |
| E-CAT-004 | 阻断 | 缺必填字段 | 字段名 + 期望类型 |
| E-CAT-005 | 阻断 | `id` 非法（正则/长度/首字符） | 给出 id 规则 |
| E-CAT-006 | 阻断 | 数值越界（ratio/rate/pitch/duration） | 给出取值范围与格式 |
| E-CAT-007 | 阻断 | 比例与像素不一致 | 给出三者的期望关系 |
| E-CAT-008 | 阻断 | 引用的文件不存在（bgm file / argsTemplate） | 给出相对路径解析结果 |
| E-CAT-009 | 阻断 | 命令含白名单外占位符 | 列出允许的占位符 |
| E-CAT-010 | 警告 | 同 id 覆盖已有条目 | 列出将被覆盖的字段差异 |
| E-CAT-011 | 警告 | 出现未知字段 | 字段名（多半是拼错） |
| E-CAT-012 | 警告 | 极简文字档条目缺结构化字段 | 该条目标记「待补全」 |
| E-CAT-013 | 警告 | 画风描述含低龄禁用词 | 木刻/表现主义/霓虹/立体主义/像素 |
| E-CAT-014 | 警告 | 画风描述要求画面出现文字 | 「带标题/带文字/写上字」类描述要改 |
| E-CAT-015 | 警告 | BGM 无 license 与 attribution | 标注「授权自负」，对外发布需自备署名 |
| E-CAT-016 | 提示 | 导入无实际变化 | 报告「无变化」 |

**报告结构**（JSON）：

```json
{
  "ok": false,
  "file": "~/my-styles.json",
  "scope": "global",
  "summary": { "total": 3, "added": 2, "overridden": 1, "removed": 0, "skipped": 0, "problems": 2 },
  "changes": [ { "op": "add", "group": "style", "id": "chalk", "name": "粉笔画" } ],
  "problems": [ { "code": "E-CAT-005", "level": "error", "group": "style", "id": "Bad ID", "field": "id", "message": "id 必须匹配 ^[a-z][a-z0-9_-]*$", "hint": "改成小写字母开头，例如 chalk_board" } ]
}
```

## 六、CLI 需求清单（FR-CAT）

| # | 需求 | 验收 |
|---|---|---|
| FR-CAT-01 | 新增 `sb.mjs catalog` 子命令，含 validate / import / list / export / rollback | 五条命令均可用，`--help` 有说明 |
| FR-CAT-02 | 三层合并 + 深度合并 + `op: remove` | 项目层可覆盖全局与内置；只改 name 时其余字段保留 |
| FR-CAT-03 | `spec <what> --json` 返回**生效清单**，条目带 source / overridable / sourceFile | 六组都能取；未装 catalog 时输出与现状一致 |
| FR-CAT-04 | 预检报告：结构化 JSON + 人类可读两版 | 错误码覆盖 §5 全表 |
| FR-CAT-05 | 导入前自动快照 + 回滚 | 回滚后生效清单与导入前逐字一致 |
| FR-C-CAT-06 | 极简文字档解析器（# 注释、空行、竖线分隔、字段顺序固定） | 三组可用；说明含竖线时明确报错 |
| FR-CAT-07 | 幂等 | 同档重复导入第二次报告「无变化」，生效清单一致 |
| FR-CAT-08 | 原子写 | 注入失败时原文件完好无损 |
| FR-CAT-09 | 不静默丢弃 | 任何被跳过/覆盖/移除的条目都出现在 changes 里 |
| FR-CAT-10 | 错误文案规范 | 中文、可行动、带档名与条目 id |
| FR-CAT-11 | 导入档不得被自动执行 | 含 `command` 的档导入后，执行前仍需用户显式确认 |
| FR-CAT-12 | 现有行为零回归 | 不装 catalog 时，init/prompts/tts/check/render/html 输出与现在一致 |
| FR-CAT-13 | 导出生效清单 | `catalog export` 产出的档可直接被 `catalog import` 读回 |
| FR-CAT-14 | 目录约定 | 全局 `~/.storybook-studio/catalog/`、项目 `<JOBDIR>/catalog/`、快照 `.snapshots/` |

## 七、与前端的关系

| 前端需求 | 依赖的 CLI 能力 |
|---|---|
| 参数面板渲染选项 | FR-CAT-03（生效清单 + source 标注） |
| 「导入选项档」按钮 | FR-CAT-01/04（validate + import + 预检报告） |
| 来源角标（内置/自定义） | FR-CAT-03 的 `source` 字段 |
| 撤销导入 | FR-CAT-05（rollback） |
| 团队共享清单 | FR-CAT-13（export） |
| 输出格式可扩展 | §2.6 的 format 组 + FR-CAT-02 |

详见 `PRD_绘本工作台前端_v1.md` §5.4 / §7.10 / §13。
