#!/usr/bin/env node
/**
 * 项目级粤语配音（MiniMax T2A 后端）—— Windows 没 Python 时的替代路径
 *
 *   node tools/tts-minimax.mjs --dir <JOBDIR> [--speed 0.95]
 *
 * 做什么：
 *   1. 读 pages.json，按【角色】把每页旁白切段（规则与 sb.mjs splitRoles 一致）
 *   2. 每段调 adapters/minimax-tts.mjs 出 mp3，再按页用 ffmpeg 合并成 NN.mp3
 *   3. 跑 sb.mjs sync 生成同源 NN.srt / NN.txt 并做时长自检
 *
 * 注意：只实现粤语声线（lang=yue）；国语稿请用 edge-tts 或其他后端。
 */
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import { spawnSync } from 'node:child_process';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const argv = process.argv.slice(2);
function opt(name, dflt) {
  const i = argv.indexOf('--' + name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt;
}
const dir = path.resolve(opt('dir', ''));
const speed = Number(opt('speed', '0.95'));
if (!dir || !fs.existsSync(path.join(dir, 'pages.json'))) {
  console.error('用法: node tools/tts-minimax.mjs --dir <JOBDIR>');
  process.exit(2);
}
const cfg = JSON.parse(fs.readFileSync(path.join(dir, 'pages.json'), 'utf8'));
if (cfg.lang !== 'yue') {
  console.error('呢个后端只实现粤语声线（pages.json 的 lang 要系 yue），国语稿请用 edge-tts。');
  process.exit(2);
}

// 角色 → 粤语声线（旁白默认温柔女声，其余按出现顺序轮换）
const VOICES = ['Cantonese_GentleLady', 'Cantonese_KindWoman', 'Cantonese_PlayfulMan', 'Cantonese_CuteGirl'];
const voicesCfg = cfg.voices || {};
const roleVoice = {};
let vi = 0;
for (const role of Object.keys(voicesCfg)) {
  roleVoice[role] = role === '旁白' ? VOICES[0] : VOICES[1 + (vi % (VOICES.length - 1))];
  vi++;
}
if (!roleVoice['旁白']) roleVoice['旁白'] = VOICES[0];

// 按【角色】切段（与 sb.mjs splitRoles 同规则）
function splitRoles(narration) {
  const text = String(narration || '');
  const segs = [];
  const re = /【([^】]*)】/g;
  let last = 0;
  let m;
  let cur = '旁白';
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

const adapter = path.join(ROOT, 'adapters', 'minimax-tts.mjs');
let ok = 0;
let bad = 0;

for (const p of cfg.pages || []) {
  const n = String(p.n).padStart(2, '0');
  const segs = splitRoles(p.narration || '');
  const parts = [];
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    const part = path.join(dir, '.tts-parts', n + '-' + i + '.mp3');
    const r = spawnSync(process.execPath, [
      adapter, '--text', s.text, '--out', part,
      '--voice', roleVoice[s.role] || VOICES[0], '--speed', String(speed)
    ], { encoding: 'utf8' });
    if (r.status !== 0) {
      console.error('  ✗ 第 ' + n + ' 页段落 ' + (i + 1) + ' 失败：' + String(r.stderr || r.stdout || '').slice(0, 200));
      bad++;
      break;
    }
    parts.push(part);
  }
  if (parts.length !== segs.length) continue;

  const dest = path.join(dir, n + '.mp3');
  if (parts.length === 1) {
    fs.copyFileSync(parts[0], dest);
  } else {
    const list = path.join(dir, '.tts-parts', n + '.txt');
    fs.writeFileSync(list, parts.map(function (f) { return "file '" + f.replace(/'/g, "'\''") + "'"; }).join('\n') + '\n', 'utf8');
    const ff = spawnSync('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', dest], { encoding: 'utf8' });
    if (ff.status !== 0) {
      console.error('  ✗ 第 ' + n + ' 页合并失败：' + String(ff.stderr || '').slice(0, 200));
      bad++;
      continue;
    }
  }
  const dur = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', dest], { encoding: 'utf8' });
  console.log('  ✓ ' + n + '  ' + String(dur.stdout || '').trim() + 's  ' + segs.length + ' 段');
  ok++;
}

// 清理临时分片
try { fs.rmSync(path.join(dir, '.tts-parts'), { recursive: true, force: true }); } catch { /* ignore */ }

console.log('配音完成：' + ok + ' 页' + (bad ? '，失败 ' + bad + ' 页' : ''));
if (!ok) process.exit(1);
console.log('下一步：跑 sb.mjs sync --dir "' + dir + '" 生成同源字幕并做时长自检。');
