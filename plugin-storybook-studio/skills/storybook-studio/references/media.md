# 画面 / 声音 / 字幕规格（查参数读这一份）

## 一、画幅与尺寸

| aspect | 比例 | 720p | 1080p | 适配 |
|---|---|---|---|---|
| horizontal（默认） | 16:9 | 1280×720 | 1920×1080 | 教室投影 |
| vertical | 9:16 | 720×1280 | 1080×1920 | 移动端竖屏 |
| square | 1:1 | 720×720 | 1080×1080 | 方形画册 |
| classic | 4:3 | 960×720 | 1440×1080 | 经典绘本 |
| portrait43 | 3:4 | 720×960 | 1080×1440 | 竖版画册 |

尺寸 = 成片尺寸，aspect × resolution 三处必须完全一致，容差 2%，长边 ≤1920，全片同尺寸。串行出图 + 立即落盘，禁止并行生成。

## 二、画风目录（14 种，全片锁一个，默认 kidsbook）

| id | 名称 | 适用题材 |
|---|---|---|
| kidsbook ★默认 | 儿童绘本 | 童话 / 习惯 / 情绪 / 生活故事 |
| crayon | 蜡笔手绘 | 低龄（3-4 岁）、手作感 |
| watercolor | 水彩绘本 | 自然 / 动植物 / 生活常识 |
| healing-animation | 治愈手绘动画 | 自然风景、安静治愈的故事 |
| fairytale | 童话梦幻 | 睡前故事 / 想象类 |
| chibi | Q 版萌系 | 固定小主角的连续系列故事 |
| silhouette | 剪影画书 | 安静 / 夜晚 / 睡前 |
| flatheat | 暖心扁平 | 习惯养成 / 认知启蒙 |
| guochao | 国潮插画 | 中国传统题材 / 节日故事 |
| collage | 拼贴绘本 | 认知启蒙 / 食物 / 动物 |
| claymation | 黏土定格 | 温馨冒险 / 玩具题材 |
| papercut | 剪纸风 | 民间故事 / 传统节气 |
| gouache | 丙烯厚涂 | 自然四季 / 情绪表达 |
| retro | 复古经典 | 经典童话 / 晚安故事 |

**禁用画风**：木刻 / 表现主义 / 霓虹 / 立体主义 / 像素——对低龄过于刺激或看不懂。
**版权边界**：画风使用中性原创描述，不复刻第三方 IP 角色，不复刻在世艺术家个人风格。

## 三、音色 / 语速 / 角色配方（edge-tts，默认粤语）

edge-tts 的粤语音色只有三个，其余角色靠语速与音高派生：

| 音色 ID | 声线 | 适用场景 |
|---|---|---|
| zh-HK-HiuMaanNeural ★默认 | 温暖女声 | 自然讲述 / 睡前 / 治愈 / 亲情类课文 |
| zh-HK-HiuGaaiNeural | 年轻清亮女声 | 低年级趣味故事、拟人主角 |
| zh-HK-WanLungNeural | 沉稳男声 | 中高年级科普探索、爸爸 / 哥哥角色 |

| 角色类型 | 音色 | 参数配方 | 效果 |
|---|---|---|---|
| 旁白（默认） | HiuMaan | rate 按年龄档，pitch +0Hz | 温暖亲切 |
| 女童（小女孩） | HiuGaai | pitch +16~20Hz、rate +2~4% | 清亮俏皮 |
| 男童（小主角） | WanLung | pitch +16~20Hz | 正太童声 |
| 妈妈 / 老师 | HiuMaan | pitch +4~6Hz、rate -6~10% | 温暖不腻 |
| 青年男（爸爸 / 哥哥） | WanLung | rate -3% | 阳光清爽 |
| 沉稳爷爷 / 长者 | WanLung | pitch -8~12Hz、rate -10~14% | 慈祥长者 |

**语速 `--rate`**：3-4 岁 -15% · 4-6 岁 -10% · 6 岁以上 -5%。粤语每字比国语慢（实测 14 字 4.8s ≈ 0.34s/字），0.18s/字的自检下限很宽，不会误杀。
**音调 `--pitch`**：默认 +0Hz；女声 +4~8Hz、男声 -6Hz 左右更接近自然讲述。

**要国语版**：`sb.mjs init --lang zh`（或把 `pages.json` 的 `lang` 改成 `"zh"`），音色自动切回：

| 音色 ID | 声线 |
|---|---|
| zh-CN-XiaoxiaoNeural | 温暖女声 |
| zh-CN-XiaoyiNeural | 活泼女声 |
| zh-CN-YunxiNeural | 阳光男声 |
| zh-CN-YunxiaNeural | 童趣男声 |
| zh-CN-YunjianNeural | 浑厚男声 |
| zh-CN-YunyangNeural | 专业男声 |

**国语版角色配方（`--lang zh` 时用，音色池为免费端点实测的 6 个；基频为同句式实测中位数，梯队：童声 > 女声 > 男声 > 长者）**：

| 角色类型 | 音色 | 参数配方 | 实测基频 | 效果 |
|---|---|---|---|---|
| **女童（小女孩）** | Xiaoyi | pitch +16~20Hz、rate +2~4% | ≈320Hz | 清亮俏皮小女孩 |
| **男童（小男孩 / 小主角）** | Yunxia | pitch +16~20Hz | ≈317Hz | 正太童声 |
| 温柔妈妈 / 老师 | Xiaoxiao | pitch +4~6Hz、rate -6~10% | ≈222Hz | 温暖亲切 |
| 活泼年轻女配角 | Xiaoyi | pitch +4~8Hz | — | 卡通感 |
| 青年男（爸爸 / 哥哥） | Yunxi | rate -3% | ≈142Hz | 阳光清爽 |
| 沉稳爷爷 / 长者 | Yunjian | pitch -8~12Hz、rate -10~14% | ≈113Hz | 慈祥长者 |
| 憨厚成年男 | Yunyang | pitch +4~8Hz | — | 播音嗓 |
| 温暖旁白（女） | Xiaoxiao | rate -5% | — | 默认，最自然 |
| 阳光旁白（男） | Yunxi | rate -3% | — | 与童声 / 女声区分度高 |

（edge-tts 的 `--pitch` 只收单值，所以代码里存的是区间中值，文档保留区间与基频。）

**声线纪律**：同片配音角色 ≤6 个、同页不超过 4 个；主角与旁白声线差异最大；没有专用音色时按参数配方实现。
写稿先列角色表（性别/年龄/性格）→ 按声线矩阵匹配 → `pages.json` 顶层 `voices` 映射 → narration 用【角色】标记分段（未标记归旁白）。角色名繁简互通：【媽媽老師】与【妈妈老师】解析到同一角色。
**走平台 TTS（路线 B）也要挑粤语音色**：合成完按同号落盘 `NN.mp3`，再跑 `sb.mjs sync` 生成字幕。

## 四、字幕与音画

| 项 | 规范 |
|---|---|
| 断行 | 按标点自动断行：横版每行 ≤16 字、竖版 ≤12 字，最多 3 行；白字黑描边 |
| 拼音注音 | 粤语稿**默认不带**（粤语注音是粤拼 jyutping，给粤语稿配国语拼音是错的）；国语稿**默认带**（视频 ASS 逐字 \pos 定位 + 课件 CSS `<ruby>` 逐字）。`--ruby` / `--no-ruby` 强制开关，pages.json 写 `"pinyin": true/false` 可锁定。**机器注音会错**，多音字必须人工复核，见第六节 |
| 字幕安全区 | 竖版底部留白 20%（避开移动端播放器控制区）；横版 12% |
| 背景乐 | 按意境匹配六档（gentle/calm/dreamy/lullaby/playful/cheerful），**默认音量 0.10** 垫底；全片连续播放不在页间重新起头；教师自选放 `JOBDIR/bgm.mp3` 即覆盖。选曲与署名见第五节 |
| 页时长 | 旁白时长 + 尾留 1.0s；无旁白页按 `--scene-seconds`（默认 4s） |
| 时长自检 | 音频时长 ≥ 字数 × 0.18s，异常自动重试一次，仍不过非 0 退出；禁止绕过自检手工放置音频 |
| 单一事实源 | 修改旁白/字幕必须改 pages.json 中对应页的 narration，重新生成 txt、TTS 与 SRT 后再渲染 |

## 五、垫乐（背景乐）：选曲、音量与署名

### 六档情绪曲（内置在 `scripts/bgm/`）

| mood | 曲目 | 听感与适配 |
|---|---|---|
| gentle | Wallpaper | 轻柔吉他铃音，散文式叙事 / 温情日常 |
| calm | Gymnopedie No 1 | 极慢极静钢琴，夜晚 / 星空 / 安静场景 |
| dreamy | Dreamy Flashback | 梦幻氛围，云朵 / 彩虹 / 飞翔 |
| lullaby | Music for Manatees | 柔和慢板长音，摇篮 / 入睡 / 团圆收尾 |
| playful | Monkeys Spinning Monkeys | 儿童跳绳曲，蹦跳 / 追逐 / 搞笑 |
| cheerful | Fluffing a Duck | 轻快滑稽进行曲，节日 / 庆祝 / 热闹 |

**选曲优先级**：`pages.json` 顶层 `mood` 字段（写讲稿时按意境声明，最准）→ 旁白文本关键词启发式（笑/跳/追→playful，睡/夜/月→calm，云/飞/彩虹→dreamy，摇篮/宝贝→lullaby，节日/烟花→cheerful）→ 默认 gentle。
查当前会放哪首：`node sb.mjs bgm --dir <JOBDIR>`。

### 音量为什么要压到 0.10

实测（ffmpeg volumedetect）：旁白 `NN.mp3` 峰值 **-9.0 dB**，内置曲目原样峰值 **0.0 dB**、均值 -12.0 dB。
按 0.35 混音（-9.1 dB 增益）后，垫乐峰值落到 **-9.1 dB**——与旁白峰值几乎持平，音乐和人声一样响，会明显压住旁白，孩子就听不清讲故事。
所以默认改为 **0.10**：垫乐峰值约 -18 dB，落在人声下方约 9 dB，属于"垫底不压人声"。需要更明显可用 `--bgm-volume 0.2`，上限 0.5。

### 署名义务

内置曲目均为 Kevin MacLeod（incompetech.com）作品，**CC BY 4.0**（可商用，需署名）。对外发布或分发视频时，片尾或描述里必须保留：

`Music: <曲目名> - Kevin MacLeod (incompetech.com), Licensed under CC BY 4.0`

`sb.mjs bgm` 会直接打印当前该署哪一行。教师自选音乐（`JOBDIR/bgm.mp3`）授权自负。

### 没有内置曲目时的兜底

技能包里的 mp3 没跟过来（同步丢失等），`sb.mjs bgm --dir <JOBDIR> --synth` 会用代码合成同情绪档的绵长垫乐（和弦铺底 + 五声音阶随机游走，无打击乐，循环友好）写到 `JOBDIR/bgm.mp3`，**无第三方授权负担**。

## 六、国语注音的复核与纠正（仅 `--ruby` 开启时才需要）

国语稿默认带注音，这一节自动适用；粤语稿默认不带，需要临时加国语注音时才用 `--ruby`。
两个引擎都会在多音字上出错，且错的不是同一处：

| 词 | 正确 | pinyin-pro | pypinyin |
|---|---|---|---|
| 背着 | bēi zhe | bèi zhe ✗ | bèi zhuó ✗ |
| 重重的（壳） | zhòng zhòng de | chóng chóng de ✗ | zhòng zhòng de ✓ |

结论：**机器注音一律要人工复核**，不要指望换个引擎就对了。

纠正办法是在 `pages.json` 顶层加 `pinyin_fix`，键是词、值是逐字拼音（空格分隔），键值长度不一致会被忽略（宁可不改也不要错位）：

```json
"pinyin_fix": { "背着": "bēi zhe", "重重的": "zhòng zhòng de" }
```

改完重跑 `render` / `html` 即可，视频与课件同时生效。

引擎优先级：`pinyin-pro`（Node 原生，`doctor --install` 可装）→ `pypinyin`（需 python3 + pypinyin）→ 都没有则关闭注音并在输出里提示。

## 七、环境体检（`sb.mjs doctor`）

| 项 | 缺失后果 | 补法 |
|---|---|---|
| ffmpeg / ffprobe | 渲染、课件图片压缩全断 | `doctor --install`（ffmpeg-static / ffprobe-static，装到 `SB_DEPS`） |
| 拼音引擎 | 只影响 `--ruby`（国语注音）那条路；默认粤语路线不需要 | `doctor --install` 补 pinyin-pro |
| edge-tts | 走不了配音路线 A | `doctor --install`（直连 PyPI 超时会自动走镜像兜底）；实在装不上就走路线 B（任意后端落盘 + `sync`） |
| 中文字体 | 字幕渲染成方块 | 装 fonts-noto-cjk，或设 `SUBTITLE_FONT` |

探测顺序不绑定任何平台：环境变量 `FFMPEG_PATH` / `FFPROBE_PATH` → 本地静态二进制 → 系统 PATH。

## 八、出图 / 配音后端适配表（平台无关）

本技能只认**落盘契约**，不绑定任何平台：

| 环节 | 契约 | 可用后端举例 |
|---|---|---|
| 出图 | 提示词在 `prompts/NN-<style>.md`；成品落盘 `JOBDIR/NN.png`，比例 = aspect | image-generation 技能、平台图像生成工具、任意本地图像 CLI |
| 配音（路线 A） | `sb.mjs tts` 自带 edge-tts | `pip install edge-tts` |
| 配音（路线 B） | 任意后端合成后按同号落盘 `NN.mp3`，再 `sb.mjs sync` 生成 srt/txt | 平台语音合成工具、其他 TTS CLI |

已验证的平台出图参数（示例，其他后端按自家文档换）：`aspect_ratio` 传 `16:9`（与 pages.json 的 aspect 一一对应）、`area` 传 `1K`/`2K`、`output_format` 传 `png`、`n=1`（一次一页，串行）。付费后端通常要求调用前账户有足够额度，额度不足会直接拒绝——这时只能占位或换后端，不要用代码画图顶替。
生图模型对**英文提示词**更稳：`pages[].visual_en` + `sb.mjs prompts --lang en` 会产出全英文提示词。

后端偏好英文提示词时：页面加 `visual_en` 字段，再用 `sb.mjs prompts --lang en`。
换后端不影响下游——渲染与课件只读 `pages.json` 与落盘产物。
