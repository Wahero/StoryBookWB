#!/usr/bin/env node
// pages.json 与绘本资源一致性门禁。
// 用法: node validate-manifest.mjs <JOBDIR> [--require-audio]
import fs from 'fs';
import path from 'path';
import { listAssets, loadManifest, MOODS, resolveAsset } from './page-manifest.mjs';

const jobdir = process.argv[2] && !process.argv[2].startsWith('--') ? path.resolve(process.argv[2]) : null;
const requireAudio = process.argv.includes('--require-audio');
if (!jobdir) { console.error('用法: node validate-manifest.mjs <JOBDIR> [--require-audio]'); process.exit(2); }

const issues = [];
let manifest;
try { manifest = loadManifest(jobdir); }
catch (err) { console.log(JSON.stringify({ ok: false, issues: [err.message] }, null, 2)); process.exit(4); }

if (manifest.conf.mood != null && !MOODS.has(manifest.conf.mood)) {
  issues.push(`mood 无效: ${manifest.conf.mood}（允许 ${[...MOODS].join('/') }）`);
}
const used = { png: new Set(), jpg: new Set(), mp3: new Set(), txt: new Set(), srt: new Set() };
for (const page of manifest.pages) {
  const jpg = resolveAsset(jobdir, page.nn, 'jpg');
  const png = resolveAsset(jobdir, page.nn, 'png');
  if (!jpg && !png) issues.push(`第 ${page.nn} 页缺少画面文件（需要 ${page.nn}.jpg 或 ${page.nn}.png）`);
  if (jpg) used.jpg.add(path.basename(jpg));
  if (png) used.png.add(path.basename(png));
  const audio = resolveAsset(jobdir, page.nn, 'mp3');
  if (!audio && requireAudio) issues.push(`第 ${page.nn} 页缺少旁白音频 ${page.nn}.mp3`);
  if (audio) used.mp3.add(path.basename(audio));
  const txt = resolveAsset(jobdir, page.nn, 'txt');
  if (txt) used.txt.add(path.basename(txt));
  const srt = resolveAsset(jobdir, page.nn, 'srt');
  if (srt) used.srt.add(path.basename(srt));
  if (typeof page.narration !== 'string' || !page.narration.trim()) issues.push(`第 ${page.nn} 页 narration 为空`);
  if (typeof page.visual !== 'string' || !page.visual.trim()) issues.push(`第 ${page.nn} 页 visual 为空`);
}

for (const ext of ['png', 'jpg', 'mp3', 'txt', 'srt']) {
  const actual = listAssets(jobdir, ext).filter((name) => !used[ext].has(name));
  if (actual.length) issues.push(`存在未在 pages.json 声明的 ${ext.toUpperCase()}：${actual.join('、')}`);
}

if (issues.length) {
  console.log(JSON.stringify({ ok: false, pages: manifest.pages.length, issues }, null, 2));
  process.exit(4);
}
console.log(JSON.stringify({ ok: true, pages: manifest.pages.length, requireAudio }));
