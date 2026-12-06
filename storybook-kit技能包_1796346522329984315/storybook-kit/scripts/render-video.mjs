#!/usr/bin/env node
// 渲染有声绘本成片（纯 ffmpeg 本地）：静帧 + 旁白 + 烧录中文字幕（可选逐字拼音注音）+ 背景乐混音 + 淡入淡出转场 + concat。
// 用法: node render-video.mjs <JOBDIR> [--aspect horizontal] [--resolution 720p]
//        [--subtitle on|off] [--pinyin on|off] [--bgm auto|off|<path>] [--bgm-volume 0.35]
//        [--tail-seconds 1.0] [--scene-seconds 4]
//        [--transition-seconds 0.5] [--out 默认 <主题>.mp4]
// 成功输出 JSON: {"status":"done","out","width","height","durationSec","bytes","silentPages","narrationPages","pinyin","bgm"}
import { spawnSync } from 'child_process';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import fs from 'fs';
import path from 'path';
import { listAssets, loadManifest, resolveAsset } from './page-manifest.mjs';
import { ffmpegHint, resolveFfmpeg, resolveFfprobe } from './media-tools.mjs';

const args = process.argv.slice(2);
function argVal(name, def) { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : def; }
function fail(msg, code = 1) { console.error(msg); process.exit(code); }
function sh(cmd, a, opts = {}) {
  const r = spawnSync(cmd, a, { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024, ...opts });
  if (r.error) fail(`[error] 无法执行 ${cmd}: ${r.error.message}`);
  return r;
}

const jobdir = args[0] && !args[0].startsWith('--') ? path.resolve(args[0]) : null;
if (!jobdir || !fs.existsSync(jobdir)) fail('用法: node render-video.mjs <JOBDIR> [--aspect horizontal] [--resolution 720p] [--subtitle on] [--pinyin on] [--bgm auto] [--bgm-volume 0.35] [--tail-seconds 1.0] [--scene-seconds 4] [--transition-seconds 0.5] [--out 默认 <主题>.mp4]');
let manifest;
try { manifest = loadManifest(jobdir); } catch (err) { fail('[error] pages.json 校验失败: ' + err.message, 2); }
const aspect = argVal('--aspect', 'horizontal');
const resolution = argVal('--resolution', '720p');
const subtitle = argVal('--subtitle', 'on') !== 'off';
const pinyinArg = argVal('--pinyin', 'on') !== 'off';
const bgmArg = argVal('--bgm', 'auto');
const bgmVolume = Math.min(0.5, Math.max(0, parseFloat(argVal('--bgm-volume', '0.35'))));
const tail = parseFloat(argVal('--tail-seconds', '1.0'));
const sceneSec = parseFloat(argVal('--scene-seconds', '4'));
const transD = parseFloat(argVal('--transition-seconds', '0.5'));
// 默认输出名 = 主题名（pages.json 的 title 优先，退化为 job 目录名去掉时间戳后缀）
function sanitizeName(s) { return String(s).replace(/[\\\/:*?"<>|]/g, '').replace(/\s+/g, '').trim() || '绘本视频'; }
let defaultOut = manifest.conf.title ? sanitizeName(manifest.conf.title) : null;
if (!defaultOut) defaultOut = sanitizeName(path.basename(path.resolve(jobdir)).replace(/-\d{6}-\d{6}$/, ''));
const out = path.resolve(argVal('--out', path.join(jobdir, defaultOut + '.mp4')));

// pinyin-pro 加载（缺失时拼音降级，不阻断渲染）
let pinyinFn = null; let pinyinWhy = '';
if (pinyinArg) {
  try {
    const { createRequire } = await import('module');
    const wsRequire = createRequire(os.homedir() + '/.workbuddy/binaries/node/workspace/node_modules/');
    ({ pinyin: pinyinFn } = wsRequire('pinyin-pro'));
  } catch (e) { pinyinWhy = String(e && e.message || e).slice(0, 120); }
}
const usePinyin = pinyinArg && !!pinyinFn;
if (pinyinArg && !pinyinFn) console.error(`[WARN] 拼音注音已请求但 pinyin-pro 不可用（${pinyinWhy}），字幕降级为无拼音模式。请按 SKILL.md「环境准备」安装 pinyin-pro。`);

const SIZES = { horizontal: [1280, 720], vertical: [720, 1280], square: [720, 720], classic: [960, 720], portrait43: [720, 960] };
if (!SIZES[aspect]) fail(`未知 --aspect: ${aspect}`);
let W, H;
[W, H] = SIZES[aspect];
if (resolution === '1080p') { W = Math.round(W * 1.5); H = Math.round(H * 1.5); }
else if (resolution !== '720p') fail(`未知 --resolution: ${resolution}（仅支持 720p/1080p）`);

// ffmpeg/ffprobe 跨平台自动探测（env → PATH → ffmpeg-static 包内二进制）
const FFMPEG = resolveFfmpeg();
const FFPROBE = resolveFfprobe();
if (!FFMPEG || !FFPROBE) fail(ffmpegHint(), 3);

const pages = manifest.pages.map((page) => {
  const image = resolveAsset(jobdir, page.nn, 'png');
  if (!image) {
    const pngs = listAssets(jobdir, 'png');
    fail('[error] 第 ' + page.nn + ' 页缺少画面文件（需要 ' + page.nn + '.png；也兼容 ' + Number(page.nn) + '.png）' + (pngs.length ? '；目录内实际 PNG：' + pngs.join('、') : '；目录内没有任何 PNG'));
  }
  return { ...page, image };
});

// 中文字体探测
// 中文字体探测：macOS / Windows / Linux 通用，SUBTITLE_FONT 环境变量优先
const fontCandidates = process.env.SUBTITLE_FONT ? [process.env.SUBTITLE_FONT] : [
  '/System/Library/Fonts/PingFang.ttc',
  '/System/Library/Fonts/Hiragino Sans GB.ttc',
  '/System/Library/Fonts/STHeiti Light.ttc',
  '/System/Library/Fonts/Supplemental/Songti.ttc',
  'C:\\Windows\\Fonts\\msyh.ttc',
  'C:\\Windows\\Fonts\\simhei.ttf',
  'C:\\Windows\\Fonts\\simsun.ttc',
  '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
  '/usr/share/fonts/truetype/wqy/wqy-microhei.ttc',
];
const font = fontCandidates.find((p) => fs.existsSync(p));
if (subtitle && !font) fail('[error] 未找到可用中文字体（PingFang/Hiragino/STHeiti/Songti），无法烧录字幕。可用 --subtitle off 关闭。');

function ffprobeDur(f) {
  const r = sh(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', f]);
  const d = parseFloat(r.stdout.trim());
  return Number.isFinite(d) ? d : null;
}
// 按标点贪心断行；超过 3 行或单行超长时按总长均匀重切（最多 3 行）
function splitLines(text, maxChars) {
  const parts = text.split(/(?<=[，。！？…—、：；])/u).filter((s) => s.trim());
  const lines = []; let cur = '';
  for (const p of parts) {
    if ([...(cur + p)].length <= maxChars) cur += p;
    else { if (cur.trim()) lines.push(cur.trim()); cur = p; }
  }
  if (cur.trim()) lines.push(cur.trim());
  const total = [...text].length;
  if (lines.length > 3 || lines.some((l) => [...l].length > maxChars + 2)) {
    const n = Math.min(3, Math.ceil(total / maxChars));
    const per = Math.ceil(total / n);
    const out2 = []; let c = '';
    for (const ch of text) { c += ch; if ([...c].length >= per && out2.length < n - 1) { out2.push(c); c = ''; } }
    if (c.trim()) out2.push(c.trim());
    return out2.slice(0, 3);
  }
  return lines;
}
const escP = (p) => p.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/:/g, '\\:');
// 解析 edge-tts 输出的 SRT（句级时间轴，相对音频起点）
function parseSRT(f) {
  const t = fs.readFileSync(f, 'utf8').replace(/\r/g, '');
  const toSec = (s) => { const p = s.replace(',', '.').split(':').map(Number); return p[0] * 3600 + p[1] * 60 + p[2]; };
  const cues = [];
  for (const b of t.split(/\n\n+/)) {
    const lines = b.split('\n').map((l) => l.trim()).filter(Boolean);
    const mi = lines.findIndex((l) => l.includes('-->'));
    if (mi < 0 || mi + 1 >= lines.length) continue;
    const [a, z] = lines[mi].split('-->').map((s) => s.trim());
    const text = lines.slice(mi + 1).join(' ').trim();
    if (text) { try { cues.push({ start: toSec(a), end: toSec(z), text }); } catch { /* 跳过坏块 */ } }
  }
  return cues;
}

const maxChars = (aspect === 'vertical' || aspect === 'portrait43') ? 12 : 16;
const SPACING = 1.22; // 汉字字距系数：为顶部拼音留出空间（长拼音音节约 5-6 字母宽）
const fsz = Math.round(Math.min(H * 0.053, (W / maxChars / SPACING) * 0.92)); // 字号受高度、宽度与字距三重约束
const lineH = Math.round(fsz * 1.4);
// 竖版字幕底部留白 20%（手机全屏播放器底部 UI 安全区）；横版 12%
const bottomPad = Math.round(H * (aspect === 'vertical' || aspect === 'portrait43' ? 0.20 : 0.12));
const pinFs = Math.round(fsz * 0.40);           // 拼音字号
const pinGap = Math.round(fsz * 0.10);          // 拼音与汉字间距
const lineStep = lineH + (usePinyin && subtitle ? pinFs + pinGap : 0); // 拼音开启时行距加大

const subsDir = path.join(jobdir, '.subs'); fs.mkdirSync(subsDir, { recursive: true });
const segDir = path.join(jobdir, 'scenes'); fs.mkdirSync(segDir, { recursive: true });

const segs = [];
const silentPages = [];
for (const page of pages) {
  const n = page.nn;
  const png = page.image;
  const mp3 = path.join(jobdir, `${n}.mp3`);
  const txt = path.join(jobdir, `${n}.txt`);
  const hasAudio = fs.existsSync(mp3);
  if (!hasAudio) silentPages.push(n);
  const spoken = hasAudio ? (ffprobeDur(mp3) || 0) : 0;
  const T = +(hasAudio ? spoken + tail : sceneSec).toFixed(3);
  if (hasAudio && spoken < 0.3) { // mp3 存在但近乎无声/损坏
    silentPages.push(n);
    console.error(`[WARN] 第 ${n} 页旁白音频异常（时长 ${spoken}s），按静音页渲染——请检查该页 NN.mp3 后重渲`);
  } else if (!hasAudio) {
    console.error(`[WARN] 第 ${n} 页缺少旁白音频（NN.mp3 不存在），将渲染为 ${sceneSec}s 静音页——若为疏漏请补音频后重渲！`);
  }
  const seg = path.join(segDir, `seg_${n}.mp4`);

  const vf = [
    `scale=${W}:${H}:force_original_aspect_ratio=decrease`,
    `pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=white`,
  ];
  // 首帧即第 1 页画面：微信等社交分享取视频首帧作封面，开头黑场会导致黑封面；
  // 仅第 1 页不做起头淡入，页间 dip-to-black 转场与收尾淡出保持不变
  if (segs.length > 0) vf.push(`fade=t=in:st=0:d=${transD}`);
  vf.push(`fade=t=out:st=${Math.max(0, T - transD).toFixed(3)}:d=${transD}`);
  if (subtitle) {
    const srtFile = path.join(jobdir, `${n}.srt`);
    let cues = [];
    if (fs.existsSync(srtFile)) {
      cues = parseSRT(srtFile).filter((c) => c.end > c.start && c.text && c.text.length <= 120);
    } else if (fs.existsSync(txt)) {
      const text = fs.readFileSync(txt, 'utf8').trim();
      if (text) cues = [{ start: 0, end: T, text }];
    }
    // 拼音预计算：整句一次调用（多音字按词组消歧），得到与字符一一对应的拼音数组
    if (usePinyin) {
      for (const c of cues) {
        try {
          c.py = pinyinFn(c.text, { type: 'array', toneType: 'symbol', nonZh: 'consecutive' });
          if (!c.py || c.py.length !== [...c.text].length) c.py = null;
        } catch { c.py = null; }
      }
    }
    // —— 页级宽度防线（修复水平截断）：无标点长句可能形成超长单行（如 16 字 > 竖版 12 字设计宽），
    //    以本页最长行反推字号，保证 最长行×字号 ≤ W-2×边距，绝不左右出界 ——
    const edge = Math.round(W * 0.04);
    let pageMaxLen = 1;
    const linesOf = cues.map((c) => { const ls = splitLines(c.text, maxChars); pageMaxLen = Math.max(pageMaxLen, ...ls.map((l) => [...l].length)); return ls; });
    // 页级字号防线（slot 占位 = 字号 × SPACING，一并计入行宽）
const fFsz = (pageMaxLen * fsz * SPACING > W - 2 * edge) ? Math.max(18, Math.floor((W - 2 * edge) / (pageMaxLen * SPACING))) : fsz;
const slotW = Math.round(fFsz * SPACING); // 每字占位宽（跟随缩放后的字号）
    const fPin = Math.round(fFsz * 0.44);
    const fGap = Math.round(fFsz * 0.10);
    const fStep = Math.round(fFsz * 1.4) + (usePinyin ? fPin + fGap : 0);
    cues.forEach((cue, ci) => {
      const lines = linesOf[ci];
      const L = lines.length;
      // 按行的字符数切分拼音数组（与字符一一对应）
      let chIdx = 0;
      lines.forEach((line, k) => {
        const chars = [...line];
        const nChars = chars.length;
        const lineWidth = nChars * slotW;
        const lineX = Math.max(edge, Math.round((W - lineWidth) / 2));
        const yBase = H - bottomPad - (L - k) * fStep;
        const yHanzi = cue.py ? yBase + fPin + fGap : yBase;
        const hanziStyle = cue.py
          ? 'fontcolor=white:borderw=3:bordercolor=black@0.8'
          : 'fontcolor=white:borderw=3:bordercolor=black@0.85:box=1:boxcolor=black@0.30:boxborderw=12';
        if (!cue.py) { // 无拼音：整行 drawtext 更高效
          const tf = path.join(subsDir, `${n}_C${ci + 1}_L${k + 1}.txt`);
          fs.writeFileSync(tf, line, 'utf8');
          vf.push(`drawtext=fontfile='${escP(font)}':textfile='${escP(tf)}':expansion=none:enable='between(t,${cue.start.toFixed(2)},${cue.end.toFixed(2)})':${hanziStyle}:fontsize=${fFsz}:x=(w-text_w)/2:y=${yHanzi}`);
        }
        // 拼音行：逐字 drawtext，x 依汉字等宽定位并按自身宽度居中（text_w 为该 drawtext 文本宽）
        if (cue.py) {
          chars.forEach((ch, i) => {
            // 汉字逐字：位于本字 slot 中心
            const hTf = path.join(subsDir, `${n}_C${ci + 1}_L${k + 1}_${i}.hz.txt`);
            fs.writeFileSync(hTf, ch, 'utf8');
            vf.push(`drawtext=fontfile='${escP(font)}':textfile='${escP(hTf)}':expansion=none:enable='between(t,${cue.start.toFixed(2)},${cue.end.toFixed(2)})':${hanziStyle}:fontsize=${fFsz}:x=${lineX}+${Math.round(i * slotW)}+((${slotW}-text_w)/2):y=${yHanzi}`);
            const py = cue.py[chIdx + i] || '';
            if (!py || !/[a-züāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/i.test(py)) return; // 标点/非汉字跳过
            const pyTf = path.join(subsDir, `${n}_C${ci + 1}_L${k + 1}_${i}.py.txt`);
            fs.writeFileSync(pyTf, py, 'utf8');
            // 长拼音（≥6 字母，如 zhuàng）在 slot 内缩字号，避免与相邻拼音重叠
            const pinFsEff = [...py].length >= 6 ? Math.round(fPin * 0.82) : fPin;
            vf.push(`drawtext=fontfile='${escP(font)}':textfile='${escP(pyTf)}':expansion=none:enable='between(t,${cue.start.toFixed(2)},${cue.end.toFixed(2)})':fontcolor=0xFFE9A8:borderw=2:bordercolor=black@0.7:fontsize=${pinFsEff}:x=${lineX}+${Math.round(i * slotW)}+((${slotW}-text_w)/2):y=${yBase + 3}`);
          });
        }
        chIdx += nChars;
      });
    });
  }
  const aargs = hasAudio ? ['-i', mp3] : ['-f', 'lavfi', '-t', String(T), '-i', 'anullsrc=r=44100:cl=stereo'];
  const fc = `[0:v]${vf.join(',')}[v];` + (hasAudio ? `[1:a]apad=whole_dur=${T}[a]` : '[1:a]anull[a]');
  const r = sh(FFMPEG, ['-y', '-loop', '1', '-framerate', '30', '-t', String(T), '-i', png,
    ...aargs, '-filter_complex', fc, '-map', '[v]', '-map', '[a]',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', '30',
    '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-ac', '2', '-t', String(T), seg],
    { stdio: ['ignore', 'pipe', 'pipe'] });
  if (r.status !== 0) fail(`[error] 第 ${n} 页分段渲染失败:\n${(r.stderr || '').slice(-1200)}`);
  segs.push(seg);
  process.stdout.write(n + ' ');
}

const listFile = path.join(segDir, 'list.txt');
fs.writeFileSync(listFile, segs.map((s) => `file '${s}'`).join('\n'), 'utf8');

// BGM 解析与意境匹配：显式路径 > <JOBDIR>/bgm.mp3 > 按 pages.json 的 mood 字段或旁白关键词启发式选内置垫乐（gentle/playful/calm/dreamy/lullaby/cheerful）
const MOOD_KEYWORDS = {
  playful: ["笑","跳","追","跑","哈","嘻","热闹","舞","游戏","调皮","淘气","翻","滚","顶","蹦"],
  calm: ["睡","夜","晚","月","静","温柔","轻","晚安","安","歇","躺"],
  dreamy: ["梦","星空","彩虹","魔法","云","飞","幻想","仙","飘","星星"],
  lullaby: ["摇篮","哄","宝贝","亲亲","抱","温暖的家","妈妈的爱","晚安曲"],
  cheerful: ["节日","生日","庆祝","新年","团圆","朋友","成功","欢","灯","烟花"],
};
let bgmFile = null; let bgmHow = 'off'; let mood = null;
{
  const kitAssets = path.join(fileURLToPath(new URL('../assets/bgm/', import.meta.url)));
  // 意境匹配：pages.json 顶层 mood 字段优先（写讲稿时定），否则按全部旁白文本关键词启发式，默认 gentle
  mood = null;
  try { mood = JSON.parse(fs.readFileSync(path.join(jobdir, 'pages.json'), 'utf8')).mood || null; } catch { }
  if (bgmArg === 'auto' && (!mood || ![ 'gentle','playful','calm','dreamy','lullaby','cheerful' ].includes(mood))) {
    const allText = pages.map((page) => { const tf = path.join(jobdir, page.nn + '.txt'); return fs.existsSync(tf) ? fs.readFileSync(tf, 'utf8') : ''; }).join('');
    let best = null; let bestN = 0;
    for (const [m, kws] of Object.entries(MOOD_KEYWORDS)) {
      const n = kws.reduce((acc, kw) => acc + (allText.split(kw).length - 1), 0);
      if (n > bestN) { best = m; bestN = n; }
    }
    mood = bestN > 0 ? best : 'gentle';
  }
  const candidates = bgmArg !== 'auto' ? [bgmArg] : [path.join(jobdir, 'bgm.mp3'), path.join(kitAssets, (bgmArg === 'auto' && mood && bgmArg === 'auto' ? mood : 'gentle') + '.mp3'), path.join(kitAssets, 'gentle.mp3')];
  bgmFile = candidates.find((p) => fs.existsSync(p)) || null;
  bgmHow = bgmFile ? (bgmArg !== 'auto' ? 'custom' : (path.basename(bgmFile) === 'bgm.mp3' ? 'jobdir' : 'builtin')) : 'none';
  if (!bgmFile && bgmArg !== 'auto') console.error(`[WARN] 指定的背景乐文件不存在: ${bgmArg}，本次渲染无背景乐`);
}

const master = bgmFile ? path.join(segDir, 'master.mp4') : out;
const rc = sh(FFMPEG, ['-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', '-movflags', '+faststart', master], { stdio: ['ignore', 'pipe', 'pipe'] });
if (rc.status !== 0 || !fs.existsSync(master)) fail(`[error] concat 失败:\n${(rc.stderr || '').slice(-1200)}`);

// BGM 二次混音：全片连续播放（不在页间重新起头）；视频流直拷不重编码
if (bgmFile) {
  const fcBgm = `[1:a]volume=${bgmVolume}[b];[0:a][b]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[a]`;
  const rb = sh(FFMPEG, ['-y', '-i', master, '-stream_loop', '-1', '-i', bgmFile,
    '-filter_complex', fcBgm, '-map', '0:v', '-map', '[a]',
    '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-shortest', out], { stdio: ['ignore', 'pipe', 'pipe'] });
  if (rb.status !== 0 || !fs.existsSync(out)) fail(`[error] 背景乐混音失败:\n${(rb.stderr || '').slice(-1200)}`);
  fs.rmSync(master);
}

const rp = sh(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration,size', '-of', 'json', out]);
let meta = {};
try { meta = JSON.parse(rp.stdout).format || {}; } catch { /* 解析失败时回退为读取文件大小 */ }
const resultJson = { status: 'done', out, width: W, height: H, durationSec: +( +(meta.duration || 0) ).toFixed(2), bytes: +(meta.size || fs.statSync(out).size), silentPages, narrationPages: pages.length - silentPages.length, pinyin: usePinyin ? 'on' : 'off', bgm: bgmHow };
if (silentPages.length) {
  console.error(`\n[WARN] 成片含 ${silentPages.length} 个静音页: ${silentPages.join(', ')}——交付前必须核对这是有意为之还是漏跑旁白合成！`);
}
resultJson.bgmMood = bgmHow === 'builtin' ? mood : undefined;
console.log(`\n${JSON.stringify(resultJson)}`);
