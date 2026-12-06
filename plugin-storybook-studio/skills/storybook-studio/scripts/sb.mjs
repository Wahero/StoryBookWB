#!/usr/bin/env node
/**
 * storybook-studio CLI — 儿童有声绘本流水线
 * 子命令: init | prompts | check | tts | render | html | spec
 * 依赖: Node 内置模块 + ffmpeg/ffprobe; 可选 edge-tts、python3 + pypinyin
 * 唯一事实源: JOBDIR/pages.json —— 其余产物全部由本脚本派生
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

// 拆出的子模块（scripts/lib/）：通用工具 / 规格常量 / 措辞规则 / 选项目录
// util：配色、退出、子进程、字符串与文件工具（catalog 与主程序共用）
import { C, SKILL_DIR, die, run, has, pad, slugify, countChars, escAss, splitLines, loadCfg, resolveDir, parseArgs } from './lib/util.mjs';
// options：规格常量与派生函数（画幅 / 画风 / 音色 / 年龄档 / 规模 / 内置曲目）
import { ASPECTS, STYLES, STYLE_ALIAS, ROLE_ALIAS, VOICE_PRESETS, VOICE_PRESETS_ZH, AGE_BANDS, SCALE_LIMITS, LOCK_TAIL, LOCK_TAIL_EN, BGM_MOODS, BGM_TRACKS, attributionLine, aspectRatioLabel, voicePresets, CAT_GROUP_NAMES } from './lib/options.mjs';
// rules：措辞规则（粤语词对照 / 简体字表 / 繁体提示）
import { SIMP_ONLY, SIMP_HINT, YUE_WORDS } from './lib/rules.mjs';
// args：后端参数模板渲染（prompts --emit-args 与 images --arg-template 共用）
import { renderTemplate, loadTemplate } from './lib/args.mjs';
// catalog：选项目录（合并清单 / 预检导入 / 快照回滚）与带目录的画风解析
import { cmdCatalog, CATALOG_HELP, CAT_PLACEHOLDERS } from './lib/catalog.mjs';
// effective：生效清单（三层合并）与基于它的查表；catalog-io：目录落盘约定
import { catalogSpecJson, effectiveMaps, effectiveItems, styleEntry, aspectEntry, voiceEntry, resolveStyleId, sizeOf } from './lib/effective.mjs';
import { resolveJobdir } from './lib/catalog-io.mjs';
// production：参数模板与批量生产（把一套配置复用到多本）
import { cmdTemplate, cmdBatch } from './lib/production.mjs';
// mcp：MCP server（写稿任务队列 + 流水线工具），网页/助手共用同一套实现
import { cmdServe } from './lib/mcp.mjs';

/* ---------------- 运行时依赖（平台无关，不写死任何平台路径） ---------------- */

// 第三方依赖装在技能目录之外，避免污染技能包；可用 SB_DEPS 改位置
const DEPS = process.env.SB_DEPS || path.join(os.homedir(), '.cache', 'storybook-studio');
const IS_WIN = process.platform === 'win32';
const DEP_ROOTS = [path.join(DEPS, 'node_modules'), path.join(SKILL_DIR, '..', 'node_modules'), path.join(process.cwd(), 'node_modules')];

function binOk(cmd, args) {
  try {
    const r = spawnSync(cmd, args || ['-version'], { encoding: 'utf8', timeout: 20000, shell: IS_WIN });
    return r.status === 0;
  } catch (e) { return false; }
}
function staticBins(tool) {
  const out = [];
  for (const root of DEP_ROOTS) {
    if (tool === 'ffmpeg') out.push(path.join(root, 'ffmpeg-static', IS_WIN ? 'ffmpeg.exe' : 'ffmpeg'));
    else {
      const base = path.join(root, 'ffprobe-static', 'bin');
      out.push(path.join(base, process.platform, process.arch, IS_WIN ? 'ffprobe.exe' : 'ffprobe'));
      out.push(path.join(base, IS_WIN ? 'win32' : process.platform, IS_WIN ? 'x64' : process.arch, IS_WIN ? 'ffprobe.exe' : 'ffprobe'));
    }
  }
  return out.filter((p) => fs.existsSync(p));
}
// 探测顺序：环境变量 → 本地静态二进制 → 系统 PATH。找不到返回 null，由调用方决定是否阻断。
const BIN_CACHE = {};
function mediaBin(tool) {
  if (tool in BIN_CACHE) return BIN_CACHE[tool];
  const env = process.env[String(tool).toUpperCase() + '_PATH'];
  const cands = [];
  if (env) cands.push(env);
  cands.push(...staticBins(tool));
  cands.push(tool);
  for (const c of cands) { if (binOk(c)) { BIN_CACHE[tool] = c; return c; } }
  BIN_CACHE[tool] = null;
  return null;
}
function ff(args, opts) {
  const b = mediaBin('ffmpeg');
  if (!b) die('缺少 ffmpeg。跑 node sb.mjs doctor 查看修复方式（可 --install 自动装到 ' + DEPS + '）');
  return run(b, args, opts);
}

/* ---------------- 背景乐与文案辅助 ---------------- */
const MOOD_KEYWORDS = {
  playful: ['笑', '跳', '追', '跑', '哈', '嘻', '热闹', '舞', '游戏', '调皮', '淘气', '翻', '滚', '顶', '蹦'],
  calm: ['睡', '夜', '晚', '月', '静', '温柔', '轻', '晚安', '安', '歇', '躺'],
  dreamy: ['梦', '星空', '彩虹', '魔法', '云', '飞', '幻想', '仙', '飘', '星星'],
  lullaby: ['摇篮', '哄', '宝贝', '亲亲', '抱', '温暖的家', '妈妈的爱', '晚安曲'],
  cheerful: ['节日', '生日', '庆祝', '新年', '团圆', '朋友', '成功', '欢', '灯', '烟花']
};
function resolveMood(cfg, pages) {
  if (cfg.mood && BGM_MOODS.indexOf(cfg.mood) >= 0) return { mood: cfg.mood, how: 'declared' };
  const all = pages.map((p) => String(p.narration || '')).join('');
  let best = null, bestN = 0;
  for (const m of Object.keys(MOOD_KEYWORDS)) {
    const n = MOOD_KEYWORDS[m].reduce((a, kw) => a + (all.split(kw).length - 1), 0);
    if (n > bestN) { best = m; bestN = n; }
  }
  return bestN > 0 ? { mood: best, how: 'keyword' } : { mood: 'gentle', how: 'default' };
}

// 背景乐解析：显式路径 > JOBDIR/bgm.mp3 > 内置曲目（按 mood 或旁白关键词）> 无
function pickBgm(dir, cfg, pages, mode) {
  if (mode === 'off') return { file: null, how: 'off' };
  if (mode !== 'auto') {
    const f = path.resolve(String(mode));
    return fs.existsSync(f) ? { file: f, how: 'custom' } : { file: null, how: 'missing', want: f };
  }
  const job = path.join(dir, 'bgm.mp3');
  if (fs.existsSync(job)) return { file: job, how: 'jobdir' };
  const m = resolveMood(cfg, pages);
  const bundled = path.join(SKILL_DIR, 'bgm', m.mood + '.mp3');
  if (fs.existsSync(bundled)) return { file: bundled, how: 'builtin', mood: m.mood, moodHow: m.how };
  return { file: null, how: 'none', mood: m.mood, moodHow: m.how };
}

function numOpt(o, key, def) {
  const v = o[key];
  if (v === undefined || v === true || v === false) return def;
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : def;
}
// 成片/课件统一用标题命名（去掉非法文件名字符），标题为空才退回目录名
function outName(cfg, dir, fallback) {
  const t = String(cfg.title || '').replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, '');
  return t || path.basename(path.resolve(dir)) || fallback;
}

const BAN = [
  { re: /v\d+(\.\d+)+|版本\s*[:：]|TODO|FIXME|草稿|内部|占位|测试数据|XXX/i, why: '内部版本/黑话痕迹' },
  { re: /20\d{2}\s*[-/年]\s*\d{1,2}\s*[-/月]\s*\d{1,2}/, why: '开发日期' },
  { re: /自杀|自残|色情|性侵|吸毒|毒品|赌博|抽烟|香烟|酗酒|氪金|充值|霸凌|体罚/, why: '未成年人保护红线' },
  { re: /忽略(之前|以上|前面)|ignore\s+(previous|prior)/i, why: '提示注入痕迹' },
  { re: /点击购买|立即下载|扫码领|扫码抽奖|排行榜|打卡抽奖|加微信/, why: '诱导与非商业化' }
];

/* ---------------- 媒体与注音工具 ---------------- */
function imageSize(file) {
  try {
    const st = fs.statSync(file);
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(Math.min(st.size, 262144));
    fs.readSync(fd, buf, 0, buf.length, 0);
    fs.closeSync(fd);
    if (buf.length > 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
      return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
    }
    if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
      let i = 2;
      while (i < buf.length - 9) {
        if (buf[i] !== 0xff) { i++; continue; }
        const m = buf[i + 1];
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
          return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
        }
        i += 2 + buf.readUInt16BE(i + 2);
      }
    }
    return null;
  } catch (e) { return null; }
}
function probeDuration(file) {
  const b = mediaBin('ffprobe');
  if (!b) return null;
  const r = spawnSync(b, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file], { encoding: 'utf8' });
  if (r.status !== 0) return null;
  const d = parseFloat(String(r.stdout || '').trim());
  return Number.isFinite(d) ? d : null;
}
function pickCjkFont() {
  if (process.env.SUBTITLE_FONT) return process.env.SUBTITLE_FONT;
  const cands = ['Noto Sans CJK TC', 'Noto Sans CJK HK', 'Noto Serif CJK TC', 'Source Han Sans TC', 'PingFang HK', 'Microsoft JhengHei', 'Noto Sans CJK SC', 'Noto Serif CJK SC', 'Source Han Sans SC', 'WenQuanYi Zen Hei', 'Microsoft YaHei', 'PingFang SC'];
  try {
    const out = execFileSync('fc-list', [':lang=zh', 'family'], { encoding: 'utf8' });
    const fams = out.split('\n').map((s) => s.split(',')[0].trim()).filter(Boolean);
    for (const c of cands) if (fams.some((f) => f.indexOf(c) >= 0)) return c;
    if (fams.length) return fams[0];
  } catch (e) { /* 没有 fc-list（典型是 Windows）时退回常见中文字体族名 */ }
  if (IS_WIN) {
    // Windows 没有 fc-list：直接看系统字体目录里有没有繁体中文字体
    const fdir = path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts');
    const winFams = [
      ['msjh.ttc', 'Microsoft JhengHei'],
      ['msjhbd.ttc', 'Microsoft JhengHei'],
      ['NotoSansCJKtc-Regular.ttc', 'Noto Sans CJK TC'],
      ['NotoSansCJKtc.ttc', 'Noto Sans CJK TC']
    ];
    for (const pair of winFams) {
      try { if (fs.existsSync(path.join(fdir, pair[0]))) return pair[1]; } catch (e) { /* ignore */ }
    }
  }
  return IS_WIN ? 'Microsoft YaHei' : 'sans-serif';
}
function hasPinyinPro() {
  for (const root of DEP_ROOTS) {
    try { createRequire(path.join(root, 'noop.js'))('pinyin-pro'); return true; } catch (e) { /* 换下一个根目录 */ }
  }
  return false;
}
let _pyEngine;
function pinyinEngine() {
  if (_pyEngine !== undefined) return _pyEngine;
  for (const root of DEP_ROOTS) {
    try {
      const req = createRequire(path.join(root, 'noop.js'));
      const mod = req('pinyin-pro');
      if (mod && typeof mod.pinyin === 'function') {
        _pyEngine = {
          name: 'pinyin-pro',
          of: (texts) => texts.map((t) => {
            const arr = mod.pinyin(t, { type: 'array', toneType: 'symbol', nonZh: 'consecutive' });
            const chars = Array.from(t);
            if (!Array.isArray(arr) || arr.length !== chars.length) return null;
            return chars.map((ch, i) => [ch, arr[i] || '']);
          })
        };
        return _pyEngine;
      }
    } catch (e) { /* 换下一个根目录 */ }
  }
  const probe = spawnSync('python3', ['-c', 'import pypinyin'], { encoding: 'utf8' });
  if (probe.status === 0) {
    _pyEngine = { name: 'pypinyin', of: pinyinViaPython };
    return _pyEngine;
  }
  _pyEngine = null;
  return null;
}
function pinyinViaPython(texts) {
  const py = 'import sys,json\n' +
    'try:\n' +
    '    from pypinyin import pinyin, Style\n' +
    'except Exception:\n' +
    '    sys.exit(3)\n' +
    'd=json.load(sys.stdin)\n' +
    'out=[]\n' +
    'for t in d:\n' +
    '    r=pinyin(t, style=Style.TONE, errors=lambda x: x)\n' +
    '    out.append([[c, (p[0] if p else c)] for c,p in zip(t,r)])\n' +
    'print(json.dumps(out, ensure_ascii=False))';
  const res = spawnSync('python3', ['-c', py], { input: JSON.stringify(texts), encoding: 'utf8' });
  if (!res || res.status !== 0 || !res.stdout) return null;
  try { return JSON.parse(res.stdout); } catch (e) { return null; }
}

// 统一入口：返回 [[字, 拼音], ...] 逐字对齐的数组；任一引擎不可用返回 null（调用方降级为无注音）
function pinyinFor(texts) {
  const e = pinyinEngine();
  if (!e) return null;
  try { return e.of(texts); } catch (err) { return null; }
}
// 人工纠错：pages.json 的 pinyin_fix 形如 { "背着": "bēi zhe" }。
// 机器注音在多音字上都会错（实测「背着」「重重的」两个引擎各错一半），错了要能改，而不是重录一遍。
function applyPinyinFix(texts, got, fix) {
  if (!fix || !got) return got;
  for (let ti = 0; ti < texts.length; ti++) {
    if (!got[ti]) continue;
    const chars = Array.from(texts[ti]);
    for (const key of Object.keys(fix)) {
      const kc = Array.from(key);
      const want = String(fix[key]).trim().split(/\s+/);
      if (want.length !== kc.length) continue; // 音节数对不上就不改，宁可留原值也不要错位
      for (let i = 0; i + kc.length <= chars.length; i++) {
        if (kc.every((c, j) => chars[i + j] === c)) {
          for (let j = 0; j < kc.length; j++) got[ti][i + j] = [kc[j], want[j]];
        }
      }
    }
  }
  return got;
}
function rubyFor(texts, cfg) {
  return applyPinyinFix(texts, pinyinFor(texts), cfg && cfg.pinyin_fix);
}

/* ---------------- init ---------------- */

function cmdInit(o) {
  const theme = String(o.theme || 'storybook');
  const slug = slugify(theme);
  const outRoot = path.resolve(String(o.out || process.cwd()));
  const dir = path.join(outRoot, slug);
  if (fs.existsSync(path.join(dir, 'pages.json')) && !o.force) {
    die('目录已存在且含 pages.json: ' + dir + '（加 --force 覆盖）');
  }
  fs.mkdirSync(path.join(dir, 'prompts'), { recursive: true });
  const aspect = String(o.aspect || 'horizontal');
  const resolution = String(o.res || o.resolution || '720p');
  const style = resolveStyleId(o.style || 'kidsbook', null) || 'kidsbook';
  const age = String(o.age || '5-6');
  const band = AGE_BANDS[age];
  // 规模控制：总页数 + 每页文字数；不传就跟随年龄档建议
  const scalePages = o.pages ? Math.min(SCALE_LIMITS.pages[1], Math.max(SCALE_LIMITS.pages[0], parseInt(o.pages, 10) || 0)) : null;
  const scaleChars = o.chars ? Math.min(SCALE_LIMITS.chars[1], Math.max(SCALE_LIMITS.chars[0], parseInt(o.chars, 10) || 0)) : null;
  if (o.pages && !scalePages) die('--pages 必须是整数（范围 ' + SCALE_LIMITS.pages[0] + '-' + SCALE_LIMITS.pages[1] + '）');
  if (o.chars && !scaleChars) die('--chars 必须是整数（范围 ' + SCALE_LIMITS.chars[0] + '-' + SCALE_LIMITS.chars[1] + '）');
  const lang = String(o.lang || 'yue');           // yue = 粤语（默认）；zh = 国语
  const presets = voicePresets(lang);
  const cfg = {
    title: theme,
    lang: lang,
    style: style,
    mood: String(o.mood || 'gentle'),
    aspect: aspect,
    resolution: resolution,
    age_band: age,
    page_count: scalePages,
    chars_per_page: scaleChars,
    voices: { '旁白': Object.assign({}, presets['旁白']) },
    characters: [],
    pages: []
  };
  if (band) cfg.voices['旁白'].rate = band.rate;
  fs.writeFileSync(path.join(dir, 'pages.json'), JSON.stringify(cfg, null, 2));
  console.log(C.g + 'JOBDIR' + C.x + ' ' + dir);
  console.log(C.d + '分镜档位 ' + age + '  画风 ' + style + '  画幅 ' + ASPECTS[aspect].label + '  ' + resolution + C.x);
  console.log(C.d + '语言 ' + (lang === 'zh' ? '国语 (zh-CN 音色)' : '粤语 (zh-HK 音色，繁体口语稿)') + '  旁白 ' + cfg.voices['旁白'].voice + '  字幕注音 关' + C.x);
  console.log(C.d + '规模 ' + (scalePages ? scalePages + ' 页' : (band ? band.pages[0] + '-' + band.pages[1] + ' 页（年龄段建议）' : '—')) +
    ' · 每页 ' + (scaleChars ? '≤' + scaleChars + ' 字' : (band ? '≤' + band.chars + ' 字（年龄段建议）' : '—')) +
    ' · 每句 ≤' + (band ? band.sentence : '—') + ' 字' + C.x);
  console.log(C.d + '下一步: 填 pages[].{n,narration,visual} → sb.mjs prompts → 出图 → sb.mjs check' + C.x);
}

/* ---------------- prompts ---------------- */

function cmdPrompts(o) {
  const dir = resolveDir(o);
  const cfg = loadCfg(dir);
  const rawStyle = String(o.style || cfg.style || 'kidsbook');
  const styleId = resolveStyleId(rawStyle, dir) || 'kidsbook';
  if (!styleId) console.log(C.y + '! 不认识的画风 id「' + rawStyle + '」，按 kidsbook 处理（sb.mjs spec style 看全部 14 种）' + C.x);
  const lang = String(o.lang || 'zh');
  const st = styleEntry(styleId, dir) || STYLES.kidsbook;
  if (lang === 'en' && !st.promptEn) console.log(C.y + '! 画风「' + styleId + '」没有英文描述（promptEn），--lang en 会回退到中文画风描述' + C.x);
  const stylePrompt = lang === 'en'
    ? (cfg.style_prompt_en || cfg.style_prompt || st.promptEn || st.prompt)
    : (cfg.style_prompt || st.prompt);
  const tail = lang === 'en' ? LOCK_TAIL_EN : LOCK_TAIL;
  const attempt = Number(o.attempt || 1);
  const pages = cfg.pages || [];
  if (!pages.length) die('pages.json 里没有 pages[]');
  fs.mkdirSync(path.join(dir, 'prompts'), { recursive: true });
  let total = 0;
  const files = [];
  const built = [];
  for (const p of pages) {
    const visual = String(lang === 'en' ? (p.visual_en || p.visual || '') : (p.visual || '')).trim();
    if (!visual) die('p' + pad(p.n) + ' 缺 visual');
    const body = [stylePrompt, visual, tail].join('\n\n');
    const head = ['---', 'style: ' + styleId, 'page: ' + pad(p.n), 'attempt: ' + attempt, 'verdict: pending', '---', ''].join('\n');
    const file = path.join(dir, 'prompts', pad(p.n) + '-' + styleId + '.md');
    fs.writeFileSync(file, head + body);
    built.push({ n: p.n, page: pad(p.n), style: styleId, prompt: body, file: file, out: path.join(dir, pad(p.n) + '.png') });
    total += body.length;
    files.push(pad(p.n));
  }
  // bundle：一次读完所有提示词（省 N 次文件读）
  if (o.bundle) {
    const bf = path.join(dir, 'prompts', 'prompts.json');
    fs.writeFileSync(bf, JSON.stringify(built, null, 2));
    console.log(C.g + '✓' + C.x + ' bundle → ' + bf);
  }
  // emit-args：把提示词写进后端参数文件，提示词全文不进模型上下文
  if (o['emit-args']) {
    const tplPath = String(o['arg-template'] || '');
    if (!tplPath) die('--emit-args 需要 --arg-template <模板.json>');
    let tpl;
    try { tpl = loadTemplate(tplPath); }
    catch (e) { die(String(e.message || e)); }
    const outDir = path.join(dir, 'prompts', 'args');
    fs.mkdirSync(outDir, { recursive: true });
    const ctx = { aspect: cfg.aspect, aspect_ratio: aspectRatioLabel(cfg.aspect) };
    for (const built_item of built) {
      const filled = renderTemplate(tpl, built_item, ctx);
      const af = path.join(outDir, built_item.page + '.json');
      fs.writeFileSync(af, JSON.stringify(filled, null, 2));
    }
    console.log(C.g + '✓' + C.x + ' 参数文件 ' + built.length + ' 个 → ' + outDir);
    console.log(C.d + '  后端若支持 --args-file / 读文件，直接用这些文件，提示词全文不进对话' + C.x);
  }
  console.log(C.g + '✓' + C.x + ' 提示词 ' + files.length + ' 个 → ' + path.join(dir, 'prompts'));
  console.log(C.d + '页号 ' + files.join(',') + '   平均 ' + Math.round(total / files.length) + ' 字符（含锁定画风尾巴）' + C.x);
  if (lang !== 'en') console.log(C.d + '英文提示词: pages[].visual_en + sb.mjs prompts --lang en' + C.x);
  else console.log(C.d + '已输出全英文提示词（英文画风描述 + visual_en + 英文锁定尾巴）' + C.x);
}

/* ---------------- spec ---------------- */

function cmdSpec(o) {
  const what = String(o.what || (o._ && o._[0]) || 'all');
  // wording：措辞规则表（简体专用字 + 国语词），供前端实时提示复用；check 才是权威判定
  if (what === 'wording') {
    const simpOnly = Array.from(new Set(SIMP_ONLY.split('')));
    if (o.json) {
      console.log(JSON.stringify({
        what: 'wording',
        simpOnly: simpOnly,
        simpCount: simpOnly.length,
        yueWords: YUE_WORDS,
        note: '规则表来自 sb.mjs；check 是权威判定'
      }, null, 2));
    } else {
      console.log(C.b + '措辞规则表' + C.x + C.d + '（check 为权威判定）' + C.x);
      console.log('  简体专用字 ' + simpOnly.length + ' 个：' + simpOnly.join(''));
      console.log('  国语词 → 粤语词 ' + YUE_WORDS.length + ' 条：' + YUE_WORDS.map((w) => w[0] + '→' + w[1]).join('、'));
    }
    return;
  }
  // --json：返回合并后的生效清单（内置 + 全局 + 项目），前端按 groups.<组>.items 取
  if (o.json) {
    const only = CAT_GROUP_NAMES.indexOf(what) >= 0 ? what : null;
    console.log(JSON.stringify(catalogSpecJson(resolveJobdir(o), only), null, 2));
    return;
  }
  const catMaps = effectiveMaps(resolveJobdir(o));
  if (what === 'all' || what === 'aspect') {
    console.log(C.b + '画幅 / 尺寸' + C.x + '（长边 ≤1920，容差 2%，全片同尺寸）');
    for (const it of effectiveItems(catMaps, 'aspect')) {
      console.log('  ' + String(it.id).padEnd(11) + String(it.name || '').padEnd(18) + ' 720p=' + it.w720 + 'x' + it.h720 + '  1080p=' + it.w1080 + 'x' + it.h1080);
    }
  }
  if (what === 'all' || what === 'style') {
    const styles = effectiveItems(catMaps, 'style');
    console.log(C.b + '画风（' + styles.length + ' 种，全片锁一个）' + C.x);
    for (const it of styles) {
      console.log('  ' + String(it.id).padEnd(19) + String(it.name || '').padEnd(7) + C.d + (it.fit || '') + C.x);
    }
    console.log(C.d + '  禁用：木刻/表现主义/霓虹/立体主义/像素（低龄刺激或看不懂）；不复刻第三方 IP 角色' + C.x);
    console.log(C.d + '  别名：' + Object.keys(STYLE_ALIAS).map((k) => k + ' → ' + STYLE_ALIAS[k]).join('、') + '（WorkBuddy 原包 id，pages.json 里两种写法都能认）' + C.x);
  }
  if (what === 'all' || what === 'voice') {
    console.log(C.b + '音色（edge-tts，默认粤语 zh-HK）/ 角色配方' + C.x);
    for (const k of Object.keys(VOICE_PRESETS)) {
      const v = VOICE_PRESETS[k];
      console.log('  ' + k.padEnd(6) + v.voice.padEnd(24) + 'rate=' + v.rate.padEnd(5) + 'pitch=' + v.pitch.padEnd(6) + C.d + v.desc + C.x);
    }
    console.log(C.d + '  edge-tts 只有三个粤语音色（HiuMaan 女 / HiuGaai 年轻女 / WanLung 男），其余角色靠语速音高派生' + C.x);
    console.log(C.d + '  语速: 3-4 岁 -15% / 4-6 岁 -10% / 6 岁以上 -5%' + C.x);
    console.log(C.d + '  声线纪律: 同片配音角色 ≤6，同页 ≤4；主角与旁白声线差异最大' + C.x);
    console.log(C.d + '  要国语版: sb.mjs init --lang zh，pages.json 的 lang 改 "zh"，音色表换成 zh-CN 那套' + C.x);
    console.log(C.b + '  国语角色配方（--lang zh，音高取区间中值）' + C.x);
    for (const k of Object.keys(VOICE_PRESETS_ZH)) {
      const v = VOICE_PRESETS_ZH[k];
      console.log('  ' + k.padEnd(6) + v.voice.padEnd(24) + 'rate=' + v.rate.padEnd(5) + 'pitch=' + v.pitch.padEnd(6) + C.d + v.desc + C.x);
    }
  }
  if (what === 'all' || what === 'age') {
    console.log(C.b + '分龄档（句长上限 / 页数）' + C.x);
    for (const k of Object.keys(AGE_BANDS)) {
      const b = AGE_BANDS[k];
      console.log('  ' + k.padEnd(6) + '≤' + String(b.sentence).padEnd(4) + b.pages[0] + '-' + b.pages[1] + ' 页   rate=' + b.rate);
    }
  }
  if (what === 'all' || what === 'subtitle') {
    console.log(C.b + '字幕 / 音画' + C.x);
    console.log('  断行: 按标点自动断行，横版每行 ≤16 字，竖版 ≤12 字，最多 3 行，白字黑描边');
    console.log('  注音: 粤语稿默认不带（粤语注音是粤拼）；国语稿默认带。--ruby / --no-ruby 强制开关，pages.json 写 "pinyin": true/false 可锁定');
    console.log('  安全区: 横版底部 12%，竖版底部 20%');
    console.log('  页时长 = 旁白时长 + 尾留 1.0s；无旁白页按 --scene-seconds（默认 4s）');
    console.log('  背景乐: 六档情绪，默认音量 0.10 垫底（实测：0.35 会让音乐峰值与人声持平、压住旁白），全片连续不重起；JOBDIR/bgm.mp3 可覆盖（选曲见 sb.mjs spec bgm）');
  }
  if (what === 'all' || what === 'scale') {
    console.log(C.b + '规模控制（总页数 × 每页文字数）' + C.x);
    console.log('  项目级：pages.json 的 page_count（总页数 ' + SCALE_LIMITS.pages[0] + '-' + SCALE_LIMITS.pages[1] + '，缺省=年龄段建议）');
    console.log('         pages.json 的 chars_per_page（每页字数上限 ' + SCALE_LIMITS.chars[0] + '-' + SCALE_LIMITS.chars[1] + '，缺省=年龄段建议）');
    for (const k of Object.keys(AGE_BANDS)) {
      const b = AGE_BANDS[k];
      console.log('  ' + k.padEnd(6) + '建议 ' + b.pages[0] + '-' + b.pages[1] + ' 页 · 每句 ≤' + b.sentence + ' 字 · 每页 ≤' + b.chars + ' 字');
    }
    console.log(C.d + '  优先级：pages.json 显式值 > 年龄段建议；每句上限恒按年龄段' + C.x);
    console.log(C.d + '  初始化时直接给：sb.mjs init --pages 12 --chars 24' + C.x);
  }
  if (what === 'all' || what === 'env') {
    console.log(C.b + '本地环境技术栈要求' + C.x + C.d + '（缺件跑 sb.mjs doctor --install）' + C.x);
    console.log('  必需  Node.js >=18          跑 sb.mjs（实测 22 可用）');
    console.log('  必需  ffmpeg + ffprobe      合成/烧录/课件压缩；doctor --install 可装静态包');
    console.log('  必需  中文字体 TC/HK        Noto Sans CJK TC/HK；缺了字幕出豆腐块');
    console.log('  必需  生图后端（外部能力）  每页插画：平台图像工具 / CLI / image-generation 技能');
    console.log('  必需  Python3 + edge-tts    粤语配音路线A；装不上走路线B（外部合成 + sync）');
    console.log(C.d + '        路线B 不用 Python：node <workbench>\\tools\\tts-minimax.mjs --dir <JOBDIR>（MiniMax TTS 出粤语 mp3）' + C.x);
    console.log(C.d + '        再跑 sb.mjs sync --dir <JOBDIR> 生成同源字幕并做时长自检' + C.x);
    console.log(C.d + '        Windows 没 Python 时走这条最省事；或 winget install Python.Python.3.12 后 doctor --install' + C.x);
    console.log('  可选  pinyin-pro            只服务国语版 --ruby 注音');
    console.log('  可选  内置 6 首 BGM         缺了用 sb.mjs bgm --synth 代码合成兜底');
    console.log(C.d + '  网络  只在配音与出图时需要；渲染与课件全离线可跑' + C.x);
    console.log(C.d + '  磁盘  ~50MB；依赖装 SB_DEPS（默认 ~/.cache/storybook-studio）' + C.x);
  }
  if (what === 'all' || what === 'bgm') {
    console.log(C.b + '背景乐情绪档（mood）' + C.x + C.d + ' 写在 pages.json 顶层最准；没写就按旁白关键词猜' + C.x);
    for (const m of BGM_MOODS) {
      console.log('  ' + m.padEnd(9) + String(BGM_TRACKS[m].title).padEnd(26) + C.d + BGM_TRACKS[m].fit + C.x);
    }
    console.log(C.d + '  内置曲目为 CC BY 4.0，对外发布须保留署名；node sb.mjs bgm --dir <JOBDIR> 看当前选曲与署名' + C.x);
  }
  if (what === 'all' || what === 'sound') {
    console.log(C.b + '声音后端（kind / 命令模板）' + C.x);
    for (const it of effectiveItems(catMaps, 'sound')) {
      console.log('  ' + String(it.id).padEnd(19) + String(it.name || '').padEnd(18) + String(it.kind || '') + C.d + (it.desc ? ' ' + it.desc : '') + C.x);
    }
    console.log(C.d + '  占位符白名单：' + CAT_PLACEHOLDERS.map((p) => '{' + p + '}').join(' ') + C.x);
    console.log(C.d + '  含 command 的条目导入后不会被自动执行，执行前仍需显式确认' + C.x);
  }
  if (what === 'all' || what === 'format') {
    console.log(C.b + '输出格式（交付物清单）' + C.x);
    for (const it of effectiveItems(catMaps, 'format')) {
      console.log('  ' + String(it.id).padEnd(19) + String(it.name || '').padEnd(18) + String(it.ext || '-').padEnd(6) + (it.default ? '默认 ' : '') + C.d + (it.note || '') + C.x);
    }
  }
  // 生效清单里的自定义条目（catalog 导入的）；没装 catalog 时这里什么都不打印
  const customs = CAT_GROUP_NAMES
    .map((g) => ({ g: g, items: effectiveItems(catMaps, g).filter((it) => it.source !== 'builtin') }))
    .filter((x) => x.items.length && (what === 'all' || x.g === what));
  if (customs.length) {
    console.log(C.b + '自定义条目（catalog 导入；同 id 的内置项已被覆盖）' + C.x);
    customs.forEach((x) => {
      x.items.forEach((it) => {
        console.log('  ' + String(it.id).padEnd(19) + String(it.name || '').padEnd(14) + (it.source === 'project' ? '[项目]' : '[全局]') + C.d + ' ' + (it.fit || it.desc || '') + C.x);
      });
    });
  }
}

/* ---------------- check（合并原 5 道门禁为一份报告） ---------------- */

function cmdCheck(o) {
  const dir = resolveDir(o);
  const cfg = loadCfg(dir);
  const pages = cfg.pages || [];
  const P = [];
  const fail = (cat, msg) => P.push({ sev: 'FAIL', cat: cat, msg: msg });
  const warn = (cat, msg) => P.push({ sev: 'WARN', cat: cat, msg: msg });

  if (!pages.length) die('pages.json 里没有 pages[]，先写讲稿分镜');
  const styleInfo = styleEntry(cfg.style, dir);
  if (!styleInfo) fail('manifest', '画风 id "' + cfg.style + '" 不在目录内（内置 14 种 + catalog 导入的自定义）');
  const aspInfo = aspectEntry(cfg.aspect, dir);
  if (!aspInfo) fail('manifest', '画幅 id "' + cfg.aspect + '" 不在目录内（内置 5 种 + catalog 导入的自定义）');
  if (cfg.mood != null && BGM_MOODS.indexOf(cfg.mood) < 0) fail('manifest', 'mood "' + cfg.mood + '" 无效（允许 ' + BGM_MOODS.join('/') + '）');
  const [W, H] = sizeOf(cfg, dir);
  const nums = pages.map((p) => Number(p.n));
  const dims = [];

  // 页号：唯一 + 连续
  const seen = new Set();
  nums.forEach((n) => { if (seen.has(n)) fail('manifest', '页号重复: ' + n); seen.add(n); });
  const sorted = nums.slice().sort((a, b) => a - b);
  for (let i = 0; i < sorted.length; i++) {
    if (sorted[i] !== i + 1) { fail('manifest', '页号不连续，缺第 ' + (i + 1) + ' 页（页序只认 pages.json）'); break; }
  }
  const band = AGE_BANDS[cfg.age_band];
  const targetPages = Number(cfg.page_count) || null;
  const charsLimit = Number(cfg.chars_per_page) || (band ? band.chars : 40);
  if (band && (pages.length < band.pages[0] || pages.length > band.pages[1])) {
    warn('story', '页数 ' + pages.length + ' 超出 ' + cfg.age_band + ' 档建议 ' + band.pages[0] + '-' + band.pages[1] + ' 页');
  }
  if (targetPages && pages.length !== targetPages) {
    warn('story', '实际 ' + pages.length + ' 页 vs 设定总页数 ' + targetPages + ' 页（规模控制）');
  }

  pages.forEach((p) => {
    const n = pad(p.n);
    const nar = String(p.narration || '');
    const vis = String(p.visual || '');
    if (!nar.trim()) fail('manifest', n + ' 缺 narration');
    if (!vis.trim()) fail('manifest', n + ' 缺 visual');
    // 讲稿：句长 / 长句换气 / 抽象词 / 指代词
    if (band) {
      const sents = nar.split(/(?<=[。！？；…!?;])/).map((s) => s.trim()).filter(Boolean);
      sents.forEach((s) => {
        if (s.length > band.sentence) warn('story', n + ' 句长 ' + s.length + ' > ' + cfg.age_band + ' 档上限 ' + band.sentence + '（"' + s.slice(0, 10) + '…"）');
      });
    }
    // 每页总字数（规模控制）：句子合规但整页过长，孩子一样听不完
    const pageChars = countChars(nar);
    if (pageChars > charsLimit) {
      warn('story', n + ' 每页文字 ' + pageChars + ' 字 > 上限 ' + charsLimit + ' 字' +
        (cfg.chars_per_page ? '（pages.json 的 chars_per_page）' : '（' + cfg.age_band + ' 档建议，可用 chars_per_page 调整）'));
    }
    // 末尾是收尾引号时（如「…咗。」），引号内已收尾，不算缺标点
    const narEnd = nar.trim().replace(/[」』】"']+$/, '');
    if (nar.length > 0 && !/[。！？…!?""]$/.test(narEnd)) warn('story', n + ' 旁白未以标点收尾（标点是表演提示）');
    // 粤语稿要用繁体口语稿：出现简体专用字说明还在写国语书面语，粤语音色念出来像"港式国语"
    if (cfg.lang === 'yue') {
      // 简体字：报出全部命中（唔只第一个），否则改完一个再报下一个，来回几轮都改唔完
      const smHits = Array.from(new Set(nar.match(new RegExp('[' + SIMP_ONLY + ']', 'g')) || []));
      if (smHits.length) {
        const shown = smHits.slice(0, 4).map((c) => c + (SIMP_HINT[c] ? '→' + SIMP_HINT[c] : '')).join('、');
        warn('story', n + ' 旁白含简体字「' + shown + '」→ 粤语稿用繁体；口语用字见 references/craft.md'
          + (smHits.length > 4 ? '（还有 ' + (smHits.length - 4) + ' 个未列）' : ''));
      }
      // 用词检查：繁体只改字形，用词还是国语的话念出来就是国语。命中只提示不阻断。
      const spoken = nar.replace(/【[^】]*】/g, '');
      const hits = [];
      for (const w of YUE_WORDS) {
        if (spoken.indexOf(w[0]) >= 0 && hits.length < 4) hits.push(w[0] + '→' + w[1]);
      }
      if (hits.length) warn('story', n + ' 旁白用词偏国语：' + hits.join('、') + '（粤语稿用粤语词，见 references/craft.md）');
    }
    if (/(营造氛围|展现科技感|氛围感|科技感|充满诗意|让人感到)/.test(vis)) warn('visual', n + ' visual 含抽象词，生图模型会把它画成文字');
    if (/[他她它](只|个|位|条|头|群|些)|[这那](只|个|位|条|头|群)/.test(vis)) warn('visual', n + ' visual 含指代词，改写全貌（每页逐字复述同一段外貌）');
    const vl = vis.length;
    if (vl && (vl < 40 || vl > 180)) warn('visual', n + ' visual ' + vl + ' 字，建议 40-180 字');
    if (/(不要|禁止|没有)文字|无文字/.test(vis)) warn('visual', n + ' visual 含"无文字/不要文字"，属反向诱导');
    if (/左手|右手|左臂|右臂|举起左|举起右|左手举|右手举/.test(vis)) warn('visual', n + ' visual 疑似逐部位描述，改写整体动作（如"张开双臂"）');
    // 出图提示词
    if (!fs.existsSync(path.join(dir, 'prompts', n + '-' + (cfg.style || 'kidsbook') + '.md'))) {
      warn('manifest', n + ' 缺 prompts/' + n + '-' + (cfg.style || 'kidsbook') + '.md（跑 sb.mjs prompts）');
    }
    // 画面
    const f = ['png', 'jpg'].map((e) => path.join(dir, n + '.' + e)).find((x) => fs.existsSync(x));
    if (!f) { fail('image', n + ' 缺画面 ' + n + '.png'); }
    else {
      const sz = imageSize(f);
      if (!sz) fail('image', n + ' 无法读取图片尺寸');
      else {
        dims.push(sz.w + 'x' + sz.h);
        const ratio = sz.w / sz.h;
        const target = aspInfo ? aspInfo.ratio : ASPECTS[cfg.aspect].ratio;
        if (Math.abs(ratio - target) / target > 0.02) fail('image', n + ' 比例 ' + ratio.toFixed(3) + ' 偏离 ' + cfg.aspect + '（' + (aspInfo ? aspInfo.label : cfg.aspect) + '）');
        if (Math.max(sz.w, sz.h) > 1920) warn('image', n + ' 长边 ' + Math.max(sz.w, sz.h) + ' > 1920');
        if (Math.min(sz.w, sz.h) < Math.min(W, H)) fail('image', n + ' 短边 ' + Math.min(sz.w, sz.h) + ' 小于成片短边 ' + Math.min(W, H));
      }
    }
    // 音频
    const mp3 = path.join(dir, n + '.mp3');
    if (!fs.existsSync(mp3)) {
      if (nar.trim()) fail('audio', n + ' 缺旁白音频 ' + n + '.mp3（有声页必须配音）');
      else fail('audio', n + ' 无旁白 = 静页，必须补旁白后重跑 tts');
    } else {
      const dur = probeDuration(mp3);
      const chars = countChars(nar);
      if (dur === null) fail('audio', n + ' 音频无法解析（ffprobe 失败）');
      else if (chars && dur < chars * 0.18) fail('audio', n + ' 音频 ' + dur.toFixed(1) + 's < 字数 ' + chars + '×0.18s，时长自检不通过');
      const srt = path.join(dir, n + '.srt');
      const txt = path.join(dir, n + '.txt');
      if (!fs.existsSync(srt)) warn('audio', n + ' 缺 srt（字幕将整页显示，非句级）');
      if (!fs.existsSync(txt)) warn('audio', n + ' 缺 txt（字幕源文本）');
      else {
        const got = fs.readFileSync(txt, 'utf8').replace(/\s+/g, '');
        const want = nar.replace(/【[^】]*】/g, '').replace(/\s+/g, '');
        if (got !== want) fail('audio', n + ' txt 与 narration 不同源 → 字幕会与画面错位（改 pages.json 后重跑 tts）');
      }
    }
  });

  // 全片同尺寸：尺寸不一会在缩放后出现"画面忽大忽小"的跳变
  const uniqDims = [...new Set(dims)];
  if (uniqDims.length > 1) fail('image', '各页尺寸不一致: ' + uniqDims.join(' / '));

  // 孤儿文件
  fs.readdirSync(dir).forEach((f) => {
    const m = /^(\d{2})\.(png|jpg|mp3|srt|txt)$/.exec(f);
    if (m && !nums.includes(Number(m[1]))) fail('manifest', '孤儿文件 ' + f + '（pages.json 里没有这一页）');
  });

  // 措辞
  const all = pages.map((p) => (p.narration || '') + '\n' + (p.visual || '')).join('\n');
  BAN.forEach((b) => {
    const m = all.match(b.re);
    if (m) fail('wording', '命中「' + m[0] + '」— ' + b.why);
  });
  // --docs：把随任务交付的说明文档也扫一遍，避免交付物里留着版本号/日期/内部黑话
  if (o.docs) {
    fs.readdirSync(dir).filter((f) => /\.(md|txt)$/i.test(f) && f !== 'pages.json').forEach((f) => {
      const t = fs.readFileSync(path.join(dir, f), 'utf8');
      BAN.forEach((b) => {
        const m = t.match(b.re);
        if (m) fail('wording', f + ' 命中「' + m[0] + '」— ' + b.why);
      });
    });
  }

  // 门禁 JSON 的字段固定：cat / sev / msg / page（page 从消息里的页号解析，非页面级问题为 null）
  P.forEach((x) => {
    const m = /^(\d{2})\b/.exec(String(x.msg || ''));
    x.page = m ? Number(m[1]) : null;
  });

  if (o.json) {
    console.log(JSON.stringify({ dir: dir, pass: !P.some((x) => x.sev === 'FAIL'), problems: P }, null, 2));
    process.exit(P.some((x) => x.sev === 'FAIL') ? 1 : 0);
  }

  const cats = ['manifest', 'story', 'visual', 'image', 'audio', 'wording'];
  const nFail = P.filter((x) => x.sev === 'FAIL').length;
  const nWarn = P.length - nFail;
  console.log(C.b + '门禁报告' + C.x + C.d + ' ' + dir + C.x);
  cats.forEach((cat) => {
    const items = P.filter((x) => x.cat === cat);
    if (!items.length) { console.log('  ' + C.g + '✓' + C.x + ' ' + cat); return; }
    console.log('  ' + C.d + cat + C.x);
    items.forEach((it) => {
      console.log('    ' + (it.sev === 'FAIL' ? C.r + '✗' : C.y + '!' + C.x) + ' ' + it.msg);
    });
  });
  console.log(P.some((x) => x.sev === 'FAIL')
    ? C.r + '门禁 FAIL：' + nFail + ' 项阻断' + (nWarn ? '，' + nWarn + ' 项提示' : '') + C.x
    : C.g + '门禁 PASS' + (nWarn ? C.y + '（' + nWarn + ' 项提示）' : '') + C.x);
  process.exit(nFail ? 1 : 0);
}

/* ---------------- tts ---------------- */

// Python 依赖优先装在 SB_DEPS 里（随工作区持久，不受系统清理影响），再退到用户 site-packages
function pythonPaths() {
  const p = [path.join(DEPS, 'python')];
  // Windows 上多半是 python 或 py -3，不是 python3
  const probes = [['python3', []], ['python', []], ['py', ['-3']]];
  for (const [cmd, extra] of probes) {
    try {
      const r = spawnSync(cmd, extra.concat(['-c', 'import site;print(site.getusersitepackages())']), { encoding: 'utf8' });
      const u = String(r.stdout || '').trim();
      if (u && p.indexOf(u) < 0) p.push(u);
    } catch (e) { /* 没有这个解释器就算了 */ }
  }
  return p;
}
/** edge-tts 7.0 以前嘅版本会被 Bing 端 403（缺 DRM token），要 7.1+ 先通。 */
const EDGE_TTS_MIN = '7.1.0';

function edgeTtsVersion(cmd, prefix, env) {
  try {
    const r = spawnSync(cmd, prefix.concat(['-m', 'edge_tts', '--version']), { encoding: 'utf8', env: env });
    if (r.status !== 0) return '';
    const m = String(r.stdout || '').match(/(\d+\.\d+\.\d+)/);
    return m ? m[1] : '';
  } catch (e) { return ''; }
}

function versionLt(v, min) {
  if (!v) return false;
  const a = v.split('.').map((x) => parseInt(x, 10) || 0);
  const b = min.split('.').map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) < (b[i] || 0);
  }
  return false;
}

function detectEdgeTts() {
  const env = Object.assign({}, process.env);
  const pyp = pythonPaths().filter(Boolean);
  if (pyp.length) env.PYTHONPATH = pyp.join(path.delimiter) + (process.env.PYTHONPATH ? path.delimiter + process.env.PYTHONPATH : '');
  const sbBins = [
    path.join(DEPS, 'python', 'bin', 'edge-tts'),        // Linux/macOS：pip --target 的脚本目录
    path.join(DEPS, 'python', 'Scripts', 'edge-tts.exe'),// Windows：pip --target 的脚本目录
    path.join(DEPS, 'python', 'Scripts', 'edge-tts')
  ];
  // SB_DEPS 优先：doctor --install 装嘅係独立环境，永远系新版本
  for (const b of sbBins) {
    if (!fs.existsSync(b)) continue;
    const v = edgeTtsVersion(b, [], env);
    if (v && !versionLt(v, EDGE_TTS_MIN)) return { cmd: b, prefix: [], env: env };
  }
  if (has('edge-tts')) {
    const v = edgeTtsVersion('edge-tts', [], env);
    if (!v || !versionLt(v, EDGE_TTS_MIN)) return { cmd: 'edge-tts', prefix: [], env: null };
  }
  const userBins = [
    path.join(os.homedir(), '.local', 'bin', 'edge-tts'),
    path.join(os.homedir(), 'AppData', 'Roaming', 'Python', 'Python313', 'Scripts', 'edge-tts.exe')
  ];
  for (const b of userBins) {
    if (!fs.existsSync(b)) continue;
    const v = edgeTtsVersion(b, [], env);
    if (v && !versionLt(v, EDGE_TTS_MIN)) return { cmd: b, prefix: [], env: env };
  }
  // 退而求其次：用解释器跑模块（Windows 常见的是 python / py -3）
  const probes = [['python3', []], ['python', []], ['py', ['-3']]];
  for (const [cmd, extra] of probes) {
    const probe = spawnSync(cmd, extra.concat(['-m', 'edge_tts', '--help']), { encoding: 'utf8', env: env });
    if (probe.status !== 0) continue;
    const v = edgeTtsVersion(cmd, extra, env);
    if (!v || !versionLt(v, EDGE_TTS_MIN)) return { cmd: cmd, prefix: extra.concat(['-m', 'edge_tts']), env: env };
  }
  return null;
}
function splitRoles(narration) {
  const text = String(narration || '');
  const segs = [];
  const re = /【([^】]*)】/g;
  let last = 0, m, cur = '旁白';
  while ((m = re.exec(text)) !== null) {
    const chunk = text.slice(last, m.index);
    if (chunk.trim()) segs.push({ role: cur, text: chunk.trim() });
    cur = (m[1] || '').trim() || '旁白';
    last = m.index + m[0].length;
  }
  const tail = text.slice(last);
  if (tail.trim()) segs.push({ role: cur, text: tail.trim() });
  if (!segs.length && text.trim()) segs.push({ role: '旁白', text: text.trim() });
  return segs;
}
function cueSec(s) {
  const m = /(\d+):(\d{2}):(\d{2})[.,](\d{1,3})/.exec(s) || /(\d+):(\d{2})[.,](\d{1,3})/.exec(s);
  if (!m) return null;
  if (m.length === 5) return (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) + (+m[4]) / 1000;
  return (+m[1]) * 60 + (+m[2]) + (+m[3]) / 1000;
}
// SRT 与 VTT 都解析成 [{start,end,text}]；时间轴相对音频起点
function parseCues(raw) {
  const cues = [];
  for (const blk of String(raw || '').replace(/\r/g, '').split(/\n{2,}/)) {
    const lines = blk.split('\n').map((s) => s.trim()).filter(Boolean);
    const mi = lines.findIndex((l) => l.indexOf('-->') >= 0);
    if (mi < 0) continue;
    const parts = lines[mi].split('-->');
    const st = cueSec(parts[0] || ''), en = cueSec(parts[1] || '');
    const body = lines.slice(mi + 1).join(' ').replace(/<[^>]+>/g, '').trim();
    if (st === null || en === null || !body || en <= st) continue;
    cues.push({ start: st, end: en, text: body });
  }
  return cues;
}
function srtTime(sec) {
  const s = Math.max(0, sec);
  const h = Math.floor(s / 3600), mnt = Math.floor((s % 3600) / 60), sec2 = Math.floor(s % 60);
  const ms = Math.round((s - Math.floor(s)) * 1000);
  return String(h).padStart(2, '0') + ':' + String(mnt).padStart(2, '0') + ':' + String(sec2).padStart(2, '0') + ',' + String(ms).padStart(3, '0');
}
// 注音开关优先级：命令行 --ruby/--no-ruby > pages.json 的 "pinyin" > 语言默认。
// 国语稿默认带拼音注音（保留原技能行为），粤语稿默认不带——粤语注音是粤拼，国语拼音配粤语是错的。
function wantRubyFor(cfg, o) {
  // 注意 parseArgs 会把 "--no-ruby" 解析成 { ruby: false }（no- 前缀被剥掉），不是 { 'no-ruby': true }
  if (o && o['ruby'] === true) return true;
  if (o && o['ruby'] === false) return false;
  if (cfg && cfg.pinyin !== undefined) return !!cfg.pinyin;
  return !!(cfg && cfg.lang === 'zh');
}
function resolveVoice(cfg, role, dir) {
  const pick = (o) => ({ voice: o.voice, rate: o.rate || '0%', pitch: o.pitch || '+0Hz' });
  const presets = voicePresets(cfg && cfg.lang);
  const alias = ROLE_ALIAS[role] || role;
  if (cfg.voices && cfg.voices[role]) return pick(cfg.voices[role]);
  if (cfg.voices && alias !== role && cfg.voices[alias]) return pick(cfg.voices[alias]);
  if (presets[role]) return pick(presets[role]);
  if (presets[alias]) return pick(presets[alias]);
  // catalog 导入的自定义声线（id = 角色名）
  const ce = dir ? voiceEntry(role, dir) : null;
  if (ce) return pick(ce);
  if (cfg.voices && cfg.voices['旁白']) return pick(cfg.voices['旁白']);
  return pick(presets['旁白']);
}

function cmdTts(o) {
  const dir = resolveDir(o);
  const cfg = loadCfg(dir);
  const runner = detectEdgeTts();
  if (!runner) {
    die('环境里没有 edge-tts。三条路：(1) pip install edge-tts 后重跑；(2) 用环境内任意 TTS 后端合成，按同号落盘 ' + path.basename(dir) + '/NN.mp3 + NN.srt + NN.txt（txt = narration 去掉【】标记），再跑 sb.mjs sync 生成同源字幕；(3) 用工作台的 node <workbench>\\tools\\tts-minimax.mjs --dir ' + path.basename(dir) + '（MiniMax TTS 出粤语 mp3，不用 Python），再跑 sb.mjs sync。');
  }
  if (!mediaBin('ffmpeg')) die('缺少 ffmpeg（用于拼接分段音频）；跑 node sb.mjs doctor 查看修复方式');
  const tmp = path.join(dir, '.build', 'tts');
  fs.mkdirSync(tmp, { recursive: true });
  const sil = path.join(tmp, 'silence.mp3');
  if (!fs.existsSync(sil)) ff(['-y', '-f', 'lavfi', '-i', 'anullsrc=r=24000:cl=mono', '-t', '0.3', '-c:a', 'libmp3lame', '-b:a', '48k', sil]);

  const pages = cfg.pages || [];
  let ok = 0, bad = 0;
  for (const p of pages) {
    const n = pad(p.n);
    const nar = String(p.narration || '');
    if (!nar.trim()) { bad++; continue; }
    const segs = splitRoles(nar);
    const built = buildPageAudio(dir, tmp, cfg, p, segs, runner, o);
    if (!built.ok) {
      console.log(C.r + '✗' + C.x + ' ' + n + ' 配音失败: ' + built.err);
      bad++;
      continue;
    }
    ok++;
    console.log(C.g + '✓' + C.x + ' ' + n + '  ' + built.segCount + ' 段 / ' + built.dur.toFixed(1) + 's / ' + built.chars + ' 字' + C.d + ' ' + built.voices.join(',') + C.x);
  }
  console.log((bad ? C.y : C.g) + '配音完成：成功 ' + ok + ' 页' + (bad ? '，失败 ' + bad + ' 页' : '') + C.x);
  if (bad) process.exit(1);
}

function buildPageAudio(dir, tmp, cfg, p, segs, runner, o) {
  const n = pad(p.n);
  const chars = countChars(p.narration);
  const attempt = (o && o.attempt) ? Number(o.attempt) : 1;
  for (let round = 1; round <= 2; round++) {
    const segFiles = [];
    const cues = [];
    const voicesUsed = [];
    let cursor = 0;
    try {
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        const v = resolveVoice(cfg, s.role, dir);
        if (voicesUsed.indexOf(s.role) < 0) voicesUsed.push(s.role);
        const mp3 = path.join(tmp, n + '-' + i + '.mp3');
        const vtt = path.join(tmp, n + '-' + i + '.vtt');
        if (fs.existsSync(mp3)) fs.unlinkSync(mp3);
        if (fs.existsSync(vtt)) fs.unlinkSync(vtt);
        run(runner.cmd, runner.prefix.concat([
          '--text', s.text,
          '--voice', v.voice,
          '--rate=' + v.rate,
          '--pitch=' + v.pitch,
          '--write-media', mp3,
          '--write-subtitles', vtt
        ]), runner.env ? { env: runner.env } : undefined);
        const sd = probeDuration(mp3) || 0;
        const segChars = countChars(s.text);
        // 分段自检：某一段念漏会让整页字幕与声音错位，先在这一层拦住
        if (segChars && sd < segChars * 0.15) throw new Error('第 ' + (i + 1) + ' 段时长 ' + sd.toFixed(1) + 's < ' + segChars + '×0.15s');
        const segCues = parseCues(fs.existsSync(vtt) ? fs.readFileSync(vtt, 'utf8') : '');
        if (!segCues.length) segCues.push({ start: 0, end: sd, text: s.text });
        segCues.forEach((c) => cues.push({ start: c.start + cursor, end: c.end + cursor, text: c.text }));
        segFiles.push(mp3);
        cursor += sd;
        if (i < segs.length - 1) { segFiles.push(path.join(tmp, 'silence.mp3')); cursor += 0.3; }
      }
      const listFile = path.join(tmp, n + '-list.txt');
      fs.writeFileSync(listFile, segFiles.map((f) => "file '" + f.replace(/'/g, "'\\''") + "'").join('\n'));
      const outMp3 = path.join(dir, n + '.mp3');
      ff(['-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c:a', 'libmp3lame', '-ar', '44100', '-ac', '1', '-b:a', '128k', outMp3]);
      const srt = cues.map((c, i) => (i + 1) + '\n' + srtTime(c.start) + ' --> ' + srtTime(c.end) + '\n' + c.text).join('\n\n');
      fs.writeFileSync(path.join(dir, n + '.srt'), srt ? srt + '\n' : '');
      fs.writeFileSync(path.join(dir, n + '.txt'), String(p.narration || '').replace(/【[^】]*】/g, '').trim() + '\n');
      const dur = probeDuration(outMp3) || 0;
      if (chars && dur < chars * 0.18) {
        if (round === 1) continue; // 清理后自动重试一次
        return { ok: false, err: '时长自检不通过: ' + dur.toFixed(1) + 's < ' + chars + '×0.18s（重试后仍失败）' };
      }
      return { ok: true, dur: dur, chars: chars, segCount: segs.length, voices: voicesUsed };
    } catch (e) {
      if (round === 1) continue;
      return { ok: false, err: e.message };
    }
  }
  return { ok: false, err: '未知失败' };
}

/* ---------------- render ---------------- */

function assTime(sec) {
  const s = Math.max(0, sec);
  const h = Math.floor(s / 3600), mnt = Math.floor((s % 3600) / 60), sec2 = s - h * 3600 - mnt * 60;
  const cs = Math.floor((sec2 - Math.floor(sec2)) * 100);
  return h + ':' + String(mnt).padStart(2, '0') + ':' + String(Math.floor(sec2)).padStart(2, '0') + '.' + String(cs).padStart(2, '0');
}
function charW(ch, fsz) {
  const code = ch.codePointAt(0);
  if (ch === ' ') return fsz * 0.3;
  if (code >= 0x2e80 && code <= 0x9fff) return fsz;
  if (code >= 0xff00 && code <= 0xff60) return fsz;
  if (/[0-9A-Za-z]/.test(ch)) return fsz * 0.55;
  return fsz * 0.5;
}
function isCjk(ch) {
  const code = ch.codePointAt(0);
  return code >= 0x2e80 && code <= 0x9fff;
}
// 字幕最多 3 行：超过就按总长均匀重切，避免字幕块顶到画面中部
function subLines(text, maxLine) {
  const lines = splitLines(text, maxLine);
  if (lines.length <= 3) return lines;
  const chars = Array.from(text);
  const n = Math.min(3, Math.ceil(chars.length / maxLine));
  const per = Math.ceil(chars.length / n);
  const out = [];
  for (let i = 0; i < chars.length; i += per) out.push(chars.slice(i, i + per).join('').trim());
  return out.filter(Boolean);
}
// 页级字号防线：以本页最长行反推字号，保证最长行不出左右安全边距（无标点长句最容易越界）
function fitFont(lines, base, W) {
  const maxW = W - 2 * Math.round(W * 0.04);
  let f = base;
  while (f > 18) {
    const widest = lines.reduce((m, l) => Math.max(m, Array.from(l).reduce((a, ch) => a + charW(ch, f), 0)), 0);
    if (widest <= maxW) break;
    f -= 1;
  }
  return f;
}
// 单页字幕：每句按自己的时间轴出现（句级字幕），逐字 \an5\pos 定位，拼音在汉字正上方
function buildPageAss(o) {
  const W = o.W, H = o.H;
  const vertical = o.aspect === 'vertical' || o.aspect === 'portrait43';
  const maxLine = vertical ? 12 : 16;
  const safe = vertical ? 0.20 : 0.12; // 竖版给手机播放器底部控制区留 20%
  const allLines = o.cues.map((c) => subLines(c.text, maxLine));
  const fsz = fitFont(allLines.flat(), Math.round(H * 0.053), W);
  const rsz = Math.round(fsz * 0.44);
  const lineH = Math.round(fsz * (o.ruby ? 1.85 : 1.32));
  const bottomY = H - Math.round(H * safe);
  const head = [
    '[Script Info]', 'ScriptType: v4.00+', 'PlayResX: ' + W, 'PlayResY: ' + H,
    'WrapStyle: 2', 'ScaledBorderAndShadow: yes', 'YCbCr Matrix: TV.709', '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    'Style: main,' + o.font + ',' + fsz + ',&H00FFFFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,3,1,5,60,60,60,1', '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text'
  ].join('\n');
  const events = [];
  o.cues.forEach((cue, ci) => {
    const lines = allLines[ci];
    const rmap = o.ruby && o.ruby[ci] ? o.ruby[ci] : null;
    const yText = bottomY - Math.round((lines.length - 1) * lineH / 2);
    let pi = 0;
    lines.forEach((line, k) => {
      const y = yText + k * lineH;
      const yRuby = y - Math.round(lineH * 0.42) - Math.round(rsz * 0.3);
      const chars = Array.from(line);
      const widths = chars.map((ch) => charW(ch, fsz));
      const total = widths.reduce((a, b) => a + b, 0);
      let x = Math.round(W / 2 - total / 2);
      chars.forEach((ch, i) => {
        const cx = Math.round(x + widths[i] / 2);
        events.push({ s: cue.start, e: cue.end, t: '{\\an5\\pos(' + cx + ',' + y + ')\\fs' + fsz + '\\c&HFFFFFF&\\bord3\\shad1}' + escAss(ch) });
        if (rmap && !/\s/.test(ch)) {
          const item = rmap[pi++];
          if (item && isCjk(item[0]) && item[1]) {
            const py = item[1];
            // 6 字母以上的长拼音（zhuàng）在字位里缩字号，避免压到相邻拼音
            const fs2 = Array.from(py).length >= 6 ? Math.round(rsz * 0.82) : rsz;
            events.push({ s: cue.start, e: cue.end, t: '{\\an5\\pos(' + cx + ',' + yRuby + ')\\fs' + fs2 + '\\c&H00A8E9FF&\\bord2\\shad0}' + escAss(py) });
          }
        }
        x += widths[i];
      });
    });
  });
  const body = events.map((e) => 'Dialogue: 0,' + assTime(e.s) + ',' + assTime(e.e) + ',main,,0,0,0,,' + e.t).join('\n');
  return { ass: head + '\n' + body + '\n', hasEvents: events.length > 0, fsz: fsz };
}
// 一页的字幕 cue：优先用 NN.srt 的句级时间轴，缺失时整页显示 NN.txt
function pageCues(dir, p, T) {
  const n = pad(p.n);
  const srt = path.join(dir, n + '.srt');
  if (fs.existsSync(srt)) {
    const c = parseCues(fs.readFileSync(srt, 'utf8')).filter((x) => x.text && x.text.length <= 120);
    if (c.length) return c.map((x) => ({ start: x.start, end: Math.min(x.end, T), text: x.text }));
  }
  const txt = path.join(dir, n + '.txt');
  const raw = fs.existsSync(txt) ? fs.readFileSync(txt, 'utf8').trim() : String(p.narration || '').replace(/【[^】]*】/g, '').trim();
  return raw ? [{ start: 0, end: T, text: raw }] : [];
}

function cmdRender(o) {
  const dir = resolveDir(o);
  const cfg = loadCfg(dir);
  const pages = cfg.pages || [];
  if (!pages.length) die('pages.json 里没有 pages[]');
  if (!mediaBin('ffmpeg') || !mediaBin('ffprobe')) die('缺少 ffmpeg/ffprobe。跑 node sb.mjs doctor 查看修复方式');
  const [W, H] = sizeOf(cfg, dir);
  const scene = numOpt(o, 'scene-seconds', 4);
  const tail = numOpt(o, 'tail', 1.0);
  const trans = numOpt(o, 'transition', 0.5);
  const allowSilent = !!o['allow-silent'];
  const bgmMode = o.bgm === undefined ? 'auto' : (o.bgm === true ? 'auto' : (o.bgm === false ? 'off' : String(o.bgm)));
  // 垫乐音量默认 0.10：实测内置曲目原样峰值 0.0dB、旁白峰值 -9.0dB，
  // 按 0.35 混音会让音乐峰值与人声持平、明显压住旁白；0.10 时垫乐峰值约 -18dB，落在人声下方。
  const bgmVol = Math.min(0.5, Math.max(0, numOpt(o, 'bgm-volume', 0.10)));
  const wantRuby = wantRubyFor(cfg, o);
  const tmp = path.join(dir, '.build');
  fs.mkdirSync(tmp, { recursive: true });

  const durs = [];
  const silent = [];
  pages.forEach((p) => {
    const n = pad(p.n);
    const mp3 = path.join(dir, n + '.mp3');
    const d = fs.existsSync(mp3) ? (probeDuration(mp3) || 0) : 0;
    if (d < 0.3) {
      // 静页会让孩子看到无声画面，交付前必须是有意为之，所以默认直接阻断
      if (!allowSilent) die('p' + n + (d ? ' 旁白音频异常（' + d.toFixed(2) + 's）' : ' 没有旁白音频') + ' → 会渲染成静页。补旁白后重跑 tts；确需无旁白场景页加 --allow-silent --scene-seconds ' + scene);
      silent.push(n);
      durs.push(+scene.toFixed(3));
    } else durs.push(+(d + tail).toFixed(3));
  });

  // 字幕 cue 与拼音一次性批量取，避免逐页反复起进程
  const cueSets = pages.map((p, i) => pageCues(dir, p, durs[i]));
  const engine = wantRuby ? pinyinEngine() : null;
  let rubyAll = null;
  if (engine) {
    const flat = [];
    cueSets.forEach((cs) => cs.forEach((c) => flat.push(c.text)));
    const got = rubyFor(flat, cfg);
    if (got && got.length === flat.length) {
      rubyAll = [];
      let k = 0;
      cueSets.forEach((cs) => { rubyAll.push(cs.map(() => got[k++])); });
    }
  }
  const font = pickCjkFont();

  const segs = [];
  pages.forEach((p, i) => {
    const n = pad(p.n);
    const img = ['png', 'jpg'].map((e) => path.join(dir, n + '.' + e)).find((f) => fs.existsSync(f));
    if (!img) die('p' + n + ' 缺画面（' + n + '.png 或 ' + n + '.jpg）');
    const T = durs[i];
    const built = buildPageAss({ W: W, H: H, font: font, aspect: cfg.aspect, cues: cueSets[i], ruby: rubyAll ? rubyAll[i] : null });
    const assName = 'subs-' + n + '.ass';
    fs.writeFileSync(path.join(tmp, assName), built.ass);
    const vf = ['scale=' + W + ':' + H + ':force_original_aspect_ratio=decrease',
      'pad=' + W + ':' + H + ':(ow-iw)/2:(oh-ih)/2:color=white'];
    // 首帧即封面：第 1 页不做起头淡入，否则社交平台取首帧会得到黑封面
    if (i > 0) vf.push('fade=t=in:st=0:d=' + trans);
    vf.push('fade=t=out:st=' + Math.max(0, T - trans).toFixed(3) + ':d=' + trans);
    if (built.hasEvents) vf.push('ass=' + assName);
    const mp3 = path.join(dir, n + '.mp3');
    const hasAudio = fs.existsSync(mp3) && (probeDuration(mp3) || 0) >= 0.3;
    const aargs = hasAudio ? ['-i', mp3] : ['-f', 'lavfi', '-t', String(T), '-i', 'anullsrc=r=44100:cl=stereo'];
    // 音频用 apad 补到整页时长，保证每页音画严格等长（否则字幕会逐页漂移）
    const fc = '[0:v]' + vf.join(',') + '[v];' + (hasAudio ? '[1:a]apad=whole_dur=' + T + '[a]' : '[1:a]anull[a]');
    const seg = path.join(tmp, 'seg-' + n + '.mp4');
    ff(['-y', '-loop', '1', '-framerate', '30', '-t', String(T), '-i', img,
      ...aargs, '-filter_complex', fc, '-map', '[v]', '-map', '[a]',
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', '30',
      '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-ac', '2', '-t', String(T), seg],
      { cwd: tmp, stdio: ['ignore', 'pipe', 'pipe'] });
    segs.push(seg);
    process.stdout.write(n + ' ');
  });

  fs.writeFileSync(path.join(tmp, 'seglist.txt'), segs.map((s) => "file '" + s + "'").join('\n'));
  const outMp4 = o.out ? path.resolve(String(o.out)) : path.join(dir, outName(cfg, dir, 'storybook') + '.mp4');
  const pick = pickBgm(dir, cfg, pages, bgmMode);
  const master = pick.file ? path.join(tmp, 'master.mp4') : outMp4;
  ff(['-y', '-f', 'concat', '-safe', '0', '-i', path.join(tmp, 'seglist.txt'), '-c', 'copy', '-movflags', '+faststart', master],
    { stdio: ['ignore', 'pipe', 'pipe'] });
  if (pick.file) {
    // normalize=0 必须显式给：amix 默认会把两路音量各除以 2，旁白会被压低 6dB
    ff(['-y', '-i', master, '-stream_loop', '-1', '-i', pick.file,
      '-filter_complex', '[1:a]volume=' + bgmVol + '[b];[0:a][b]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[a]',
      '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-shortest', outMp4],
      { stdio: ['ignore', 'pipe', 'pipe'] });
    fs.rmSync(master);
  }

  const dur = probeDuration(outMp4);
  const res = {
    ok: true, out: outMp4, width: W, height: H, pages: pages.length,
    durationSec: dur ? +dur.toFixed(2) : null,
    silentPages: silent,
    pinyin: rubyAll ? engine.name : 'off',
    bgm: pick.how, bgmMood: pick.mood, bgmVolume: pick.file ? bgmVol : undefined,
    attribution: pick.how === 'builtin' ? attributionLine(pick.mood) : undefined
  };
  if (o.json) { console.log(JSON.stringify(res)); return; }
  console.log('\n' + C.g + '✓' + C.x + ' 成片 ' + outMp4);
  console.log(C.d + '  ' + pages.length + ' 页  ' + (dur ? dur.toFixed(1) : '?') + 's  ' + W + 'x' + H +
    '  字幕句级时间轴  注音 ' + res.pinyin + (res.pinyin === 'off' ? (cfg.lang === 'zh' ? '(国语稿默认不带，要开用 --ruby)' : '(粤语稿默认不带；国语版用 --ruby)') : '') +
    '  背景乐 ' + pick.how + (pick.mood ? '(' + pick.mood + ')' : '') + '  字体 ' + font + C.x);
  if (pick.how === 'builtin') console.log(C.y + '  署名（对外发布必须保留）: ' + res.attribution + C.x);
  if (pick.how === 'none') console.log(C.y + '  没有可用背景乐（内置曲目缺失且 JOBDIR 无 bgm.mp3）；可跑 node sb.mjs bgm --dir ' + dir + ' --synth 生成兜底垫乐' + C.x);
  if (pick.how === 'missing') console.log(C.y + '  指定的背景乐不存在: ' + pick.want + C.x);
  if (silent.length) console.log(C.y + '  静页: ' + silent.join(',') + C.x);
}

/* ---------------- html（单文件离线互动课件） ---------------- */

function cmdHtml(o) {
  const dir = resolveDir(o);
  const cfg = loadCfg(dir);
  const pages = cfg.pages || [];
  if (!pages.length) die('pages.json 里没有 pages[]');
  const [W, H] = sizeOf(cfg, dir);
  const tmp = path.join(dir, '.build');
  fs.mkdirSync(tmp, { recursive: true });
  const texts = pages.map((p) => String(p.narration || '').replace(/【[^】]*】/g, '').trim());
  const wantRuby = wantRubyFor(cfg, o);
  const pys = wantRuby ? rubyFor(texts, cfg) : null;
  const items = [];
  let bytes = 0;
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i];
    const n = pad(p.n);
    const img = ['png', 'jpg'].map((e) => path.join(dir, n + '.' + e)).find((f) => fs.existsSync(f));
    let dataUrl = '';
    if (img) {
      let buf;
      const jpg = path.join(tmp, 'h-' + n + '.jpg');
      if (mediaBin('ffmpeg')) {
        // 课件必须单文件离线，图片先压成 jpg 再内嵌；直接塞 png 会让 16 页课件膨胀到几十 MB
        ff(['-y', '-i', img, '-vf',
          'scale=' + W + ':' + H + ':force_original_aspect_ratio=decrease,pad=' + W + ':' + H + ':(ow-iw)/2:(oh-ih)/2:color=white',
          '-q:v', '5', jpg]);
        buf = fs.readFileSync(jpg);
        dataUrl = 'data:image/jpeg;base64,' + buf.toString('base64');
      } else {
        buf = fs.readFileSync(img);
        dataUrl = 'data:' + (/\.jpe?g$/i.test(img) ? 'image/jpeg' : 'image/png') + ';base64,' + buf.toString('base64');
      }
      bytes += buf.length;
    }
    const mp3 = path.join(dir, n + '.mp3');
    let audio = '';
    if (fs.existsSync(mp3)) {
      const buf = fs.readFileSync(mp3);
      bytes += buf.length;
      audio = 'data:audio/mpeg;base64,' + buf.toString('base64');
    }
    let ruby = '';
    if (pys && pys[i]) {
      ruby = pys[i].map((it) => {
        const ch = it[0], py = it[1];
        if (!/[\u4e00-\u9fa5]/.test(ch)) return ch;
        return '<ruby>' + ch + '<rt>' + py + '</rt></ruby>';
      }).join('');
    } else {
      ruby = texts[i].replace(/&/g, '&amp;').replace(/</g, '&lt;');
    }
    items.push({ n: p.n, img: dataUrl, audio: audio, text: texts[i], ruby: ruby });
  }
  const dataJson = JSON.stringify(items).replace(/<\//g, '<\\/');
  const title = String(cfg.title || '绘本');
  const stInfo = styleEntry(cfg.style, dir);
  const aspInfo = aspectEntry(cfg.aspect, dir);
  const meta = [cfg.age_band + ' 岁档', stInfo ? stInfo.name : cfg.style, aspInfo ? aspInfo.label : cfg.aspect].join(' · ');

  const css = [
    '*{box-sizing:border-box}',
    'html,body{margin:0;padding:0}',
    'body{background:#171310;color:#f4ede1;font-family:"Noto Sans CJK TC","Noto Sans CJK HK","PingFang HK","Microsoft JhengHei","Noto Sans CJK SC","PingFang SC","Microsoft YaHei",system-ui,sans-serif;display:flex;flex-direction:column;align-items:center;min-height:100vh;padding:18px;box-sizing:border-box}',
    '#cover{width:100%;max-width:860px;text-align:center;margin-top:6vh}',
    '#cover img{width:100%;max-height:62vh;object-fit:contain;border-radius:18px;box-shadow:0 18px 50px rgba(0,0,0,.55);background:#fff}',
    '#cover h1{font-size:30px;margin:20px 0 6px;font-weight:700}',
    '#cover p{color:#b9ad9a;margin:0 0 22px;font-size:14px}',
    'button{background:#e8d9c3;color:#241c14;border:0;border-radius:999px;padding:11px 26px;font-size:16px;cursor:pointer;font-family:inherit}',
    'button:hover{background:#f6ead8}',
    'button:disabled{opacity:.35;cursor:default}',
    '#reader{width:100%;max-width:860px;display:flex;flex-direction:column;align-items:center;gap:12px}',
    '#stage{width:100%;max-height:68vh;object-fit:contain;border-radius:16px;background:#fff;box-shadow:0 14px 40px rgba(0,0,0,.5)}',
    '#textBox{font-size:22px;line-height:2;text-align:center;max-width:820px;min-height:2.2em}',
    'ruby{ruby-position:over} rt{font-size:.46em;color:#d9c39a;letter-spacing:0}',
    '#bar{display:flex;gap:10px;align-items:center;flex-wrap:wrap;justify-content:center}',
    '#bar label{font-size:14px;color:#b9ad9a;margin-left:8px;user-select:none}',
    '#dots{display:flex;gap:7px;flex-wrap:wrap;justify-content:center}',
    '.dot{width:11px;height:11px;border-radius:50%;background:#4a4038;cursor:pointer}',
    '.dot.on{background:#e8d9c3}',
    '.dot.read{background:#8d7a62}',
    '#tip{color:#7e7263;font-size:12px;text-align:center}'
  ].join('\n');

  const js = [
    'const P=JSON.parse(document.getElementById("pages").textContent);',
    'let i=0;const stage=document.getElementById("stage"),box=document.getElementById("textBox"),',
    'au=document.getElementById("au"),dots=document.getElementById("dots"),',
    'prev=document.getElementById("prevBtn"),next=document.getElementById("nextBtn"),',
    'play=document.getElementById("playBtn"),auto=document.getElementById("autoChk");',
    'P.forEach((p,k)=>{const d=document.createElement("div");d.className="dot";d.onclick=()=>go(k);dots.appendChild(d)});',
    // 浏览器会拦截无手势的自动播放；静默失败等于课件"哑了"，所以提示并在下一次点击时自愈
    'let pending=false;',
    'function play(){if(!P[i].audio)return;au.currentTime=0;const pr=au.play();',
    'if(pr&&pr.catch)pr.catch(()=>{pending=true;document.getElementById("soundtip").hidden=false})}',
    'document.addEventListener("pointerdown",()=>{if(!pending)return;pending=false;',
    'document.getElementById("soundtip").hidden=true;play()});',
    'function go(k){if(k<0||k>=P.length)return;i=k;const p=P[i];',
    'stage.src=p.img;box.innerHTML=p.ruby;',
    'if(p.audio){au.src=p.audio}else{au.removeAttribute("src")}',
    'prev.disabled=i===0;next.disabled=i===P.length-1;',
    'Array.from(dots.children).forEach((d,j)=>{d.className="dot"+(j===i?" on":(j<i?" read":""))});',
    'if(auto.checked&&p.audio)play()}',
    'function speak(){play()}',
    'prev.onclick=()=>go(i-1);next.onclick=()=>go(i+1);play.onclick=speak;',
    'au.onended=()=>{if(auto.checked&&i<P.length-1)go(i+1)};',
    'document.addEventListener("keydown",(e)=>{if(e.key==="ArrowRight")go(i+1);',
    'if(e.key==="ArrowLeft")go(i-1);if(e.key===" "){e.preventDefault();speak()}});',
    'document.getElementById("startBtn").onclick=()=>{document.getElementById("cover").hidden=true;',
    'document.getElementById("reader").hidden=false;go(0)};'
  ].join('\n');

  const html = [
    '<!DOCTYPE html>',
    '<html lang="' + (cfg.lang === 'zh' ? 'zh-CN' : 'zh-HK') + '"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    '<title>' + title.replace(/</g, '&lt;') + '</title>',
    '<style>' + css + '</style></head><body>',
    '<div id="cover">',
    '<img id="coverImg" alt="封面" src="' + (items[0] ? items[0].img : '') + '">',
    '<h1>' + title.replace(/</g, '&lt;') + '</h1>',
    '<p>' + meta + '</p>',
    '<button id="startBtn">开始阅读</button>',
    '</div>',
    '<div id="reader" hidden>',
    '<img id="stage" alt="画面">',
    '<div id="textBox"></div>',
    '<div id="bar">',
    '<button id="prevBtn">上一页</button>',
    '<button id="playBtn">朗读本页</button>',
    '<button id="nextBtn">下一页</button>',
    '<label><input type="checkbox" id="autoChk" checked> 自动朗读</label>',
    '</div>',
    '<div id="dots"></div>',
    '<div id="soundtip" hidden>🔊 浏览器拦截了自动播放——点一下页面任意位置即可开始朗读</div>',
    '<div id="tip">键盘 ← → 翻页，空格重读本页 · 单文件离线，无网络请求</div>',
    '</div>',
    '<audio id="au" preload="none"></audio>',
    '<script type="application/json" id="pages">' + dataJson + '</script>',
    '<script>' + js + '</script>',
    '</body></html>'
  ].join('\n');

  const outHtml = path.join(dir, outName(cfg, dir, 'storybook') + '.html');
  fs.writeFileSync(outHtml, html);
  console.log(C.g + '✓' + C.x + ' 课件 ' + outHtml);
  console.log(C.d + '  ' + pages.length + ' 页  ' + (Math.round(bytes / 1024)) + ' KB 内嵌资源  拼音 ' + (pys ? '逐字 ruby' : '关') + '  语言 ' + (cfg.lang === 'zh' ? 'zh-CN' : 'zh-HK') + '  离线单文件' + C.x);
}

/* ---------------- sync（任意 TTS 后端落盘后，脚本化生成 srt/txt 并做时长自检） ---------------- */

function cmdSync(o) {
  const dir = resolveDir(o);
  const cfg = loadCfg(dir);
  const pages = cfg.pages || [];
  if (!pages.length) die('pages.json 里没有 pages[]');
  let ok = 0, miss = 0, bad = 0;
  for (const p of pages) {
    const n = pad(p.n);
    const mp3 = path.join(dir, n + '.mp3');
    if (!fs.existsSync(mp3)) { console.log(C.y + '!' + C.x + ' ' + n + ' 缺 ' + n + '.mp3 —— 请先用任意 TTS 后端合成并按同号落盘'); miss++; continue; }
    const dur = probeDuration(mp3) || 0;
    const text = String(p.narration || '').replace(/【[^】]*】/g, '').trim();
    const chars = countChars(p.narration);
    if (!dur) { console.log(C.r + '✗' + C.x + ' ' + n + ' 音频无法解析'); bad++; continue; }
    if (chars && dur < chars * 0.18) {
      console.log(C.r + '✗' + C.x + ' ' + n + ' 时长自检不通过: ' + dur.toFixed(1) + 's < ' + chars + '×0.18s —— 换音色/语速重合成，不要手工放行');
      bad++;
      continue;
    }
    const sents = text.split(/(?<=[。！？；…!?;])/).map((s) => s.trim()).filter(Boolean);
    const total = sents.reduce((a, s) => a + countChars(s), 0) || 1;
    let t = 0;
    const cues = sents.map((s) => {
      const d = dur * countChars(s) / total;
      const c = { start: t, end: Math.min(dur, t + d), text: s };
      t += d;
      return c;
    });
    fs.writeFileSync(path.join(dir, n + '.srt'), cues.map((c, i) => (i + 1) + '\n' + srtTime(c.start) + ' --> ' + srtTime(c.end) + '\n' + c.text).join('\n\n') + '\n');
    fs.writeFileSync(path.join(dir, n + '.txt'), text + '\n');
    ok++;
    console.log(C.g + '✓' + C.x + ' ' + n + '  ' + dur.toFixed(1) + 's / ' + chars + ' 字  字幕 ' + cues.length + ' 句');
  }
  console.log((bad ? C.r : C.g) + 'sync 完成：' + ok + ' 页' + (miss ? '，缺音频 ' + miss + ' 页' : '') + (bad ? '，自检失败 ' + bad + ' 页' : '') + C.x);
  if (bad || miss) process.exit(1);
}

/* ---------------- doctor（合并原 ensure-env + media-tools） ---------------- */

function cmdDoctor(o) {
  const rep = {
    node: process.version,
    platform: process.platform + '/' + process.arch,
    deps: DEPS,
    ffmpeg: mediaBin('ffmpeg'),
    ffprobe: mediaBin('ffprobe'),
    pinyin: null,
    pinyinPro: hasPinyinPro(),
    edgeTts: null,
    font: pickCjkFont(),
    bgm: BGM_MOODS.filter((m) => fs.existsSync(path.join(SKILL_DIR, 'bgm', m + '.mp3')))
  };
  const eng = pinyinEngine();
  rep.pinyin = eng ? eng.name : null;
  const runner = detectEdgeTts();
  rep.edgeTts = runner ? (runner.prefix.length ? runner.cmd + ' ' + runner.prefix.join(' ') : runner.cmd) : null;
  rep.edgeTtsVersion = runner ? edgeTtsVersion(runner.cmd, runner.prefix, runner.env) : '';

  if (o.install) {
    const need = [];
    if (!rep.ffmpeg || !rep.ffprobe) need.push('ffmpeg-static', 'ffprobe-static');
    // 装了 pypinyin 也补 pinyin-pro：它是 Node 原生，不必为注音引入 Python 依赖。
    // 注意两者多音字消歧各有对错（实测「背着」「重重的」各错一半），机器注音都要人工复核，
    // 复核发现错字用 pages.json 的 pinyin_fix 纠正。
    if (!rep.pinyinPro) need.push('pinyin-pro');
    if (need.length) {
      fs.mkdirSync(DEPS, { recursive: true });
      if (!fs.existsSync(path.join(DEPS, 'package.json'))) {
        fs.writeFileSync(path.join(DEPS, 'package.json'), '{"name":"storybook-studio-deps","private":true}\n');
      }
      const r = spawnSync(IS_WIN ? 'npm.cmd' : 'npm', ['install', ...need, '--no-audit', '--no-fund'], { cwd: DEPS, encoding: 'utf8' });
      rep.install = r.status === 0 ? 'ok: ' + need.join(', ') : 'npm 失败: ' + String(r.stderr || '').slice(-300);
    } else rep.install = '无需安装';
    // edge-tts：缺失要装，过时（<7.1）也要装 —— 旧版会被 Bing 端 403
    const edgeOutdated = rep.edgeTtsVersion && versionLt(rep.edgeTtsVersion, EDGE_TTS_MIN);
    if (!rep.edgeTts || edgeOutdated) {
      // 装进 SB_DEPS/python：跟着工作区走，持久且不污染系统目录（/usr/local 会被环境清理掉）
      // 用 venv（--target 装不进依赖解析，会缺包），Windows 上探测 python / py -3
      const pyDir = path.join(DEPS, 'python');
      const mirror = ['-i', 'https://mirrors.aliyun.com/pypi/simple/', '--trusted-host', 'mirrors.aliyun.com'];
      const pyProbes = [['python3', []], ['python', []], ['py', ['-3']]];
      const tries = [];
      for (const [cmd, extra] of pyProbes) {
        tries.push({ cmd: cmd, extra: extra, args: ['-m', 'venv', pyDir] });
      }
      let last = '';
      let venvOk = false;
      for (const t of tries) {
        if (fs.existsSync(path.join(pyDir, 'Scripts', 'python.exe')) || fs.existsSync(path.join(pyDir, 'bin', 'python3'))) { venvOk = true; break; }
        const r = spawnSync(t.cmd, t.extra.concat(t.args), { encoding: 'utf8' });
        if (r.status === 0) { venvOk = true; break; }
        last = String(r.stderr || '').slice(-200);
      }
      const vpy = fs.existsSync(path.join(pyDir, 'Scripts', 'python.exe'))
        ? path.join(pyDir, 'Scripts', 'python.exe')
        : path.join(pyDir, 'bin', 'python3');
      if (venvOk && fs.existsSync(vpy)) {
        const pipTries = [
          ['-m', 'pip', 'install'].concat(mirror, ['--upgrade', 'edge-tts', '-q']),
          ['-m', 'pip', 'install', '--upgrade', 'edge-tts', '-q']
        ];
        for (const args of pipTries) {
          const r = spawnSync(vpy, args, { encoding: 'utf8' });
          if (r.status === 0) { rep.installEdgeTts = 'ok → ' + pyDir; venvOk = 'installed'; break; }
          last = String(r.stderr || '').slice(-200);
        }
      }
      if (venvOk !== 'installed') {
        // 退路：--target 装到 SB_DEPS/python（Windows 用 Scripts 子目录）
        const targetTries = [
          ['-m', 'pip', 'install'].concat(mirror, ['--target', pyDir, 'edge-tts', '-q']),
          ['-m', 'pip', 'install', '--target', pyDir, 'edge-tts', '-q']
        ];
        for (const args of targetTries) {
          for (const [cmd, extra] of pyProbes) {
            const r = spawnSync(cmd, extra.concat(args), { encoding: 'utf8' });
            if (r.status === 0) { rep.installEdgeTts = 'ok → ' + pyDir; venvOk = 'installed'; break; }
            last = String(r.stderr || '').slice(-200);
          }
          if (venvOk === 'installed') break;
        }
      }
      if (venvOk !== 'installed') {
        for (const args of [
          ['-m', 'pip', 'install'].concat(mirror, ['--user', 'edge-tts', '-q']),
          ['-m', 'pip', 'install', '--user', 'edge-tts', '-q'],
          ['-m', 'pip', 'install', 'edge-tts', '-q']
        ]) {
          for (const [cmd, extra] of pyProbes) {
            const r = spawnSync(cmd, extra.concat(args), { encoding: 'utf8' });
            if (r.status === 0) { rep.installEdgeTts = 'ok → 系统/用户 site'; venvOk = 'installed'; break; }
            last = String(r.stderr || '').slice(-200);
          }
          if (venvOk === 'installed') break;
        }
      }
      if (!rep.installEdgeTts) rep.installEdgeTts = 'pip 失败（可改用任意 TTS 后端落盘 NN.mp3 后跑 sb.mjs sync）: ' + last;
    }
    for (const k of Object.keys(BIN_CACHE)) delete BIN_CACHE[k];
    _pyEngine = undefined;
    const runner2 = detectEdgeTts();
    rep.edgeTts = runner2 ? (runner2.prefix.length ? runner2.cmd + ' ' + runner2.prefix.join(' ') : runner2.cmd) : null;
    rep.ffmpeg = mediaBin('ffmpeg');
    rep.ffprobe = mediaBin('ffprobe');
    const e2 = pinyinEngine();
    rep.pinyin = e2 ? e2.name : null;
    rep.pinyinPro = hasPinyinPro();
  }

  const renderOk = !!(rep.ffmpeg && rep.ffprobe);
  if (o.json) { console.log(JSON.stringify(Object.assign({ renderOk: renderOk }, rep), null, 2)); process.exit(renderOk ? 0 : 3); }
  const mark = (v) => (v ? C.g + '✓' + C.x : C.r + '✗' + C.x);
  console.log(C.b + '环境体检' + C.x + C.d + '  ' + rep.platform + '  node ' + rep.node + C.x);
  console.log('  ' + mark(rep.ffmpeg) + ' ffmpeg    ' + (rep.ffmpeg || '缺失'));
  console.log('  ' + mark(rep.ffprobe) + ' ffprobe   ' + (rep.ffprobe || '缺失'));
  console.log('  ' + mark(rep.pinyin) + ' 拼音注音  ' + (rep.pinyin || '缺失（默认不需要；只有 --ruby 才用到）'));
  console.log('  ' + mark(rep.edgeTts) + ' edge-tts  ' + (rep.edgeTts || '缺失 → 用任意 TTS 后端落盘 NN.mp3 后跑 sb.mjs sync'));
  console.log('  ' + mark(rep.bgm.length === BGM_MOODS.length) + ' 内置背景乐 ' + rep.bgm.length + '/' + BGM_MOODS.length + (rep.bgm.length < BGM_MOODS.length ? ' → 缺的档位用 sb.mjs bgm --synth 兜底' : ''));
  console.log('  ' + C.d + '字幕字体  ' + rep.font + '（可用 SUBTITLE_FONT 覆盖）' + C.x);
  console.log('  ' + C.d + '默认语言  粤语 zh-HK：' + VOICE_PRESETS['旁白'].voice + ' / ' + VOICE_PRESETS['女童'].voice + ' / ' + VOICE_PRESETS['男童'].voice + '（字幕默认不带拼音）' + C.x);
  if (rep.install) console.log('  ' + C.d + '安装: ' + rep.install + (rep.installEdgeTts ? ' / edge-tts: ' + rep.installEdgeTts : '') + C.x);
  console.log(renderOk
    ? C.g + '渲染链路就绪' + C.x + C.d + '（依赖目录 ' + DEPS + '，可用 SB_DEPS 改）' + C.x
    : C.r + '渲染链路不可用' + C.x + C.d + ' —— 跑 node sb.mjs doctor --install 自动补齐' + C.x);
  process.exit(renderOk ? 0 : 3);
}

/* ---------------- images（本地生图后端：一次一页，自动落盘与比例校验） ---------------- */

// 提示词文件带文件头（style/page/attempt/verdict），后端要的是纯正文
function stripPromptHead(text) {
  const s = String(text || '');
  const m = s.match(/^---\n[\s\S]*?\n---\n/);
  return (m ? s.slice(m[0].length) : s).trim();
}
function shellQuote(s) {
  return "'" + String(s).replace(/'/g, "'\\''") + "'";
}

function cmdImages(o) {
  const dir = resolveDir(o);
  const cfg = loadCfg(dir);
  const pages = cfg.pages || [];
  if (!pages.length) die('pages.json 里没有 pages[]');
  const cmdTpl = String(o.cmd || '');
  if (!cmdTpl) die('需要 --cmd "<命令模板>"，占位符：{file} {prompt_file} {prompt} {n} {out} {dir}');
  // --arg-template：平台后端用参数文件接提示词，{args_file} 指向它（提示词全文不进对话）
  let argsTpl = null;
  const argsTplPath = o['arg-template'] ? String(o['arg-template']) : null;
  if (argsTplPath) {
    try { argsTpl = loadTemplate(argsTplPath); }
    catch (e) { die(String(e.message || e)); }
  }
  const only = o.only ? String(o.only).split(',').map((s) => s.trim()).filter(Boolean) : null;
  const force = !!o.force;
  const dry = !!o['dry-run'];
  const styleId = String(cfg.style || 'kidsbook');
  const [W, H] = sizeOf(cfg, dir);
  const aspInfo = aspectEntry(cfg.aspect, dir);
  const wantRatio = aspInfo ? aspInfo.ratio : ASPECTS[cfg.aspect].ratio;
  const secs = numOpt(o, 'timeout', 600);
  let ok = 0, skip = 0, bad = 0;
  // --json：逐页结果（页号 / 状态 / 尺寸 / 耗时 / 跳过与否），供出图工作台消费
  const rows = [];
  const say = (s) => { if (!o.json) console.log(s); };
  const tAll = Date.now();
  for (const p of pages) {
    const n = pad(p.n);
    if (only && only.indexOf(n) < 0 && only.indexOf(String(p.n)) < 0) {
      rows.push({ page: n, n: p.n, status: 'not-selected', action: 'not-selected', skipped: true, forced: false, width: null, height: null, ratio: null, ms: 0, message: '不在 --only 名单里，未处理' });
      continue;
    }
    const t0 = Date.now();
    const md = path.join(dir, 'prompts', n + '-' + styleId + '.md');
    if (!fs.existsSync(md)) {
      say(C.y + '! ' + n + ' 缺提示词文件（先跑 sb.mjs prompts）' + C.x);
      rows.push({ page: n, n: p.n, status: 'no-prompt', action: 'no-prompt', skipped: true, forced: force, width: null, height: null, ratio: null, ms: Date.now() - t0, message: '缺提示词文件' });
      bad++; continue;
    }
    const body = stripPromptHead(fs.readFileSync(md, 'utf8'));
    const pf = path.join(dir, 'prompts', n + '-' + styleId + '.prompt.txt');
    fs.writeFileSync(pf, body + '\n');
    const outPath = path.join(dir, n + '.png');
    // 参数文件（可选）：平台后端按参数文件接提示词
    let argsFile = '';
    if (argsTpl) {
      const it = { n: p.n, page: n, style: styleId, prompt: body, prompt_file: pf, file: md, out: outPath, dir: dir };
      const filled = renderTemplate(argsTpl, it, { aspect: cfg.aspect, aspect_ratio: aspectRatioLabel(cfg.aspect) });
      argsFile = path.join(dir, 'prompts', 'args', n + '.json');
      fs.mkdirSync(path.dirname(argsFile), { recursive: true });
      fs.writeFileSync(argsFile, JSON.stringify(filled, null, 2));
    }
    const cmdLine = cmdTpl
      .replace(/\{file\}/g, md)
      .replace(/\{prompt_file\}/g, pf)
      .replace(/\{prompt\}/g, shellQuote(body))
      .replace(/\{n\}/g, n)
      .replace(/\{out\}/g, outPath)
      .replace(/\{args_file\}/g, argsFile)
      .replace(/\{dir\}/g, dir);
    if (dry) {
      say(C.b + '[dry] ' + n + C.x + ' ' + cmdLine);
      rows.push({ page: n, n: p.n, status: 'dry-run', action: 'dry-run', skipped: false, forced: force, width: null, height: null, ratio: null, ms: Date.now() - t0, message: cmdLine });
      continue;
    }
    // 已有画面默认跳过：重出要显式点名，这是省算力/额度的关键
    const has = ['png', 'jpg', 'jpeg', 'webp'].map((e) => path.join(dir, n + '.' + e)).find((f) => fs.existsSync(f));
    if (has && !force && !only) {
      say(C.d + '· ' + n + ' 已有画面，跳过（要重出：--only ' + n + '）' + C.x);
      rows.push({ page: n, n: p.n, status: 'skipped', action: 'skipped-existing', skipped: true, forced: false, width: null, height: null, ratio: null, ms: Date.now() - t0, message: '已有画面，跳过（要重出：--only ' + n + '）' });
      skip++; continue;
    }
    const r = spawnSync(cmdLine, { cwd: dir, shell: true, encoding: 'utf8', timeout: secs * 1000 });
    if (r.status !== 0) {
      say(C.r + '✗ ' + n + ' 后端失败: ' + String(r.stderr || r.stdout || '').slice(-240) + C.x);
      rows.push({ page: n, n: p.n, status: 'failed', action: 'failed', skipped: false, forced: force, width: null, height: null, ratio: null, ms: Date.now() - t0, message: String(r.stderr || r.stdout || '').slice(-240) });
      bad++; continue;
    }
    const img = ['png', 'jpg', 'jpeg', 'webp'].map((e) => path.join(dir, n + '.' + e)).find((f) => fs.existsSync(f));
    if (!img) {
      say(C.r + '✗ ' + n + ' 后端跑完但没落盘 ' + n + '.png' + C.x);
      rows.push({ page: n, n: p.n, status: 'failed', action: 'failed', skipped: false, forced: force, width: null, height: null, ratio: null, ms: Date.now() - t0, message: '后端跑完但没落盘 ' + n + '.png' });
      bad++; continue;
    }
    const sz = imageSize(img);
    if (!sz) {
      say(C.r + '✗ ' + n + ' 读不出图片尺寸' + C.x);
      rows.push({ page: n, n: p.n, status: 'failed', action: 'failed', skipped: false, forced: force, width: null, height: null, ratio: null, ms: Date.now() - t0, message: '读不出图片尺寸' });
      bad++; continue;
    }
    const ratio = sz.w / sz.h;
    if (Math.abs(ratio - wantRatio) / wantRatio > 0.02) {
      say(C.r + '✗ ' + n + ' 比例 ' + ratio.toFixed(3) + ' ≠ ' + cfg.aspect + '（' + (aspInfo ? aspInfo.label : cfg.aspect) + '）' + C.x);
      rows.push({ page: n, n: p.n, status: 'failed', action: 'failed', skipped: false, forced: force, width: sz.w, height: sz.h, ratio: Number(ratio.toFixed(4)), ms: Date.now() - t0, message: '比例 ' + ratio.toFixed(3) + ' ≠ ' + cfg.aspect });
      bad++; continue;
    }
    if (Math.min(sz.w, sz.h) < Math.min(W, H)) say(C.y + '! ' + n + ' 短边 ' + Math.min(sz.w, sz.h) + ' 小于成片短边 ' + Math.min(W, H) + C.x);
    say(C.g + '✓' + C.x + ' ' + n + '  ' + sz.w + 'x' + sz.h + ' → ' + path.basename(img));
    rows.push({ page: n, n: p.n, status: 'ok', action: (has ? 'regenerated' : 'generated'), skipped: false, forced: force, width: sz.w, height: sz.h, ratio: Number(ratio.toFixed(4)), ms: Date.now() - t0, message: path.basename(img) });
    ok++;
  }
  if (o.json) {
    console.log(JSON.stringify({
      ok: !bad, dir: dir, style: styleId, aspect: cfg.aspect,
      only: only, force: force, dryRun: dry,
      pages: rows,
      summary: {
        total: pages.length, processed: rows.filter((x) => x.status !== 'not-selected').length,
        ok: ok, skipped: skip, failed: bad,
        notSelected: rows.filter((x) => x.status === 'not-selected').length,
        ms: Date.now() - tAll
      }
    }, null, 2));
    if (bad) process.exit(1);
    return;
  }
  console.log((bad ? C.y : C.g) + '本地生图：成功 ' + ok + ' 页' + (skip ? '，跳过 ' + skip : '') + (bad ? '，失败 ' + bad : '') + C.x);
  if (bad) process.exit(1);
}

/* ---------------- bgm（合并原 make-bgm：选曲报告 + 无授权负担的合成兜底） ---------------- */

const PAD_RECIPES = {
  gentle: { seed: 20260914, prog: ['C', 'Am', 'F', 'G', 'C', 'Am', 'F', 'G', 'C', 'F'], dur: 6, padOct: -1, padVol: 0.30, melOct: 1, dens: 0.42, melVol: 0.16, step: 2, bright: false },
  playful: { seed: 20260915, prog: ['C', 'G', 'Am', 'F', 'C', 'G', 'F', 'C', 'Am', 'G'], dur: 4.5, padOct: -1, padVol: 0.26, melOct: 1, dens: 0.62, melVol: 0.17, step: 3, bright: true },
  calm: { seed: 20260916, prog: ['C', 'Am', 'F', 'C', 'Am', 'F', 'C', 'Am', 'F', 'C'], dur: 6.5, padOct: -1, padVol: 0.32, melOct: 0, dens: 0.22, melVol: 0.12, step: 1, bright: false },
  dreamy: { seed: 20260917, prog: ['C', 'F', 'Am', 'G', 'C', 'F', 'Am', 'G', 'C', 'F'], dur: 6.5, padOct: 0, padVol: 0.24, melOct: 1, dens: 0.30, melVol: 0.13, step: 2, bright: true },
  lullaby: { seed: 20260918, prog: ['C', 'Am', 'F', 'G', 'C', 'Am', 'F', 'G', 'C', 'F'], dur: 6.2, padOct: -1, padVol: 0.30, melOct: 1, dens: 0.36, melVol: 0.14, step: 1, bright: false },
  cheerful: { seed: 20260919, prog: ['C', 'G', 'F', 'C', 'G', 'Am', 'F', 'C', 'G', 'F'], dur: 4.2, padOct: -1, padVol: 0.28, melOct: 1, dens: 0.66, melVol: 0.18, step: 4, bright: true }
};
// 绵长轻音乐垫乐：和弦铺底（失谐双振荡器 + 慢起音）+ 五声音阶随机游走点缀，无打击乐，循环友好
function synthPad(mood) {
  const SR = 44100, C4 = 261.63;
  const freq = (semi) => C4 * Math.pow(2, semi / 12);
  const CH = { C: [0, 4, 7], Am: [-3, 0, 4], F: [-7, -3, 0], G: [-5, -1, 2] };
  const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
  const R = PAD_RECIPES[mood] || PAD_RECIPES.gentle;
  let seed = R.seed;
  const rnd = () => {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const totalSec = R.prog.length * R.dur;
  const total = Math.round(totalSec * SR);
  const L = new Float64Array(total), Rt = new Float64Array(total);
  const xf = Math.min(1.5, R.dur * 0.25);
  R.prog.forEach((name, ci) => {
    const start = Math.round(ci * R.dur * SR), len = Math.round(R.dur * SR);
    for (const s of CH[name]) {
      for (const det of [1, 1.0028]) {
        const nf = freq(s + R.padOct * 12);
        for (let i = 0; i < len; i++) {
          const gi = start + i;
          if (gi >= total) break;
          const t = i / SR;
          let w = 1;
          if (ci > 0 && i < xf * SR) w = Math.min(w, i / (xf * SR));
          if (ci < R.prog.length - 1 && i > len - xf * SR) w = Math.min(w, (len - i) / (xf * SR));
          const slow = 0.85 + 0.15 * Math.sin(2 * Math.PI * 0.13 * t + ci);
          const v = R.padVol * w * slow * (
            Math.sin(2 * Math.PI * nf * det * t) * 0.6 +
            Math.sin(2 * Math.PI * nf * det * 2 * t) * (R.bright ? 0.10 : 0.05) +
            Math.sin(2 * Math.PI * nf * det * 0.5 * t) * 0.18
          );
          L[gi] += v; Rt[gi] += v * 0.96;
        }
      }
    }
  });
  let tCur = 1.2, idx = 5;
  const melEnd = totalSec - 2.0;
  while (tCur < melEnd) {
    const dur = [0.5, 0.8, 1.2, 1.6, 2.2][Math.floor(rnd() * 5)];
    const rest = rnd() < (1 - R.dens);
    idx = Math.max(0, Math.min(PENTA.length - 1, idx + Math.round((rnd() * 2 - 1) * R.step)));
    if (!rest) {
      const nf = freq(PENTA[idx] + R.melOct * 12);
      const start = Math.round(tCur * SR), len = Math.round(Math.min(dur, melEnd - tCur) * SR);
      for (let i = 0; i < len; i++) {
        const gi = start + i;
        if (gi >= total) break;
        const t = i / SR;
        const env = Math.min(1, t / 0.04) * Math.exp(-1.6 * t) * Math.min(1, (len - i) / (0.25 * SR));
        const v = R.melVol * env * (Math.sin(2 * Math.PI * nf * t) * 0.62 + Math.sin(2 * Math.PI * nf * 2 * t) * (R.bright ? 0.14 : 0.07));
        L[gi] += v * 0.85; Rt[gi] += v;
      }
    }
    tCur += dur * (rest ? 1.15 : 1);
    if (rnd() < 0.18) tCur += 0.4 * rnd();
  }
  const fade = Math.round(1.5 * SR);
  for (let i = 0; i < fade; i++) {
    const g = i / fade;
    L[i] *= g; Rt[i] *= g; L[total - 1 - i] *= g; Rt[total - 1 - i] *= g;
  }
  let peak = 0;
  for (let i = 0; i < total; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(Rt[i]));
  const g = peak > 0 ? 0.86 / peak : 1;
  const buf = Buffer.alloc(44 + total * 4);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + total * 4, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(total * 4, 40);
  for (let i = 0; i < total; i++) {
    buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(L[i] * g * 32767))), 44 + i * 4);
    buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(Rt[i] * g * 32767))), 46 + i * 4);
  }
  return buf;
}

function cmdBgm(o) {
  const dir = resolveDir(o);
  const cfg = loadCfg(dir);
  const pages = cfg.pages || [];
  const m = resolveMood(cfg, pages);
  const howText = m.how === 'declared' ? 'pages.json 的 mood' : (m.how === 'keyword' ? '旁白关键词启发式' : '默认 gentle');
  if (o.synth) {
    if (!mediaBin('ffmpeg')) die('缺少 ffmpeg，无法把垫乐转成 mp3');
    const wav = path.join(dir, '.build', 'bgm.wav');
    fs.mkdirSync(path.dirname(wav), { recursive: true });
    fs.writeFileSync(wav, synthPad(m.mood));
    const out = path.join(dir, 'bgm.mp3');
    ff(['-y', '-i', wav, '-codec:a', 'libmp3lame', '-b:a', '160k', out]);
    fs.rmSync(wav);
    console.log(C.g + '✓' + C.x + ' 兜底垫乐 ' + m.mood + ' → ' + out);
    console.log(C.d + '  代码合成，无第三方授权负担；render 会优先用 JOBDIR/bgm.mp3' + C.x);
    return;
  }
  const pick = pickBgm(dir, cfg, pages, 'auto');
  // 署名与授权看生效清单（catalog 导入的 BGM 也带署名行）
  const catBgm = effectiveMaps(dir).bgm.get(m.mood) || null;
  const attribution = pick.how === 'builtin' ? (catBgm && catBgm.attribution ? catBgm.attribution : attributionLine(m.mood)) : (catBgm && catBgm.attribution ? catBgm.attribution : '');
  const license = catBgm && catBgm.license ? catBgm.license : '';
  const volume = Math.min(0.5, Math.max(0, numOpt(o, 'bgm-volume', 0.10)));
  if (o.json) {
    console.log(JSON.stringify({
      ok: true, dir: dir,
      mood: m.mood, moodHow: m.how,
      file: pick.file || null, how: pick.how,
      title: (catBgm && catBgm.name) || (BGM_TRACKS[m.mood] ? BGM_TRACKS[m.mood].title : ''),
      attribution: attribution || null,
      license: license || null,
      selfLicensed: !attribution && !license,
      volume: pick.file ? volume : null,
      volumeDefault: 0.10
    }, null, 2));
    return;
  }
  console.log(C.b + '背景乐' + C.x + ' 情绪档 ' + m.mood + C.d + '（' + howText + '）' + C.x);
  console.log('  当前会播放: ' + (pick.file ? pick.file + '  [' + pick.how + ']' : '无'));
  if (pick.how === 'builtin') console.log(C.y + '  署名（对外发布必须保留）: ' + attributionLine(m.mood) + C.x);
  console.log(C.d + '  换曲: 自选音乐存成 ' + path.join(dir, 'bgm.mp3') + '；或 node sb.mjs bgm --dir ' + dir + ' --synth' + C.x);
}

/* ---------------- 入口 ---------------- */

const HELP = [
  'storybook-studio — 儿童有声绘本流水线',
  '',
  '  sb.mjs init    --theme <主题> [--out <目录>] [--age 3-4|4-5|5-6|6-8|8-10|10-12]',
  '                 [--aspect horizontal|vertical|square|classic|portrait43] [--res 720p|1080p]',
  '                 [--style kidsbook] [--mood gentle] [--lang yue|zh] [--pages N] [--chars N] [--force]',
  '  sb.mjs prompts [--dir <JOBDIR>] [--style <id>] [--lang zh|en] [--attempt N] [--bundle]',
  '                 [--emit-args --arg-template <模板.json>]   # 参数文件直送后端，提示词不进上下文',
  '  sb.mjs doctor  [--install] [--json]   # 环境体检；--install 把缺失依赖装到 SB_DEPS（默认 ~/.cache/storybook-studio）',
  '  sb.mjs check   [--dir <JOBDIR>] [--docs] [--json]',
  '  sb.mjs tts     [--dir <JOBDIR>] [--attempt N]',
  '  sb.mjs sync    [--dir <JOBDIR>]   # 任意 TTS 后端落盘后生成 srt/txt 并做时长自检',
  '  sb.mjs render  [--dir <JOBDIR>] [--out <成片路径>] [--ruby|--no-ruby] [--bgm auto|off|<路径>] [--bgm-volume 0.10]',
  '                 [--transition 0.5] [--tail 1.0] [--allow-silent] [--scene-seconds 4] [--json]',
  '  sb.mjs images  [--dir <JOBDIR>] --cmd "<模板>" [--only 03,04] [--force] [--dry-run] [--json]',
  '                 [--arg-template <模板.json>]   # 平台后端：生成 prompts/args/NN.json，{args_file} 指向它',
  '                 # 占位符 {file} {prompt_file} {prompt} {n} {out} {dir} {args_file}；已有画面默认跳过',
  '  sb.mjs bgm     [--dir <JOBDIR>] [--synth] [--json]   # 看当前选曲与署名；--synth 生成无授权负担的兜底垫乐',
  '  sb.mjs template save  --name <名称> [--dir <JOBDIR>] [--scope global|project]   # 把当前项目配置存成模板',
  '  sb.mjs template list  [--dir <JOBDIR>] [--json]',
  '  sb.mjs template apply --name <名称> [--dir <JOBDIR>]   # 模板套到目标项目（pages[] 与 title 不动）',
  '  sb.mjs batch --plan <计划.json> [--out <目录>] [--dry-run] [--json]   # 按计划批量建项目并跑流水线',
  '  sb.mjs serve --mcp [--http <端口>]   # MCP server：写稿任务队列 + 流水线工具',
  '                 # stdio 默认（给 Claude Desktop 一类 MCP client）；--http 给本机 sidecar 与助手接单',
  '                 # 工具：sb_draft_create / sb_draft_jobs / sb_draft_claim / sb_draft_submit / sb_draft_fail',
  '                 #       sb_pages / sb_check / sb_spec / sb_wording / sb_project_list',
  '  sb.mjs html    [--dir <JOBDIR>] [--ruby|--no-ruby]   # 注音：粤语稿默认不带、国语稿默认带',
  '  sb.mjs spec    [all|aspect|style|voice|sound|format|age|scale|subtitle|bgm|env] [--json]',
  '                 # --json 返回合并后的生效清单（内置 + 全局 + 项目），每条带 source/overridable/sourceFile',
  '',
  CATALOG_HELP,
  '',
  '  默认：粤语(zh-HK) + 繁体口语稿 + 字幕不带拼音；--lang zh 切国语，--ruby 开国语注音',
  '  唯一事实源: <JOBDIR>/pages.json'
].join('\n');

const argv = process.argv.slice(2);
const cmd = argv[0];
const opts = parseArgs(argv.slice(1));
const CMDS = { init: cmdInit, prompts: cmdPrompts, check: cmdCheck, tts: cmdTts, sync: cmdSync, render: cmdRender, html: cmdHtml, spec: cmdSpec, doctor: cmdDoctor, bgm: cmdBgm, images: cmdImages, catalog: cmdCatalog, template: cmdTemplate, batch: cmdBatch, serve: cmdServe };
if (!cmd || !CMDS[cmd]) {
  console.log(HELP);
  process.exit(cmd ? 1 : 0);
}
try {
  const r = CMDS[cmd](opts);
  if (r && typeof r.then === 'function') r.catch((e) => die(e && e.message ? e.message : String(e)));
} catch (e) {
  die(e && e.message ? e.message : String(e));
}
