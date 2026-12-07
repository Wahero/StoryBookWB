// 规格常量与派生：画幅/分辨率/画风/音色/年龄档/规模限制/锁定尾巴/内置曲目。纯数据 + 纯函数。
// 兄弟模块：die —— 打印错误并退出（sizeOf 遇到未知画幅时用）


// 画幅 / 分辨率 / 画风表
export const ASPECTS = {
  horizontal: { label: '16:9 横版 · 教室投影', ratio: 16 / 9 },
  vertical: { label: '9:16 竖版 · 移动端', ratio: 9 / 16 },
  square: { label: '1:1 方版 · 方形画册', ratio: 1 },
  classic: { label: '4:3 经典绘本', ratio: 4 / 3 },
  portrait43: { label: '3:4 竖版画册', ratio: 3 / 4 }
};

export const RES = {
  '720p': { horizontal: [1280, 720], vertical: [720, 1280], square: [720, 720], classic: [960, 720], portrait43: [720, 960] },
  '1080p': { horizontal: [1920, 1080], vertical: [1080, 1920], square: [1080, 1080], classic: [1440, 1080], portrait43: [1080, 1440] }
};

export const STYLES = {
  kidsbook: { name: '儿童绘本', fit: '童话/习惯/情绪/生活故事',
    prompt: '温暖的儿童绘本插画，柔和的水彩与彩铅质感，线条圆润友好，色彩明快但不刺眼，人物表情夸张可爱，背景简洁干净', promptEn: "warm children's picture book illustration, soft watercolor and colored-pencil texture, rounded friendly linework, bright but not harsh colors, exaggerated cute facial expressions, clean simple background" },
  crayon: { name: '蜡笔手绘', fit: '低龄 3-4 岁、手作感',
    prompt: '儿童蜡笔手绘插画，蜡笔笔触明显，纸张纹理可见，色块朴素，造型歪斜可爱', promptEn: "children's crayon drawing illustration, visible crayon strokes, paper grain showing through, naive flat color blocks, charmingly wonky shapes" },
  watercolor: { name: '水彩绘本', fit: '自然/动植物/生活常识',
    prompt: '清透水彩绘本插画，湿画法晕染，颜料自然沉淀，色彩清淡通透，留白呼吸感', promptEn: "translucent watercolor picture book illustration, wet-on-wet blooming washes, natural pigment settling, soft airy palette, generous white space" },
  'healing-animation': { name: '治愈手绘动画', fit: '自然风景、安静治愈的故事',
    prompt: '温柔治愈的手绘动画风格，柔和渐变与细腻笔触，光线温暖，低饱和暖色，安静祥和', promptEn: "gentle soothing hand-drawn animation style, soft gradients and delicate brushwork, warm light, low-saturation warm tones, peaceful quiet mood" },
  fairytale: { name: '童话梦幻', fit: '睡前故事/想象类',
    prompt: '梦幻童话插画，柔和发光与星尘粒子，浅紫与金色点缀，造型轻盈圆润，背景如梦似幻', promptEn: "dreamy fairytale illustration, soft glow and floating dust motes, lilac and gold accents, light rounded shapes, dreamlike background" },
  chibi: { name: 'Q 版萌系', fit: '固定小主角的连续系列故事',
    prompt: 'Q 版萌系插画，大头小身的可爱比例，圆润腮红，动作活泼，表情夸张', promptEn: "chibi illustration, oversized head and tiny body proportions, round blush cheeks, lively bouncing poses, exaggerated expressions" },
  silhouette: { name: '剪影画书', fit: '安静/夜晚/睡前',
    prompt: '剪影画书风格，纯黑剪影人物与物体配明亮背景色块，轮廓清晰，层次分明', promptEn: "silhouette picture book style, solid black figures against flat bright color blocks, crisp readable outlines, layered depth" },
  flatheat: { name: '暖心扁平', fit: '习惯养成/认知启蒙',
    prompt: '暖心扁平插画，大片纯色块，无描边或极简描边，圆角造型，柔和配色', promptEn: "warm flat illustration, large solid color areas, no outline or minimal outline, rounded shapes, gentle palette" },
  guochao: { name: '国潮插画', fit: '中国传统题材/节日故事',
    prompt: '中国风国潮插画，细腻工笔线条与矿物颜料色，纹样对称，云纹与花鸟元素，传统配色', promptEn: "Chinese guochao illustration, fine gongbi linework with mineral pigment colors, symmetrical auspicious patterns, cloud and floral motifs, traditional palette" },
  collage: { name: '拼贴绘本', fit: '认知启蒙/食物/动物',
    prompt: '拼贴绘本风格，剪纸与撕纸肌理，层叠色块，边缘毛糙，童趣朴素', promptEn: "collage picture book style, cut and torn paper textures, layered color blocks, rough edges, childlike and naive" },
  claymation: { name: '黏土定格', fit: '温馨冒险/玩具题材',
    prompt: '黏土定格动画质感，手捏黏土纹理，指痕与轻微变形，棚拍柔光，质感温厚', promptEn: "claymation stop-motion look, hand-shaped clay texture, fingerprints and slight deformation, soft studio lighting, warm tactile surface" },
  papercut: { name: '剪纸风', fit: '民间故事/传统节气',
    prompt: '剪纸艺术风格，层叠镂空纸片，锐利边缘与镂空纹样，单色或双色，平面装饰性', promptEn: "paper-cutting art style, layered carved-out paper sheets, crisp edges, openwork patterns, one or two colors, flat decorative composition" },
  gouache: { name: '丙烯厚涂', fit: '自然四季/情绪表达',
    prompt: '丙烯厚涂插画，颜料堆叠的笔触肌理，饱和但不荧光，色彩厚重，明暗层次丰富', promptEn: "gouache illustration, thick impasto brushstrokes, saturated but never fluorescent colors, heavy color body, rich light and shadow" },
  retro: { name: '复古经典', fit: '经典童话/晚安故事',
    prompt: '复古经典绘本插画，褪色印刷质感，纸黄旧色调，简洁线稿，六十年代童书气质', promptEn: "retro classic picture book illustration, faded print texture, warm yellowed paper tones, simple line art, 1960s children's book feel" }
};

// 画风 id 别名（WorkBuddy 原包写作 flatheal）
// 画风 id 别名：WorkBuddy 原包写作 flatheal，现在叫 flatheat；不认别名会让旧 pages.json 静默回落 kidsbook
export const STYLE_ALIAS = { flatheal: 'flatheat' };

// 画风 id 解析：内置 STYLES → 别名 → catalog 导入的自定义画风（传 dir 才查生效清单）

// 音色表：粤语（默认）/ 国语，繁简角色名互通
// 默认粤语：edge-tts 只有三个 zh-HK 音色，其余角色靠语速/音高派生
export const VOICE_PRESETS = {
  '旁白': { voice: 'zh-HK-HiuMaanNeural', rate: '0%', pitch: '+0Hz', desc: '粵語女聲·溫暖（預設）' },
  '女童': { voice: 'zh-HK-HiuGaaiNeural', rate: '+3%', pitch: '+18Hz', desc: '粵語清亮俏皮' },
  '男童': { voice: 'zh-HK-WanLungNeural', rate: '0%', pitch: '+18Hz', desc: '粵語正太童聲' },
  '媽媽老師': { voice: 'zh-HK-HiuMaanNeural', rate: '-8%', pitch: '+5Hz', desc: '粵語溫暖親切' },
  '青年男': { voice: 'zh-HK-WanLungNeural', rate: '-3%', pitch: '+0Hz', desc: '粵語陽光清爽' },
  '長者': { voice: 'zh-HK-WanLungNeural', rate: '-12%', pitch: '-10Hz', desc: '粵語慈祥沉穩' }
};

// 需要国语版时切回这套（pages.json 的 lang: "zh"）
export const VOICE_PRESETS_ZH = {
  '旁白': { voice: 'zh-CN-XiaoxiaoNeural', rate: '0%', pitch: '+0Hz', desc: '国语女声·温暖' },
  '女童': { voice: 'zh-CN-XiaoyiNeural', rate: '+3%', pitch: '+18Hz', desc: '国语清亮俏皮' },
  '男童': { voice: 'zh-CN-YunxiaNeural', rate: '0%', pitch: '+18Hz', desc: '国语正太童声' },
  '妈妈老师': { voice: 'zh-CN-XiaoxiaoNeural', rate: '-8%', pitch: '+5Hz', desc: '国语温暖亲切' },
  '青年男': { voice: 'zh-CN-YunxiNeural', rate: '-3%', pitch: '+0Hz', desc: '国语阳光清爽' },
  '长者': { voice: 'zh-CN-YunjianNeural', rate: '-12%', pitch: '-10Hz', desc: '国语慈祥沉稳' },
  '阳光旁白男': { voice: 'zh-CN-YunxiNeural', rate: '-3%', pitch: '+0Hz', desc: '国语男声旁白·与童声女声区分度高' },
  '活泼女配角': { voice: 'zh-CN-XiaoyiNeural', rate: '0%', pitch: '+6Hz', desc: '国语卡通感配角' },
  '憨厚成年男': { voice: 'zh-CN-YunyangNeural', rate: '0%', pitch: '+6Hz', desc: '国语播音嗓' }
};

// 繁简角色名互通：旧稿写【妈妈老师】、新稿写【媽媽老師】解析到同一角色
export const ROLE_ALIAS = { '妈妈老师': '媽媽老師', '长者': '長者' };
export function voicePresets(lang) { return lang === 'zh' ? VOICE_PRESETS_ZH : VOICE_PRESETS; }

// 年龄档与规模控制范围
// sentence = 每句字数上限；chars = 每页总字数上限（规模控制的缺省值）；pages = 建议总页数区间
export const AGE_BANDS = {
  '3-4': { sentence: 14, chars: 21, pages: [10, 12], rate: '-15%' },
  '4-5': { sentence: 22, chars: 33, pages: [12, 14], rate: '-10%' },
  '5-6': { sentence: 28, chars: 42, pages: [12, 16], rate: '-10%' },
  '6-8': { sentence: 35, chars: 52, pages: [14, 18], rate: '-5%' },
  '8-10': { sentence: 40, chars: 60, pages: [14, 20], rate: '-5%' },
  '10-12': { sentence: 45, chars: 68, pages: [14, 20], rate: '-5%' }
};
// 规模控制的取值范围（项目级可覆盖年龄档建议）
export const SCALE_LIMITS = { pages: [4, 40], chars: [8, 120] };

// 锁定画风尾巴（提示词末尾必须追加，锁定同一画风）
// 实测（image-01，2026-12-08）：
//   ① 尾巴一旦提到「文字」，模型就会主动加标题/题字/页角水印，乱码反而变多 —— 绝不提「文字」。
//   ② 尾巴加上「满幅铺开 + 绘本内页插画」的构图描述，页角签名水印会消失（纯正面表述，不用否定句）。
export const LOCK_TAIL = '画面满幅铺开，四个边缘直接延伸到画面之外，是绘本的一整页内页插画。整幅画面是风格统一的手绘插画作品，包括人物的面部与身体在内的所有元素都以该手绘画风绘制，并非真人照片，没有写实人脸。';

export const LOCK_TAIL_EN = 'The picture is full-bleed, its edges extend beyond the frame, and it is a full inner page of a picture book. The whole picture is a single hand-drawn illustration in one consistent art style; every element, including the faces and bodies of the characters, is drawn in that same hand-drawn style. It is not a photograph and contains no realistic human faces.';

// 内置背景乐情绪档与曲目
export const BGM_MOODS = ['gentle', 'calm', 'dreamy', 'lullaby', 'playful', 'cheerful'];

// 内置曲目（scripts/bgm/，CC BY 4.0，对外发布须署名）；缺失时可用 sb.mjs bgm --synth 生成无授权负担的垫乐
export const BGM_TRACKS = {
  gentle: { title: 'Wallpaper', fit: '轻柔吉他铃音 · 散文式叙事/温情日常' },
  calm: { title: 'Gymnopedie No 1', fit: '极慢钢琴 · 夜晚/星空/安静场景' },
  dreamy: { title: 'Dreamy Flashback', fit: '梦幻氛围 · 云朵/彩虹/飞翔' },
  lullaby: { title: 'Music for Manatees', fit: '柔和慢板 · 摇篮/入睡/团圆收尾' },
  playful: { title: 'Monkeys Spinning Monkeys', fit: '儿童跳绳曲 · 蹦跳/追逐/搞笑' },
  cheerful: { title: 'Fluffing a Duck', fit: '轻快进行曲 · 节日/庆祝/热闹' }
};

// 内置曲目的署名行（对外发布必须保留）
/* ---- 内置条目（catalog 形态）：唯一拼装处 ----
   以前 catalog.builtinCatalog() 与 sb.mjs 各拼一份，改一处忘另一处就会漂移。 */
export function aspectEntries() {
  return Object.keys(ASPECTS).map((k) => ({
    id: k, name: ASPECTS[k].label, fit: ASPECTS[k].label,
    ratio: Number(ASPECTS[k].ratio.toFixed(4)),
    w720: RES['720p'][k][0], h720: RES['720p'][k][1],
    w1080: RES['1080p'][k][0], h1080: RES['1080p'][k][1]
  }));
}
export function styleEntries() {
  return Object.keys(STYLES).map((k) => ({
    id: k, name: STYLES[k].name, fit: STYLES[k].fit, prompt: STYLES[k].prompt, promptEn: STYLES[k].promptEn
  }));
}
export function bgmEntries() {
  return BGM_MOODS.map((m) => ({
    id: m, name: BGM_TRACKS[m].title, fit: BGM_TRACKS[m].fit,
    file: 'scripts/bgm/' + m + '.mp3', license: 'CC BY 4.0', attribution: attributionLine(m)
  }));
}
export function voiceEntries() {
  return Object.keys(VOICE_PRESETS).map((k) => ({
    id: k, name: k, voice: VOICE_PRESETS[k].voice, rate: VOICE_PRESETS[k].rate, pitch: VOICE_PRESETS[k].pitch,
    desc: VOICE_PRESETS[k].desc, lang: 'zh-HK', backend: 'edge-tts'
  })).concat(Object.keys(VOICE_PRESETS_ZH).map((k) => ({
    id: k + '_zh', name: k + '（国语）', voice: VOICE_PRESETS_ZH[k].voice, rate: VOICE_PRESETS_ZH[k].rate,
    pitch: VOICE_PRESETS_ZH[k].pitch, desc: VOICE_PRESETS_ZH[k].desc, lang: 'zh-CN', backend: 'edge-tts'
  })));
}
export function soundEntries() {
  return [
    { id: 'edge_tts', name: 'edge-tts（粤语在线）', kind: 'cli', desc: '默认后端，三个粤语音色', command: 'edge-tts --voice {voice} --rate={rate} --pitch={pitch} --text {text} --write-media {out}' },
    { id: 'platform_minimax', name: '平台语音合成', kind: 'platform', desc: '平台 TTS，可选粤语声线' },
    { id: 'local_flux', name: '本地 FLUX（无额度）', kind: 'local', desc: '需要本机 GPU；提示词建议 --lang en', command: 'python gen.py {prompt_file} {out}' }
  ];
}
export function formatEntries() {
  return [
    { id: 'video_mp4', name: '成片 MP4', type: 'video', ext: 'mp4', default: true, note: '烧录句级字幕 + 垫乐' },
    { id: 'courseware_html', name: '互动课件 HTML', type: 'html', ext: 'html', default: true, note: '单文件离线，可发家长' },
    { id: 'script_md', name: '分镜讲稿', type: 'markdown', ext: 'md', default: false, note: '给教研组审稿用' },
    { id: 'prompt_pack', name: '提示词包', type: 'prompts', ext: 'zip', default: false, note: '可复现的出图提示词' }
  ];
}

// 画幅 id → 平台接口常用的 "X:Y" 写法（16:9 / 9:16 / 1:1 / 4:3 / 3:4）

/* ---- 六组选项目录的字段规格（catalog 校验与生效清单共用） ---- */
export const CAT_GROUPS = {
  aspect: { label: '画幅', fields: ['id', 'name', 'desc', 'fit', 'op', 'ratio', 'w720', 'h720', 'w1080', 'h1080'], required: ['ratio', 'w720', 'h720', 'w1080', 'h1080'] },
  style: { label: '画风', fields: ['id', 'name', 'desc', 'fit', 'op', 'prompt', 'promptEn'], required: ['prompt'] },
  bgm: { label: '背景乐', fields: ['id', 'name', 'desc', 'fit', 'op', 'file', 'duration', 'license', 'attribution'], required: ['file'] },
  voice: { label: '角色声线', fields: ['id', 'name', 'desc', 'fit', 'op', 'voice', 'rate', 'pitch', 'baseFreq', 'lang', 'backend'], required: ['voice'] },
  sound: { label: '声音后端', fields: ['id', 'name', 'desc', 'fit', 'op', 'kind', 'command', 'argsTemplate', 'placeholders'], required: ['kind'] },
  format: { label: '输出格式', fields: ['id', 'name', 'desc', 'fit', 'op', 'type', 'ext', 'default', 'note'], required: ['type'] }
};
export const CAT_GROUP_NAMES = Object.keys(CAT_GROUPS);

export function aspectRatioLabel(aspectId) {
  const map = { horizontal: '16:9', vertical: '9:16', square: '1:1', classic: '4:3', portrait43: '3:4' };
  return map[aspectId] || '';
}

export function attributionLine(mood) {
  const t = BGM_TRACKS[mood];
  return t ? 'Music: ' + t.title + ' - Kevin MacLeod (incompetech.com), Licensed under CC BY 4.0' : '';
}

// 画幅/分辨率 → 像素：内置 RES 优先，catalog 自定义画幅按 720p / 1080p 两档取
