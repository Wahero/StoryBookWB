#!/usr/bin/env node
// 出图尺寸预检（纯本地读 PNG 头，零依赖、不花积分）。
// 页序以 pages.json 为唯一事实源；兼容 1.png 与 01.png 输入，但输出诊断统一使用 NN。
// 校验：比例(容差2%) / 短边不低于成片档位 / 长边≤1920 / 全片尺寸一致 / 页图一一对应。
// 合格 exit 0；不合格 exit 4，problems 列出每页问题。
import fs from 'fs';
import path from 'path';
import { listAssets, loadManifest, resolveAsset } from './page-manifest.mjs';

const args = process.argv.slice(2);
function argVal(name, def) { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : def; }
const jobdir = args[0] && !args[0].startsWith('--') ? path.resolve(args[0]) : null;
if (!jobdir) { console.error('用法: node check-images.mjs <JOBDIR> --aspect horizontal --resolution 720p'); process.exit(2); }

const aspect = argVal('--aspect', 'horizontal');
const resolution = argVal('--resolution', '720p');
const SIZES = { horizontal: [1280, 720], vertical: [720, 1280], square: [720, 720], classic: [960, 720], portrait43: [720, 960] };
if (!SIZES[aspect]) { console.error(`未知 --aspect: ${aspect}`); process.exit(2); }
let [W, H] = SIZES[aspect];
if (resolution === '1080p') { W = Math.round(W * 1.5); H = Math.round(H * 1.5); }
else if (resolution !== '720p') { console.error(`未知 --resolution: ${resolution}（仅支持 720p/1080p）`); process.exit(2); }

let manifest;
try { manifest = loadManifest(jobdir); }
catch (err) { console.log(JSON.stringify({ ok: false, problems: [err.message] }, null, 2)); process.exit(4); }

const problems = [];
const sizesSeen = new Map();
const used = new Set();
for (const page of manifest.pages) {
  const file = resolveAsset(jobdir, page.nn, 'png');
  if (!file) {
    problems.push({ page: page.nn, issues: [`缺少画面文件 ${page.nn}.png（也未找到 ${Number(page.nn)}.png）`] });
    continue;
  }
  used.add(path.basename(file));
  const f = path.basename(file);
  const buf = fs.readFileSync(file);
  const issues = [];
  if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47) { problems.push({ page: page.nn, file: f, issues: ['不是合法 PNG 文件'] }); continue; }
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
  sizesSeen.set(page.nn, { w, h });
  const ratio = w / h, target = W / H;
  if (Math.abs(ratio - target) / target > 0.02) issues.push(`比例 ${ratio.toFixed(4)} 偏离目标 ${target.toFixed(4)} 超过 2%`);
  if (Math.min(w, h) < Math.min(W, H)) issues.push(`短边 ${Math.min(w, h)} 小于成片短边 ${Math.min(W, H)}`);
  if (Math.max(w, h) > 1920) issues.push(`长边 ${Math.max(w, h)} 超过 1920 上限`);
  if (issues.length) problems.push({ page: page.nn, file: f, size: `${w}x${h}`, issues });
}

const orphanPngs = listAssets(jobdir, 'png').filter((f) => !used.has(f));
if (orphanPngs.length) problems.push({ page: 'ALL', issues: [`存在未在 pages.json 声明的 PNG：${orphanPngs.join('、')}`] });

if (sizesSeen.size > 1) {
  const dims = new Set([...sizesSeen.values()].map((s) => `${s.w}x${s.h}`));
  if (dims.size > 1) problems.push({ page: 'ALL', issues: [`各页尺寸不一致: ${[...dims].join(' / ')}`] });
}
if (problems.length) {
  console.log(JSON.stringify({ ok: false, expected: { width: W, height: H }, aspect, resolution, pages: manifest.pages.length, problems }, null, 2));
  process.exit(4);
}
console.log(JSON.stringify({ ok: true, expected: { width: W, height: H }, aspect, resolution, pages: manifest.pages.length }));
