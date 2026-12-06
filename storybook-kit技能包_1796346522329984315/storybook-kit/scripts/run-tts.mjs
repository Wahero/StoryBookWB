#!/usr/bin/env node
// 旁白合成：edge-tts（微软免费引擎，不扣积分、免登录）。支持单音色（旧用法）与多角色配音（新用法）。
// 单音色用法: node run-tts.mjs "<旁白文本>" --out <JOBDIR>/NN.mp3 [--voice zh-CN-XiaoxiaoNeural] [--rate -10%] [--pitch +0Hz]
// 多角色用法: node run-tts.mjs --jobdir <JOBDIR> --page NN
//   · 读 pages.json 该页 narration：用【角色】标记分段（如「【旁白】…【小蝌蚪】…【乌龟】…」）
//   · 顶层 "voices" 映射角色→{voice,rate,pitch}；未声明角色回退默认音色并提示
//   · 逐段合成 → 段间 0.3s 停顿拼接 → NN.mp3；段内句级时间轴全局累加 → NN.srt；清洗标记写 NN.txt
// 自检：合成后校验总时长 ≥ 全文字数×0.18s（正常约 0.25s+/字），不合格清坏文件自动重试一次，仍不合格退出非 0。
import { spawnSync } from 'child_process';
import fs from 'fs';
import os from 'node:os';
import path from 'path';
import { resolveFfprobe, resolveFfmpeg, ffmpegHint } from './media-tools.mjs';

const args = process.argv.slice(2);
function argVal(name, def) { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : def; }
const pyFallback = process.platform === 'win32' ? 'python' : 'python3';
const candidates = [
  os.homedir() + '/.workbuddy/binaries/python/envs/default/bin/' + (process.platform === 'win32' ? 'python.exe' : 'python3'),
  pyFallback,
];
const SEG_GAP = 0.3; // 段间停顿（秒），让对话有呼吸感

function probeDur(f) {
  const bin = resolveFfprobe() || 'ffprobe';
  const r = spawnSync(bin, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', f], { encoding: 'utf8' });
  if (r.status === 0) { const d = parseFloat(r.stdout.trim()); if (Number.isFinite(d)) return d; }
  return null;
}
function ok(f) { return fs.existsSync(f) && fs.statSync(f).size > 0; }
function fmtSrtTime(t) {
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = Math.floor(t % 60), ms = Math.round((t - Math.floor(t)) * 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}
function parseSrt(text) {
  const cues = [];
  const blocks = text.replace(/\r/g, '').split(/\n\n+/);
  for (const b of blocks) {
    const lines = b.split('\n').filter((l) => l.trim());
    if (lines.length < 2) continue;
    const tm = lines.find((l) => l.includes('-->'));
    if (!tm) continue;
    const [a, bb] = tm.split('-->').map((s) => s.trim());
    const toSec = (s) => { const [hh, mm, rest] = s.split(':'); const [ss, mmm] = rest.split(/[,.]/); return (+hh) * 3600 + (+mm) * 60 + (+ss) + (+(mmm || 0)) / 1000; };
    const idx = lines.indexOf(tm);
    const t = lines.slice(idx + 1).join(' ').trim();
    if (t) cues.push({ start: toSec(a), end: toSec(bb), text: t });
  }
  return cues;
}
function synthSeg(py, seg, outF, srtF) {
  const base = ['-m', 'edge_tts', '--voice', seg.voice, `--rate=${seg.rate}`, `--pitch=${seg.pitch}`, '--text', seg.text];
  let r = spawnSync(py, [...base, '--write-media', outF, '--write-subtitles', srtF], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 10 * 1024 * 1024 });
  if (!ok(outF)) {
    if (r.error && r.error.code === 'ENOENT') return r;
    r = spawnSync(py, [...base, '--write-media', outF], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 10 * 1024 * 1024 });
  }
  return r;
}
function ffmpegBin() {
  // 统一走 media-tools 的探测链（FFMPEG_PATH → PATH → 工作区 ffmpeg-static 包内二进制）
  const bin = resolveFfmpeg();
  if (!bin) { console.error(ffmpegHint()); process.exit(4); }
  return bin;
}

// ---------- 多角色模式 ----------
function parseSegments(narration) {
  const re = /【([^】]+)】/g;
  const segs = [];
  let last = 0, m, role = null;
  while ((m = re.exec(narration))) {
    const before = narration.slice(last, m.index).trim();
    if (before) segs.push({ role, text: before });
    role = m[1]; last = m.index + m[0].length;
  }
  const rest = narration.slice(last).trim();
  if (rest) segs.push({ role, text: rest });
  if (!segs.length) segs.push({ role: null, text: String(narration).trim() });
  return segs;
}

function multRoleRun() {
  const jobdir = path.resolve(argVal('--jobdir', ''));
  const page = String(argVal('--page', '')).padStart(2, '0');
  if (!jobdir || !page || !fs.existsSync(jobdir)) { console.error('用法: node run-tts.mjs --jobdir <JOBDIR> --page NN'); process.exit(2); }
  let conf = null;
  try { conf = JSON.parse(fs.readFileSync(path.join(jobdir, 'pages.json'), 'utf8')); } catch { }
  if (!conf) { console.error('[error] 读不到 pages.json —— 多角色模式需要 job 目录'); process.exit(2); }
  const pg = (conf.pages || []).find((p) => String(p.n).padStart(2, '0') === page);
  if (!pg) { console.error(`[error] pages.json 中找不到第 ${page} 页`); process.exit(2); }
  const narration = String(pg.narration || '').trim();
  if (!narration) { console.error(`[error] 第 ${page} 页 narration 为空`); process.exit(2); }

  const voices = conf.voices || {};
  const defVoice = { voice: argVal('--voice', 'zh-CN-XiaoxiaoNeural'), rate: argVal('--rate', '-10%'), pitch: argVal('--pitch', '+0Hz') };
  const segs = parseSegments(narration).map((s) => {
    if (s.role && !voices[s.role]) console.error(`[WARN] 角色「${s.role}」未在 voices 中定义，使用默认音色`);
    const v = (s.role && voices[s.role]) || (!s.role && voices['旁白']) || defVoice;
    return { ...s, voice: v.voice || defVoice.voice, rate: v.rate || defVoice.rate, pitch: v.pitch || defVoice.pitch };
  });
  const plainText = segs.map((s) => s.text).join('');
  const chars = [...plainText.replace(/[，。！？…—、：；\s]/g, '')].length;
  const minDur = chars * 0.18;
  const out = path.join(jobdir, `${page}.mp3`);
  const srtOut = path.join(jobdir, `${page}.srt`);
  const txtOut = path.join(jobdir, `${page}.txt`);

  for (let attempt = 1; attempt <= 2; attempt++) {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tts-seg-'));
    let lastErr = '';
    let pyUsed = null;
    const segFiles = [];
    const timeline = [];
    let cursor = 0;
    let fail = false;
    try {
      for (let i = 0; i < segs.length; i++) {
        const seg = segs[i];
        const segMp3 = path.join(tmpDir, `seg-${i}.mp3`);
        const segSrt = path.join(tmpDir, `seg-${i}.srt`);
        let done = false;
        for (const py of (pyUsed ? [pyUsed] : candidates)) {
          const r = synthSeg(py, seg, segMp3, segSrt);
          if (r.error && r.error.code === 'ENOENT') continue;
          pyUsed = py;
          const dur = ok(segMp3) ? probeDur(segMp3) : null;
          const segChars = [...seg.text.replace(/[，。！？…—、：；\s]/g, '')].length;
          if (dur !== null && dur >= segChars * 0.15) { done = true; break; }
          lastErr = `段${i}(${seg.role || '旁白'}) status=${r.status} dur=${dur} ${((r.stderr || '').trim().slice(-160))}`;
        }
        if (!done) { fail = true; break; }
        segFiles.push(segMp3);
        const dur = probeDur(segMp3);
        // 段内句级 cue 映射到全局时间
        let cues = [];
        if (ok(segSrt)) {
          try { cues = parseSrt(fs.readFileSync(segSrt, 'utf8')); } catch { }
        }
        if (!cues.length) cues = [{ start: 0, end: dur, text: seg.text }];
        for (const c of cues) timeline.push({ start: c.start + cursor, end: c.end + cursor, text: c.text, role: seg.role || '旁白' });
        cursor += dur;
        if (i < segs.length - 1) cursor += SEG_GAP;
      }
      if (!fail) {
        // 拼接（段间静音）
        const listFile = path.join(tmpDir, 'list.txt');
        const parts = [];
        for (let i = 0; i < segFiles.length; i++) {
          parts.push(segFiles[i]);
          if (i < segFiles.length - 1) {
            const sil = path.join(tmpDir, `sil-${i}.mp3`);
            spawnSync(ffmpegBin(), ['-y', '-f', 'lavfi', '-i', 'anullsrc=r=24000:cl=mono', '-t', String(SEG_GAP), '-c:a', 'libmp3lame', '-b:a', '48k', sil], { stdio: 'ignore' });
            if (ok(sil)) parts.push(sil);
          }
        }
        fs.writeFileSync(listFile, parts.map((f) => `file '${f}'`).join('\n'), 'utf8');
        for (const f of [out, srtOut]) if (fs.existsSync(f)) fs.rmSync(f);
        const rc = spawnSync(ffmpegBin(), ['-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', out], { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 });
        const totalDur = ok(out) ? probeDur(out) : null;
        if ((rc.status === 0 || (rc.status === 1 && ok(out))) && totalDur !== null && totalDur >= minDur) {
          // 写全局 SRT
          const srtBody = timeline.map((c, i) => `${i + 1}\n${fmtSrtTime(Math.max(0, c.start))} --> ${fmtSrtTime(Math.min(c.end, totalDur))}\n${c.text}\n`).join('\n');
          fs.writeFileSync(srtOut, srtBody, 'utf8');
          fs.writeFileSync(txtOut, plainText, 'utf8');
          console.log(JSON.stringify({
            ok: true, out: path.resolve(out), srt: path.resolve(srtOut), txt: path.resolve(txtOut),
            mode: segs.length > 1 ? 'multi-role' : 'single', segments: segs.map((s, i) => ({ role: s.role || '旁白', voice: s.voice, rate: s.rate, pitch: s.pitch, text: s.text.slice(0, 24) + (s.text.length > 24 ? '…' : '') })),
            cues: timeline.length, durationSec: +totalDur.toFixed(2), chars, engine: 'edge-tts(microsoft, free)',
          }));
          fs.rmSync(tmpDir, { recursive: true, force: true });
          process.exit(0);
        }
        lastErr = `拼接失败 status=${rc.status} totalDur=${totalDur} minDur=${minDur.toFixed(2)} ${((rc.stderr || '').slice(-200))}`;
      }
    } finally {
      if (fs.existsSync(tmpDir)) fs.rmSync(tmpDir, { recursive: true, force: true });
    }
    for (const f of [out, srtOut]) if (fs.existsSync(f)) fs.rmSync(f);
    console.error(`[retry] 第 ${attempt} 次合成不达标: ${lastErr}`);
  }
  console.error(`[error] 多角色合成失败（已重试）。音色映射=${JSON.stringify(voices)}\n  角色数=${segs.length} 字数=${chars} 期望时长≥${minDur.toFixed(2)}s`);
  process.exit(3);
}

// ---------- 入口 ----------
const jobdirArg = argVal('--jobdir');
if (jobdirArg !== undefined || args.includes('--page')) {
  multRoleRun();
} else {
  // 旧用法：单音色
  const text = args[0] && !args[0].startsWith('--') ? args[0] : null;
  const out = argVal('--out');
  if (!text || !out) { console.error('用法: node run-tts.mjs "<旁白文本>" --out <JOBDIR>/NN.mp3 [--voice ...] [--rate ...] [--pitch ...]\n      node run-tts.mjs --jobdir <JOBDIR> --page NN   # 多角色（读 pages.json）'); process.exit(2); }
  const voice = argVal('--voice', 'zh-CN-XiaoxiaoNeural');
  const rate = argVal('--rate', '-10%');
  const pitch = argVal('--pitch', '+0Hz');
  const srt = out.replace(/\.mp3$/, '.srt');
  const chars = [...text.replace(/[，。！？…—、：；\s]/g, '')].length;
  const minDur = chars * 0.18;

  function synth(py) {
    return spawnSync(py, ['-m', 'edge_tts', '--voice', voice, `--rate=${rate}`, `--pitch=${pitch}`, '--text', text, '--write-media', out, '--write-subtitles', srt], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 10 * 1024 * 1024 });
  }
  let lastErr = '';
  outer:
  for (const py of candidates) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      const r = synth(py);
      if (r.error && r.error.code === 'ENOENT') { lastErr = `${py}: 找不到解释器`; break; }
      const fileOk = ok(out);
      const dur = fileOk ? probeDur(out) : null;
      const durOk = dur !== null && dur >= minDur;
      if (r.status === 0 && fileOk && durOk) {
        const hasSrt = ok(srt);
        console.log(JSON.stringify({ ok: true, out: path.resolve(out), srt: hasSrt ? path.resolve(srt) : null, voice, rate, pitch, durationSec: +dur.toFixed(2), chars, engine: 'edge-tts(microsoft, free)' }));
        process.exit(0);
      }
      lastErr = `attempt${attempt}: status=${r.status} fileOk=${fileOk} dur=${dur} minDur=${minDur.toFixed(2)} ${((r.stderr || r.stdout || '').trim().slice(-200))}`;
      for (const f of [out, srt]) if (fs.existsSync(f)) fs.rmSync(f);
      if (/No module named/.test(lastErr)) break;
    }
  }
  console.error('[error] edge-tts 不可用或音频损坏（已自动重试仍失败）。请按 SKILL.md「环境准备」检查 venv/网络后重试。\n'
    + `  音色=${voice} 语速=${rate} 字数=${chars} 期望时长≥${minDur.toFixed(2)}s\n`
    + `原始错误: ${lastErr}`);
  process.exit(3);
}
