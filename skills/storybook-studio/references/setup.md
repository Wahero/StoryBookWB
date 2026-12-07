# 环境 / 产物 / 故障（部署与排障读这一份）

## 一、本地环境技术栈要求

### 必需项

| 组件 | 最低版本 | 干什么 | 装法（Linux / macOS / Windows） |
|---|---|---|---|
| Node.js | ≥18（实测 22 可用） | 跑 `sb.mjs` | 官方安装包 / `nvm install 22` / `winget install OpenJS.NodeJS.LTS` |
| ffmpeg + ffprobe | 5.x+ | 音频拼接、字幕烧录、课件图压缩 | `apt install ffmpeg` / `brew install ffmpeg` / `choco install ffmpeg`；或 `sb.mjs doctor --install` 装静态包到 SB_DEPS |
| 中文字体 Noto Sans CJK TC/HK | — | 字幕不出豆腐块；繁体粤语稿必须用 TC/HK 字形 | `apt install fonts-noto-cjk` / `brew install --cask font-noto-sans-cjk` / Windows 装 Noto Sans CJK TC |
| 生图后端（外部能力） | — | 每页插画，不在技能包内 | 平台图像生成工具 / 本地 CLI / image-generation 技能；**不能用代码画图顶替** |
| Python 3 + edge-tts | Python ≥3.8 / edge-tts 最新 | 粤语配音（路线 A） | 跑 `sb.mjs doctor --install`：装进 `SB_DEPS/python`（默认 `~/.cache/storybook-studio/python`，持久且不被系统清理），自动按 镜像→直连 兜底；手动装：`pip install --target ~/.cache/storybook-studio/python edge-tts` |

### 可选项

| 组件 | 用途 | 缺了会怎样 |
|---|---|---|
| pinyin-pro（Node 原生） | 只服务国语版 `--ruby` 拼音注音 | 国语稿自动降级为无注音；`doctor --install` 补（装到 SB_DEPS） |
| 内置 6 首 BGM（`scripts/bgm/`） | 垫乐 | `sb.mjs bgm --dir <JOBDIR> --synth` 代码合成兜底，无第三方授权负担 |
| pypinyin | 备用注音引擎 | 优先级低于 pinyin-pro，没有就不用 |

### 资源

- **网络**：只有配音（edge-tts）与出图需要联网；`render` / `html` / `check` 全离线可跑。
- **磁盘**：约 50MB。依赖装 `SB_DEPS`（默认 `~/.cache/storybook-studio`，可用环境变量改），不污染技能包。
- **GPU**：不需要。渲染走 CPU ffmpeg，720p 3 页约 11s。

### 一分钟自检

```bash
node scripts/sb.mjs doctor     # 全绿即可开工
node scripts/sb.mjs spec env   # 技术栈清单速查
```

## 一之二、本地生图后端（把额度换成算力）

`sb.mjs images` 把逐页出图脚本化：它只认「提示词 → `NN.png` 落盘」这个契约，任何本地后端都能接，接入只要一条命令。

```bash
node scripts/sb.mjs images --dir <JOBDIR> --cmd "<命令模板>"
```
占位符：`{file}` 提示词记录文件、`{prompt_file}` 纯正文提示词文件、`{prompt}` 正文全文、`{n}` 页码、`{out}` 目标图路径、`{dir}` 项目目录。

### 硬件门槛

| 模型 | 显存 | 授权 | 适合 |
|---|---|---|---|
| FLUX.1-schnell | 12-16GB（GGUF 量化可到 8GB） | Apache-2.0，可商用 | 4 步出图、最快，画质够绘本，首选 |
| FLUX.1-dev | 24GB+（量化 12GB） | **非商用**许可 | 画质最好；学校或商用需另购许可 |
| SDXL base + refiner | 8-12GB | OpenRAIL++-M | 生态最成熟、可挂 LoRA 固定画风 |
| Qwen-Image | 20GB+ | Apache-2.0 | 中文理解强、角色一致性更好 |
| Kolors | 10GB+ | 按其开源协议 | 中文场景理解好 |

速度参考（1024×1024，单张）：RTX 4090 上 SDXL 约 3-8 秒、FLUX 约 15-30 秒；Apple Silicon 走 MPS 可用但慢数倍；纯 CPU 不建议。

### 三种接法

**1. diffusers 自写脚本（最省事）**
```python
# gen.py <prompt_file> <out>
import sys, torch
from diffusers import AutoPipelineForText2Image
pipe = AutoPipelineForText2Image.from_pretrained(
    "black-forest-labs/FLUX.1-schnell", torch_dtype=torch.bfloat16).to("cuda")
prompt = open(sys.argv[1], encoding="utf-8").read()
pipe(prompt=prompt, num_inference_steps=4, width=1280, height=720).images[0].save(sys.argv[2])
```
```bash
node scripts/sb.mjs images --dir <JOBDIR> --cmd "python gen.py {prompt_file} {out}"
```

**2. ComfyUI API**：`--cmd "python comfy_call.py {prompt_file} {out}"`，脚本里 POST `http://127.0.0.1:8188/prompt`，workflow 从固定 JSON 读。

**3. A1111 / Forge API**：`--cmd "python a1111.py {prompt_file} {out}"`，脚本里 POST `/sdapi/v1/txt2img`。

### 什么时候切、切过去要多久

技能不预设后端：没定本地模型时先用平台把一本书跑通（验证分镜、粤语稿、画风），**画风与角色一致性定型后再评估本地模型够不够格**。切换成本极低——只要 `--cmd` 填上本地命令即可，不用改 `pages.json`，已有画面默认跳过，不用重出。

### 三个要点

- **用英文提示词**：SDXL/FLUX 对中文理解弱。先 `sb.mjs prompts --lang en`（英文画风描述 + `visual_en` + 英文锁定尾巴），再 `sb.mjs images`。
- **一次一页串行**：并发会爆显存、画风也会漂；脚本本身就是串行的。
- **省算力三开关**：已有画面默认跳过（只重出点名的页用 `--only 03,04`）、`--dry-run` 先看命令、比例与落盘自动校验，错了直接拦，不会把错比例的图混进成片。

## 一之三、与 WorkBuddy 原包（storybook-kit）的资产对照

> **2026-12-06 起：原包 `storybook-kit技能包_…/` 已由仓库移除**，完整副本归档在 `OLD-FILE/`（不入库）。
> 下表保留作对照，说明每一项资产迁移到了哪里 —— 全部在本技能包内，没有丢东西。

| 原包资产 | 现在的位置 | 状态 |
|---|---|---|
| 画风 14 种（styles.md） | `sb.mjs` 的 STYLES + `media.md` 第二节 | ✓ 全在；`flatheal` 已加别名 `flatheat`，旧 pages.json 也能认 |
| 内置 BGM 6 首（assets/bgm/） | `scripts/bgm/` | ✓ 全在，CC BY 4.0 署名保留 |
| 角色声线矩阵 9 档（SKILL.md） | `sb.mjs` 的 VOICE_PRESETS_ZH（9 档）+ `media.md` 第三节配方表（含实测基频） | ✓ 全在；粤语版另配 6 档 zh-HK |
| story-rules.md（七军规/记忆点/分龄/字幕） | `craft.md` 讲稿军规 + `media.md` 字幕规范 | ✓ 已拆解重写 |
| visual-rules.md（画面铁律 6 条） | `craft.md` 视觉五铁律（第 5 条并入第 4 条「角色锁进画风 + 跨页一致」） | ✓ 已拆解重写 |
| early-literacy.md（教育依据/分级/朗读参数） | `references/literacy.md` | ✓ 已补回（写稿定档时才读） |
| teaching-methodology.md（筛选/四层法/三阶段/红线） | `references/teaching.md` | ✓ 已补回 |
| 12 个脚本 | `scripts/sb.mjs` + `scripts/lib/` 模块（13 个子命令） | ✓ 功能全在，命令化了 |

## 一之三、技能包代码结构

```
scripts/
  sb.mjs              入口：导入各模块 + 运行时依赖探测 + 13 个 cmd* + HELP
  lib/util.mjs        通用工具：配色 / 退出 / 子进程 / 字符串与文件工具
  lib/options.mjs     规格常量与派生：画幅 / 画风 / 音色 / 年龄档 / 规模 / 曲目 / 六组字段规格 + 内置条目拼装
  lib/rules.mjs       措辞规则（纯数据）：粤语词对照 / 简体专用字表 / 繁体提示
  lib/catalog-io.mjs  选项目录的落盘约定：目录位置 / 文件读写 / 原子写
  lib/effective.mjs   生效清单：三层合并结果与基于它的查表（resolveStyleId / sizeOf / styleEntry…）
  lib/catalog.mjs     选项目录子系统：预检 / 导入 / 快照 / 回滚 / 五条命令
  lib/args.mjs        后端参数模板渲染（递归支持嵌套结构，给平台后端用）
  lib/production.mjs  参数模板与批量生产（template / batch）
```

依赖方向单向无环：`util → options → effective → catalog → sb.mjs`（catalog-io / rules / args / production 为旁支）。
**数据只有一份**：画风/画幅/音色/曲目等常量都在 `options.mjs`，catalog 的内置清单由它拼装；
前端（workbench sidecar）与原型都不再自带副本，一律从 CLI 的 `spec --json` / `spec wording --json` 取。

### 批量与参数模板

```bash
sb.mjs template save  --name <名称> [--dir <JOBDIR>] [--scope global|project]   # 存模板（只含配置，不含分镜与标题）
sb.mjs template list  [--dir <JOBDIR>] [--json]
sb.mjs template apply --name <名称> [--dir <JOBDIR>]                              # 套到目标项目
sb.mjs batch --plan <计划.json> [--out <目录>] [--dry-run] [--json]                # 批量建项目并跑流水线
```
计划文件：`{ "template": "名称", "projects": [{ "title": "…", "page_count": 12, "script": [{ "narration": "…", "visual": "…" }] }], "steps": ["init","prompts","check"] }`。
失败的那本会被隔离，不影响其它本。

## 二、产物约定

```
JOBDIR/
  pages.json                唯一事实源
  NN.png / NN.jpg           第 N 页画面
  NN.mp3 / NN.srt / NN.txt  旁白音频 / 句级字幕 / 字幕源文本
  bgm.mp3                   可选，教师自选即覆盖默认垫乐
  prompts/NN-<style>.md     出图提示词（可复现）
  prompts/prompts.json      --bundle 生成：所有提示词一次读完
  prompts/args/NN.json      --emit-args 生成：后端参数文件（提示词不进上下文）
  <主题>.mp4                成片（按 pages.json 的 title 命名）
  <主题>.html               互动课件（单文件离线）
```

## 三、失败处理

- **图像后端不可用 / 额度不足** → 付费后端常直接返回「需要至少 N credits 或对应计划额度」。把这句话原样转达给用户（充值 / 换后端 / 换免费引擎），并说明画面只能是占位——不要用代码画图顶替，占位色块不能当交付物
- **edge-tts 不可用** → 走路线 B（外部合成后落盘 NN.mp3，再 `sb.mjs sync`）
- **拼音引擎不可用**（pypinyin 与 pinyin-pro 都没有）→ 粤语稿不受影响（本来不用拼音）；国语稿自动降级为无注音，跑 `doctor --install` 补 pinyin-pro
- **内置垫乐缺失**（技能包里的 mp3 没跟过来）→ 跑 `sb.mjs bgm --dir <JOBDIR> --synth` 生成代码合成的兜底垫乐
- **中文字体缺失**（`fc-list :lang=zh` 为空）→ 渲染前会显形，提示装 fonts-noto-cjk
- **素材本身有知识性错误** → 先告诉用户，不照着画（为好懂而讲错是最严重的事故）
- **对话里出现真实危机信号** → 不干预不说教，温和转介（12355；紧急 120/110），暂停制作任务

## 四、token 成本控制（每本书的实际开销）

一本 12 页绘本，模型上下文的真实开销（cl100k 精确计数）：

| 阶段 | 开销 | 能否再压 |
|---|---|---|
| 技能触发读 SKILL.md | ≈4.2K token | 已瘦到 ≈2.7K（产物树与故障表挪进 setup.md，按需才读） |
| 写稿读 references/craft.md | ≈3.7K | 写稿必需，已是唯一必读 reference |
| 每页提示词 | 259 token × 12 = ≈3.1K | **本来要过两遍**（模型读一遍 + 再贴进后端参数）→ 用 `prompts --emit-args` 直送，提示词全文不进对话，省掉两遍共 ≈6.2K |
| 模型写 pages.json | ≈1.9K | 一次性写完，已是最省 |
| doctor / check / render 输出 | ≈0.5K | 脚本化，已最省 |

已做的三处压缩：脚本化查表（`sb.mjs spec` 不让模型重写 14 段画风）、提示词直送后端（`--emit-args`）、SKILL.md 只留决策信息（细节挪 reference 按需读）。
