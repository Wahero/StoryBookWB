#!/usr/bin/env node
/**
 * MiniMax 生图适配器（image_generation）
 *
 * 用法（与其它适配器同一份契约）：
 *   node adapters/minimax-image.mjs --args-file <args.json> --out <目标图路径>
 *
 * 凭据从环境变量读（不落盘、不进对话）：
 *   SB_IMAGE_API_KEY   MiniMax API key（sk-…）
 *   SB_IMAGE_BASE_URL  默认 https://api.minimax.chat
 *   SB_IMAGE_MODEL     默认 image-01
 *
 * args.json 由 sb.mjs prompts --emit-args 生成：
 *   {"requests":[{"prompt":"…","aspect_ratio":"16:9","area":"1K","n":1,"output_format":"png"}]}
 * 本脚本取 requests[0]，把 prompt 与 aspect_ratio 传给 MiniMax，
 * 下载返回的图，必要时用 ffmpeg 转成真 PNG 再落盘（CLI 按 NN.png 找图）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const argv = process.argv.slice(2);
function opt(name, dflt) {
  const i = argv.indexOf('--' + name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt;
}
const argsFile = opt('args-file');
const out = opt('out');
if (!argsFile || !out) {
  console.error('用法: node minimax-image.mjs --args-file <args.json> --out <out.png>');
  process.exit(2);
}
if (!fs.existsSync(argsFile)) {
  console.error('参数文件不存在: ' + argsFile);
  process.exit(2);
}

const key = process.env.SB_IMAGE_API_KEY || '';
const base = (process.env.SB_IMAGE_BASE_URL || 'https://api.minimax.chat').replace(/\/+$/, '');
const model = process.env.SB_IMAGE_MODEL || 'image-01';
if (!key) { console.error('缺少环境变量 SB_IMAGE_API_KEY'); process.exit(2); }

let args;
try { args = JSON.parse(fs.readFileSync(argsFile, 'utf8')); }
catch (e) { console.error('参数文件不是合法 JSON: ' + e.message); process.exit(2); }
const req = (args.requests && args.requests[0]) || args;
const prompt = String(req.prompt || '');
if (!prompt) { console.error('参数文件里没有 prompt'); process.exit(2); }

const body = {
  model: model,
  prompt: prompt,
  aspect_ratio: String(req.aspect_ratio || '16:9'),
  response_format: 'url',
  n: 1,
  // 默认关掉：prompt_optimizer 会让模型自行改写提示词，每页改写结果不同 → 画风逐页漂移
  // 需要时用 SB_IMAGE_PROMPT_OPTIMIZER=1 打开
  prompt_optimizer: process.env.SB_IMAGE_PROMPT_OPTIMIZER === '1'
};

// seed：image-01 支援。同一本书用同一个 seed 可以再压一压画风漂移（跨页仍会因构图不同而变化）
const seedRaw = req.seed != null && req.seed !== '' ? req.seed : process.env.SB_IMAGE_SEED;
const seed = Number(seedRaw);
if (Number.isFinite(seed) && seed > 0) body.seed = Math.floor(seed);

const url = base + '/v1/image_generation';
const t0 = Date.now();
const res = await fetch(url, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
  body: JSON.stringify(body)
});
const text = await res.text();
if (!res.ok) {
  console.error('MiniMax 返回 HTTP ' + res.status + '：' + text.slice(0, 400));
  process.exit(1);
}
let data;
try { data = JSON.parse(text); } catch (e) { console.error('返回不是 JSON：' + text.slice(0, 300)); process.exit(1); }
const imgUrl = data && data.data && data.data.image_urls && data.data.image_urls[0];
if (!imgUrl) {
  console.error('MiniMax 没有返回图片：' + JSON.stringify(data).slice(0, 400));
  process.exit(1);
}

const bin = Buffer.from(await (await fetch(imgUrl)).arrayBuffer());
const dest = path.resolve(out);
fs.mkdirSync(path.dirname(dest), { recursive: true });
fs.writeFileSync(dest, bin);

// MiniMax 返回 JPEG；目标名是 .png，用 ffmpeg 转一次，避免「扩展名与内容不符」
let finalBytes = bin.length;
let converted = false;
if (/\.png$/i.test(dest) && !(bin[0] === 0x89 && bin[1] === 0x50)) {
  const ff = spawnSync('ffmpeg', ['-y', '-i', dest, dest + '.tmp.png'], { encoding: 'utf8' });
  if (ff.status === 0 && fs.existsSync(dest + '.tmp.png')) {
    fs.renameSync(dest + '.tmp.png', dest);
    converted = true;
    finalBytes = fs.statSync(dest).size;
  }
}

console.log(JSON.stringify({
  ok: true, out: dest, bytes: finalBytes, converted: converted,
  model: model, aspect_ratio: body.aspect_ratio, ms: Date.now() - t0
}));
