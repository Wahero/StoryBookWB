# 有声绘本课件流水线（storybook-kit）

将课文、知识点或班级故事制作为**带烧录中文字幕（含逐字拼音注音）**的有声绘本视频与互动 HTML 课件，服务于幼儿园小班至小学六年级（约 3–12 岁）的阅读教学与主题班会场景。图像处理、字幕与视频渲染在本地完成；旁白默认使用免费云端 edge-tts 合成，最终 HTML 课件为单文件离线交付。

## 脚本路径（每次会话第一步）

本 skill 的脚本在本 SKILL.md 所在目录的 `scripts/`；shell 工作目录是用户工作区（沙箱），**必须使用绝对路径**：

```bash
KIT_DIR="<本 SKILL.md 所在目录>"   # 形如 .../kids-storybook-studio/skills/storybook-kit
```

## 环境准备（手动方式，仅 ensure-env 失败时参考）

渲染依赖 **ffmpeg + ffprobe**（字幕合成、时长探测、分段拼接、背景乐混音）：

1. 检测：`ffmpeg -version` 与 `ffprobe -version`。
2. 均可用 → 直接使用。
3. 缺失 → 安装静态二进制（不修改系统环境）：
   ```bash
   WS=/Users/<user>/.workbuddy/binaries/node/workspace
   mkdir -p "$WS" && cd "$WS" && npm init -y >/dev/null 2>&1
   npm install ffmpeg-static ffprobe-static pinyin-pro --no-audit --no-fund
   mkdir -p "$WS/.bin"
   ln -sf "$WS/node_modules/ffmpeg-static/ffmpeg" "$WS/.bin/ffmpeg"
   ln -sf "$WS/node_modules/ffprobe-static/bin/darwin/arm64/ffprobe" "$WS/.bin/ffprobe"
   export PATH="$WS/.bin:$PATH"
   ```
   注意：`ffprobe-static/bin/darwin/arm64/ffprobe` 为 x86_64 二进制，经 Rosetta 可正常运行；若出现 `exec format error`，检查软链是否误指向 `bin/linux/`。
4. 语音合成依赖 edge-tts（免费云端引擎）：旁白文本会发送至语音服务；不要直接提交学生姓名、联系方式或其他可识别个人身份的信息，班级故事先做匿名化处理。首次使用前安装至隔离虚拟环境：
   ```bash
   /Users/<user>/.workbuddy/binaries/python/versions/3.13.12/bin/python3 -m venv /Users/<user>/.workbuddy/binaries/python/envs/default
   /Users/<user>/.workbuddy/binaries/python/envs/default/bin/pip install edge-tts
   ```
5. **拼音注音依赖 pinyin-pro**（随步骤 3 安装到工作区 node_modules）：用于字幕逐字拼音与多音字消歧；缺失时视频字幕自动降级为无拼音模式并在输出中提示。
6. 每次 Bash 调用渲染/预检脚本前都带上 `export PATH="$WS/.bin:$PATH"`（shell 状态不跨调用保留）。

## 环境一键就绪（每次会话先跑一次）

,
### 环境一键就绪（每次会话先跑一次；幂等，已就绪项秒级跳过）

```bash
node "$KIT_DIR/scripts/ensure-env.mjs"          # 只检测
node "$KIT_DIR/scripts/ensure-env.mjs" --install  # 自动安装缺失项（仅首次下载）
```

覆盖 ffmpeg/ffprobe（跨平台自动探测：env FFMPEG_PATH → 系统 PATH → 工作区 ffmpeg-static 包内二进制）、pinyin-pro、edge-tts。**Windows/Linux 同样适用**：渲染脚本自带探测与 Windows 中文字体（微软雅黑等），无需任何 PATH 预配置； subtitles 字体可用环境变量 SUBTITLE_FONT 指定。已就绪的环境重跑只需数秒——不要重复执行 npm 安装步骤。

## 落盘约定（先建任务目录，一次生成 = 一个 job 目录）

所有过程文件与交付物必须收敛在同一个任务目录内，避免散落：

```bash
DEV="<空间根>/<任务名>-dev"        # 例: ~/WorkBuddy/work/storybook-class-dev
mkdir -p "$DEV"
node "$KIT_DIR/scripts/workspace.mjs" new --topic "<主题>" --root "$DEV"
```

→ 在任务目录下建 `<主题>-<时间戳>/`，打印绝对路径 **JOBDIR**。所有文件收敛在 JOBDIR 内，两位页号 NN 同号绑定：

```
<JOBDIR>/
  pages.json              ← 讲稿分镜（唯一事实源）：{style, title, mood, pages:[{n, narration, visual}]}
                             （n 写 1 或 "01" 都行，所有脚本先归一化为两位 NN；mood 顶层可选：gentle/playful/calm/dreamy/lullaby/cheerful）
  validate-manifest.mjs 输出见 scripts/（pages.json 与图片/音频/字幕资源一致性门禁）
  NN.png                  ← 第 N 页画面（图像生成后立即落盘）
  NN.jpg                  ← 压缩版（互动 HTML 用）
  NN.mp3                  ← 第 N 页旁白（edge-tts，含时长自检）
  NN.srt                  ← 第 N 页句级时间轴字幕（自动生成）
  NN.txt                  ← 第 N 页旁白文本（= 字幕源，逐字一致）
  bgm.mp3                 ← 可选：教师自选背景乐（放此处则优先使用）
  scenes/seg_NN.mp4       ← 渲染中间段（自动生成）
  .subs/                  ← 字幕断行临时文件（自动生成）
  <主题>.mp4              ← 最终视频（主题命名，如 小云朵去旅行.mp4）（含烧录字幕、拼音注音、背景乐）
  <主题>.html             ← 互动版课件（主题命名）（含拼音注音）
```

**同号配对是硬约束**：第 N 页的画面/音频/字幕文本必须使用同一个 NN；配错将导致内容错位且难以发现。页号以 `pages.json` 为唯一来源，禁止依赖目录扫描推断页序；各脚本兼容自然数字页号（如 `1.png`），内部统一按 `01` 处理。

📝 **提示词先落盘再出图（可复现）**：脚本拼装完成后，先把整串提示词写入 `<JOBDIR>/prompts/NN-<画风id>.md`（文件头部记 style / page / attempt / verdict 四个字段），再调图像生成。重出某页时改这一份原文件并递增 `attempt`，不另起新文件——返工时能定位是哪句画面描述导致的错字或走形。

🚫 **禁止用代码修补已生成的位图**：严禁用 PIL / ImageMagick / OpenCV / Canvas / SVG / HTML 叠加等任何方式遮盖、改写已生成画面上的错字或瑕疵——补丁文字的字形、笔触与生图底层不一致，是「打补丁的假图」。出错就改提示词重出。降级路径：①缩短疑似诱导出错的那句 → ②去掉可能被画成文字的元素 → ③换更少细节的构图 → ④生成 2~3 张候选让教师挑。

## 逐页流水线

### 1. 出图 prompt（使用脚本拼装，保证画风一致性）

```bash
node "$KIT_DIR/scripts/build-gen-prompt.mjs" --style "<style_prompt>" --visual "<visual描述>"
```
输出整串用于图像生成。脚本自动追加画风一致性约束段。画风表见 @references/styles.md，画面描述规范见 @references/visual-rules.md，分龄讲稿规范与教育依据见 @references/story-rules.md 与 @references/early-literacy.md，课堂使用设计见 @references/teaching-methodology.md。

📐 **出图尺寸 = 成片尺寸**（`--aspect` × `--resolution` 唯一确定，三处必须完全一致）：

| aspect | 比例 | 720p（默认） | 1080p |
|---|---|---|---|
| `horizontal`（默认，适配教室投影 16:9） | 16:9 | 1280×720 | 1920×1080 |
| `vertical` | 9:16 | 720×1280 | 1080×1920 |
| `square` | 1:1 | 720×720 | 1080×1080 |
| `classic` | 4:3 | 960×720 | 1440×1080 |
| `portrait43` | 3:4 | 720×960 | 1080×1440 |

图像生成保持同宽高比（容差 2%）、短边 ≥ 成片档位、长边 ≤1920、**全片同尺寸**。

🚨 **出图必须串行**：逐页生成，每页**立即落盘为 NN.png** 并确认后再生成下一页。并行生成需事后按关键词匹配页序，存在错位风险且不易发现。
👁 **每页落盘后立即读图核查**（多模态）：画风统一 / 主角特征与设定一致 / 无文字数字乱入（装饰性场景文字按 visual-rules 三级判据处理）/ 人物四肢结构正常 / 主体清晰。不合格修改 visual 重新生成。

### 2. 清单与尺寸预检（出图后、渲染前必跑）

```bash
node "$KIT_DIR/scripts/validate-manifest.mjs" <JOBDIR>
node "$KIT_DIR/scripts/check-images.mjs" <JOBDIR> --aspect horizontal --resolution 720p
```
前者校验 pages.json 的页号、重复项、空字段以及图片/音频/字幕的声明关系；后者读取 manifest 指定的 PNG，校验比例、短边、长边、页间一致性并报告孤儿图片。任一步失败都必须修正后再进入渲染。

### 3. 旁白 + 字幕源（免费）

```bash
node "$KIT_DIR/scripts/run-tts.mjs" "<narration>" --out <JOBDIR>/NN.mp3
printf '%s' "<narration>" > <JOBDIR>/NN.txt
```
- 引擎为 edge-tts（免费云端引擎）。旁白文本会发送至语音服务；涉及学生或班级故事时必须先匿名化，不要提交姓名、联系方式等可识别个人信息。脚本内置**音频时长自检**：合成后校验时长与字数匹配（≥ 字数×0.18s），异常音频自动清理并重试一次，仍不合格以非 0 退出——请勿绕过该自检手工放置音频文件。
- **音色目录**（`--voice`），同一部作品全片锁定一个音色：

| 音色 | 声线 | 适用场景 |
|---|---|---|
| `zh-CN-XiaoxiaoNeural`（默认） | 温暖女声·自然讲述 | 睡前/治愈/亲情类课文 |
| `zh-CN-XiaoyiNeural` | 活泼女声 | 低年级趣味故事、拟人主角 |
| `zh-CN-YunxiNeural` | 阳光男声 | 中高年级科普探索 |
| `zh-CN-YunxiaNeural` | 童趣男声 | 低龄拟人小主角 |
| `zh-CN-YunjianNeural` | 浑厚男声 | 冒险/运动题材 |
| `zh-CN-YunyangNeural` | 专业男声 | 知识讲解类内容 |


### 多角色配音（对话体故事）

对话型故事给每个角色分配不同音色，全片用一套映射：

1. **pages.json 顶层声明 `voices` 映射**（角色名 → 音色与参数）：

```json
"voices": {
  "旁白": { "voice": "zh-CN-YunxiNeural", "rate": "-3%", "pitch": "+0Hz" },
  "小蝌蚪": { "voice": "zh-CN-YunxiaNeural", "rate": "+4%", "pitch": "+18Hz" },
  "乌龟": { "voice": "zh-CN-YunjianNeural", "rate": "-12%", "pitch": "-10Hz" }
}
```

2. **narration 用【角色】标记分段**（未标记文本归「旁白」）：

`"narration": "【旁白】小蝌蚪游哇游。【小蝌蚪】妈妈在哪里呀？【乌龟】我不是你们的妈妈。"`

合成命令（自动分段、段间 0.3s 停顿、输出整页 NN.mp3 + 句级 NN.srt + 清洗标记的 NN.txt）：

```bash
node "$KIT_DIR/scripts/run-tts.mjs" --jobdir <JOBDIR> --page NN
```

非对话页同一条命令照常工作（等价单音色）；旧的单文本 `--voice` 用法保留。

**声线匹配流程**（对话体故事写稿时先做）：① 列出全部角色的性别 / 年龄 / 性格（如「小美：女，5 岁——清亮俏皮」）→ ② 按下表匹配声线（没有完全对应项时取最近同类 + pitch/rate 微调）→ ③ 写入 `voices` 映射，保证主角与旁白声线差异最大。

**角色声线矩阵**（可用音色池为免费端点实测的 6 个；性别 / 年龄差异靠参数配方实现。基频为同句式实测中位数，用于确认梯队：童声 > 女声 > 男声 > 长者）：

| 角色类型 | 音色 | 参数 | 实测基频 | 效果 |
|---|---|---|---|---|
| **女童（小女孩）** | Xiaoyi | pitch +16~20Hz、rate +2~4% | ≈320Hz | 清亮俏皮小女孩 |
| **男童（小男孩 / 小主角）** | Yunxia | pitch +16~20Hz | ≈317Hz | 正太童声，天生可爱 |
| 温柔妈妈 / 老师 | Xiaoxiao | pitch +4~6Hz、rate -6~10% | ≈222Hz | 温暖亲切 |
| 活泼年轻女配角 | Xiaoyi | pitch +4~8Hz | — | 卡通感 |
| 青年男（爸爸 / 哥哥） | Yunxi | rate -3% | ≈142Hz | 阳光清爽 |
| 沉稳爷爷 / 长者 | Yunjian | pitch -8~12Hz、rate -10~14% | ≈113Hz | 慈祥长者 |
| 憨厚成年男 | Yunyang | pitch +4~8Hz | — | 播音嗓 |
| 温暖旁白（女） | Xiaoxiao | rate -5% | — | 默认，最自然 |
| 阳光旁白（男） | Yunxi | rate -3% | — | 与童声 / 女声区分度高 |

听众靠声线区分角色：同片配音角色 ≤6 个、同页不超过 4 个；女童 / 长者等没有专用音色时，按上表用参数配方实现（已实测验证）。

- **语速分档**（`--rate`）：3-4 岁 `-15%`；4-6 岁 `-10%`；6 岁以上 `-5%`。
- **音调**（`--pitch`，默认 `+0Hz`）：女声 `+4Hz`～`+8Hz`、男声 `-6Hz` 左右更接近自然讲述语气。
- **NN.txt 即字幕源**：与 narration 逐字一致，渲染脚本按其烧录字幕；缺失 NN.txt 的页默认无字幕。

### 4. 渲染成片（烧录字幕 + 拼音注音 + 背景乐）

```bash
export PATH="$WS/.bin:$PATH"
node "$KIT_DIR/scripts/render-video.mjs" <JOBDIR> \
  --aspect horizontal --resolution 720p \
  --subtitle on --pinyin on --bgm auto --bgm-volume 0.35 \
  --tail-seconds 1.0 --transition-seconds 0.5 \
  --out 默认 <主题>.mp4
```
- 每页 = 静帧 + 旁白 + 白底适配缩放 + **按标点断行的中文字幕**（白字黑描边，横版每行 ≤16 字、竖版 ≤12 字，最多 3 行）+ 淡入淡出转场。旁白配有句级时间轴（NN.srt）时按句显示字幕。
- **首帧即封面**：第 1 页不做起头淡入，成片第 0 帧就是第 1 页画面——微信等社交分享取视频首帧作封面缩略图，开头黑场会导致"黑封面没人点"；页间转场与收尾淡出不受影响。最终合成强制 `-movflags +faststart`（moov 前置，利于边下边播预览）。
- **拼音注音**（`--pinyin on` 默认）：开启时每个汉字上方显示对应拼音（小字号淡金色，逐字对齐，多音字按词组消歧）。依赖 pinyin-pro；不可用时自动降级为无拼音并在输出提示。高年级（8 岁以上）课件可 `--pinyin off`。
- **背景乐与意境匹配**：六首真实授权轻音乐（内置于 assets/bgm/，CC BY 4.0 署名义务见 assets/bgm/CREDITS.md），按意境选用、绝不千篇一律：

| 情绪档 | 内置曲目（Kevin MacLeod，CC BY 4.0） | 听感与适配 |
|---|---|---|
| gentle | Wallpaper | 轻柔吉他铃音，散文式叙事/温情日常 |
| calm | Gymnopedie No 1（萨蒂曲） | 极慢极静钢琴，夜晚/星空/安静场景 |
| dreamy | Dreamy Flashback | 梦幻氛围，云朵/彩虹/飞翔 |
| lullaby | Music for Manatees | 柔和慢板长音，摇篮/入睡/团圆收尾 |
| playful | Monkeys Spinning Monkeys | 儿童跳绳曲，蹦跳/追逐/搞笑 |
| cheerful | Fluffing a Duck | 轻快滑稽进行曲，节日/庆祝/热闹 |

  `--bgm auto` 的选曲顺序：**pages.json 顶层 `"mood"` 字段**（写讲稿时按意境声明，最准）→ 全部旁白文本关键词启发式（笑/跳/追→playful，睡/夜/月→calm，云/飞/彩虹→dreamy，摇篮/宝贝→lullaby，节日/烟花→cheerful）→ 默认 gentle。教师自选音乐放 `<JOBDIR>/bgm.mp3` 即可覆盖（默认音量 0.35，轻柔垫底不压人声；全片连续播放不在页间重新起头）。
- 页时长 = 旁白时长 + 尾留（默认 1.0s）；无旁白页使用 `--scene-seconds`（默认 4s）。
- **交付前核查输出 JSON 的 `silentPages` 字段必须为空**：非空表示存在被渲染为静音的页面（旁白缺失或损坏），补齐对应 NN.mp3 后重渲。脚本同时输出 `[WARN]` 提示。
- **字幕安全区**：竖版字幕底部留白自动为画面高度的 20%（避开移动端播放器底部控制区）；横版为 12%。
- 🖥 渲染耗时数分钟（与页数、分辨率正相关，拼音注音会增加渲染时间）。`<主题>.mp4` 仅在渲染完成后生成；**命令超时请勿重复执行**，轮询文件出现即可。
- 字幕开关：`--subtitle off`；修改旁白/字幕文本应修改 `pages.json` 中对应页的 `narration`，重新生成 `NN.txt`、TTS 与 SRT 后再渲染，禁止只改中间文件造成课件与视频不一致。

### 5. 互动 HTML（课件标配产物）

```bash
for f in <JOBDIR>/[0-9]*.png; do ffmpeg -y -i "$f" -vf scale=960:-2 -q:v 5 "${f%.png}.jpg"; done
node "$KIT_DIR/scripts/build-html.mjs" --jobdir <JOBDIR>
```
生成 `<JOBDIR>/<主题>.html`（默认按 title 命名）：封面 + 逐页翻页 + 自动朗读 + 重读当前页 + 进度点 + **拼音注音字幕**（HTML 原生 ruby 排版，逐字精确对齐），图片音频内嵌、单文件离线可用，适合课堂大屏与课后分发。

> **交付呈递（强制）**：成品视频与互动课件 HTML 生成后，必须在**同一次 `present_files`** 调用中呈递两者的绝对路径（视频在前，为主推成品）。只把路径写在回复里、或借系统浏览器打开，都算交付失败；`present_files` 之后才能说成品已可查看，且须如实说明是在对话内的预览面板打开。同一份 HTML 被增量修改后要重新呈递。

## 措辞合规自查

交付文档（README/SKILL/讲稿/字幕/课件文案）必须符合「措辞客观化」要求：不含版本演变标记（vN）、开发日期、内部黑话与个人化设定。使用 `node "$KIT_DIR/scripts/check_wording.mjs" <包根目录>` 执行模式扫描，交付前必须通过。

## 规范与已知问题

1. **串行出图 + 立即落盘**，禁止并行生成。
2. **同号配对**：png/mp3/srt/txt 必须同 NN；`pages.json` 为唯一事实源。
3. **渲染超时不重跑**，轮询等主题名视频出现；以脚本输出 JSON 为准，不自行判断文件完整性。
4. **不得虚构产物**：任一步骤失败如实报告；edge-tts 不可用时明确说明旁白步骤阻断，不把静音页冒充完整成片。
5. 出图比例容差 2%（如 1376×768 可接受），但全片尺寸必须一致。
6. 中文字幕字体探测顺序：PingFang.ttc → Hiragino Sans GB.ttc → STHeiti Light.ttc → Songti.ttc；全部缺失时渲染脚本报错退出。
7. 扁平/剪影/极简风格下人物四肢易出现结构异常（多臂/粘连/缺失），读图核查时逐页确认。
8. 拼音注音为机器注音（多音字按词组上下文消歧），课文专用术语、姓名等特殊读音建议教师在交付前复核。
