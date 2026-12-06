#!/usr/bin/env node
// 内置背景乐合成器 v2：绵长轻音乐（ambient lullaby）风格。
// 设计原则（替换等间隔琶音——机械重复感根因）：
//   1. 和弦垫层（pad）：持续 6-8 秒的和弦铺底，失谐双振荡器 + 慢起音/慢释放（去电子味、出"绵长"感）
//   2. 旋律点缀层：五声音阶随机游走 + 随机时值（0.5~2.2s）+ 休止概率（打破等间隔节拍）
//   3. 和弦进行 C-Am-F-G 循环（每和弦 4-6.5s），全片和声变化低频，无打击乐
// 产物: gentle / playful / calm / dreamy / lullaby / cheerful 共 6 种情绪垫乐（约 60s，循环友好）
// 用法: node make-bgm.mjs <输出目录>
import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const outDir = process.argv[2] ? path.resolve(process.argv[2]) : process.cwd();
fs.mkdirSync(outDir, { recursive: true });
const SR = 44100;

function mulberry32(seed) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// 半音 → 频率（以 C4=261.63 为基准；0=C4，负数为低八度）
const C4 = 261.63;
const freq = (semi) => C4 * Math.pow(2, semi / 12);
// C 大调常用和弦（半音相对 C4）：C、Am、F、G
const CHORDS = {
  C: [0, 4, 7], Am: [-3, 0, 4], F: [-7, -3, 0], G: [-5, -1, 2],
};
// C 宫五声音阶（旋律用，跨两个八度）
const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];

function synthesize({ seed, padProg, padDur, padOct, padVol, melOct, melDensity, melVol, melStep, bright }) {
  const rnd = mulberry32(seed);
  const totalSec = padProg.length * padDur;
  const total = Math.round(totalSec * SR);
  const L = new Float64Array(total); const R = new Float64Array(total);

  // —— 和弦垫层：每和弦所有音持续整个和弦时值，相邻和弦交叉淡化 ——
  const xfade = Math.min(1.5, padDur * 0.25); // 交叉淡化时长
  padProg.forEach((chName, ci) => {
    const notes = CHORDS[chName].map((s) => freq(s + padOct * 12));
    const start = Math.round(ci * padDur * SR);
    const len = Math.round(padDur * SR);
    for (const nf of notes) {
      for (const det of [1, 1.0028]) { // 失谐双振荡器 → 柔和"合唱"质感
        for (let i = 0; i < len; i++) {
          const gi = start + i;
          if (gi >= total) break;
          const t = i / SR;
          // 交叉淡化窗：与前/后和弦重叠区线性过渡
          let w = 1;
          if (ci > 0 && i < xfade * SR) w = Math.min(w, i / (xfade * SR));
          if (ci < padProg.length - 1 && i > len - xfade * SR) w = Math.min(w, (len - i) / (xfade * SR));
          const slow = 0.85 + 0.15 * Math.sin(2 * Math.PI * 0.13 * t + ci); // 慢呼吸调制
          const s = padVol * w * slow * (
            Math.sin(2 * Math.PI * nf * det * t) * 0.6
            + Math.sin(2 * Math.PI * nf * det * 2 * t) * (bright ? 0.10 : 0.05)
            + Math.sin(2 * Math.PI * nf * det * 0.5 * t) * 0.18 // 低八度加厚
          );
          L[gi] += s; R[gi] += s * 0.96;
        }
      }
    }
  });

  // —— 旋律点缀层：五声随机游走，随机时值 + 休止，音量远低于 pad ——
  let tCur = 1.2; // 起始留白
  let idx = 5; // 从高音区起
  const melEnd = totalSec - 2.0;
  while (tCur < melEnd) {
    const dur = [0.5, 0.8, 1.2, 1.6, 2.2][Math.floor(rnd() * 5)];
    const rest = rnd() < (1 - melDensity);
    idx = Math.max(0, Math.min(PENTA.length - 1, idx + Math.round((rnd() * 2 - 1) * melStep)));
    if (!rest) {
      const nf = freq(PENTA[idx] + melOct * 12);
      const start = Math.round(tCur * SR);
      const len = Math.round(Math.min(dur, melEnd - tCur) * SR);
      for (let i = 0; i < len; i++) {
        const gi = start + i;
        if (gi >= total) break;
        const t = i / SR;
        const env = Math.min(1, t / 0.04) * Math.exp(-1.6 * t) * Math.min(1, (len - i) / (0.25 * SR));
        const s = melVol * env * (
          Math.sin(2 * Math.PI * nf * t) * 0.62
          + Math.sin(2 * Math.PI * nf * 2 * t) * (bright ? 0.14 : 0.07)
        );
        L[gi] += s * 0.85; R[gi] += s;
      }
    }
    tCur += dur * (rest ? 1.15 : 1);
    if (rnd() < 0.18) tCur += 0.4 * rnd(); // 偶尔长呼吸
  }

  // 全局淡入淡出（循环友好）
  const fade = Math.round(1.5 * SR);
  for (let i = 0; i < fade; i++) {
    const g = i / fade;
    L[i] *= g; R[i] *= g;
    L[total - 1 - i] *= g; R[total - 1 - i] *= g;
  }
  let peak = 0;
  for (let i = 0; i < total; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
  const g = peak > 0 ? 0.86 / peak : 1;
  return { L: L.map((x) => x * g), R: R.map((x) => x * g), total };
}

function toWav({ L, R, total }) {
  const dataLen = total * 4;
  const buf = Buffer.alloc(44 + dataLen);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + dataLen, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(dataLen, 40);
  for (let i = 0; i < total; i++) {
    buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(L[i] * 32767))), 44 + i * 4);
    buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(R[i] * 32767))), 46 + i * 4);
  }
  return buf;
}

// 六种情绪配方：pad 和弦进行 × 旋律密度/音区/亮度（pad 为主、旋律点缀，绵长轻音乐）
const RECIPES = [
  { name: 'gentle',   seed: 20260914, padProg: ['C','Am','F','G','C','Am','F','G','C','F'], padDur: 6,   padOct: -1, padVol: 0.30, melOct: 1, melDensity: 0.42, melVol: 0.16, melStep: 2, bright: false },
  { name: 'playful',  seed: 20260915, padProg: ['C','G','Am','F','C','G','F','C','Am','G'], padDur: 4.5, padOct: -1, padVol: 0.26, melOct: 1, melDensity: 0.62, melVol: 0.17, melStep: 3, bright: true },
  { name: 'calm',     seed: 20260916, padProg: ['C','Am','F','C','Am','F','C','Am','F','C'], padDur: 6.5, padOct: -1, padVol: 0.32, melOct: 0, melDensity: 0.22, melVol: 0.12, melStep: 1, bright: false },
  { name: 'dreamy',   seed: 20260917, padProg: ['C','F','Am','G','C','F','Am','G','C','F'], padDur: 6.5, padOct: 0,  padVol: 0.24, melOct: 1, melDensity: 0.30, melVol: 0.13, melStep: 2, bright: true },
  { name: 'lullaby',  seed: 20260918, padProg: ['C','Am','F','G','C','Am','F','G','C','F'], padDur: 6.2, padOct: -1, padVol: 0.30, melOct: 1, melDensity: 0.36, melVol: 0.14, melStep: 1, bright: false },
  { name: 'cheerful', seed: 20260919, padProg: ['C','G','F','C','G','Am','F','C','G','F'], padDur: 4.2, padOct: -1, padVol: 0.28, melOct: 1, melDensity: 0.66, melVol: 0.18, melStep: 4, bright: true },
];

for (const r of RECIPES) {
  const wav = path.join(outDir, `${r.name}.wav`);
  fs.writeFileSync(wav, toWav(synthesize(r)));
  const mp3 = path.join(outDir, `${r.name}.mp3`);
  const ff = process.env.FFMPEG || 'ffmpeg';
  const res = spawnSync(ff, ['-y', '-i', wav, '-codec:a', 'libmp3lame', '-b:a', '160k', mp3], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  fs.rmSync(wav);
  if (res.status !== 0) { console.error(`[error] ${r.name}: ffmpeg 转 mp3 失败\n${(res.stderr || '').slice(-300)}`); process.exit(1); }
  console.log(`${r.name}.mp3 ✓`);
}
console.log('背景乐合成完成（绵长轻音乐风格）');
