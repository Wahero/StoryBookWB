#!/usr/bin/env node
/**
 * 通用生图适配器（OpenAI 兼容 /v1/images/generations）
 *
 * 用法（与平台适配器同一份契约）：
 *   node adapters/openai-image.mjs --args-file <args.json> --out <目标图路径>
 *
 * 凭据从环境变量读（不写进命令行、不进对话、不落盘）：
 *   SB_IMAGE_BASE_URL   例 https://api.openai.com/v1  或  https://ark.cn-beijing.volces.com/api/v3
 *   SB_IMAGE_API_KEY    例 sk-xxxx
 *   SB_IMAGE_MODEL      例 gpt-image-1 / doubao-seedream-3-0-t2i / cogview-3
 *   SB_IMAGE_EXTRA      可选 JSON，例 {"size":"1024x1024"} 或 {"response_format":"b64_json"}
 *
 * args.json 由 sb.mjs prompts --emit-args 生成，形状：
 *   {"requests":[{"prompt":"...","aspect_ratio":"16:9","area":"1K","n":1,"output_format":"png"}]}
 * 本脚本会把 aspect_ratio/area 映射成 size（比例优先），并把 output_format 交给后端。
 *
 * 平台额度不够时，这是最短的替代路线：填 3 个环境变量就能出图。
 */
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
function opt(name, dflt) {
  const i = argv.indexOf('--' + name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt;
}
const argsFile = opt('args-file');
const out = opt('out');
if (!argsFile || !out) {
  console.error('用法: node openai-image.mjs --args-file <args.json> --out <out.png>');
  process.exit(2);
}
if (!fs.existsSync(argsFile)) {
  console.error('参数文件不存在: ' + argsFile);
  process.exit(2);
}

const base = (process.env.SB_IMAGE_BASE_URL || '').replace(/\/+$/, '');
const key = process.env.SB_IMAGE_API_KEY || '';
const model = process.env.SB_IMAGE_MODEL || '';
if (!base) { console.error('缺少环境变量 SB_IMAGE_BASE_URL'); process.exit(2); }
if (!key) { console.error('缺少环境变量 SB_IMAGE_API_KEY'); process.exit(2); }
if (!model) { console.error('缺少环境变量 SB_IMAGE_MODEL'); process.exit(2); }

let args;
try { args = JSON.parse(fs.readFileSync(argsFile, 'utf8')); }
catch (e) { console.error('参数文件不是合法 JSON: ' + e.message); process.exit(2); }
const req = (args.requests && args.requests[0]) || args;
const prompt = String(req.prompt || '');
if (!prompt) { console.error('参数文件里没有 prompt'); process.exit(2); }

// aspect_ratio → size（优先用后端支持的尺寸；比例映射表覆盖常见 4:3 / 16:9 / 9:16 / 1:1 / 3:4）
const RATIO_SIZE = {
  '16:9': '1536x1024', '9:16': '1024x1536', '1:1': '1024x1024',
  '4:3': '1536x1152', '3:4': '1152x1536', '3:2': '1536x1024', '2:3': '1024x1536'
};
let extra = {};
try { extra = JSON.parse(process.env.SB_IMAGE_EXTRA || '{}'); } catch { extra = {}; }
const size = extra.size || RATIO_SIZE[String(req.aspect_ratio || '')] || '1024x1024';

const body = Object.assign({
  model: model,
  prompt: prompt,
  n: 1,
  size: size
}, extra);

/*
 * 请求体两种模式：
 *  1) 默认：OpenAI 兼容 {"model","prompt","n","size"}
 *  2) 自定义：设 SB_IMAGE_BODY_TEMPLATE，用 {{prompt}} {{size}} {{model}} 占位
 *     （字段唔同嘅供应商 —— 例如豆包要 sequential_image_generation、某些要 response_format —— 唔使改代码）
 */
const tpl = process.env.SB_IMAGE_BODY_TEMPLATE || '';
const payload = tpl
  ? tpl
      .split('{{prompt}}').join(prompt)
      .split('{{size}}').join(size)
      .split('{{model}}').join(model)
  : JSON.stringify(body);

const endpoint = process.env.SB_IMAGE_ENDPOINT || '/images/generations';
const url = base.endsWith(endpoint) ? base : base + endpoint;

if (process.env.SB_IMAGE_DEBUG) {
  console.error('[debug] POST ' + url + ' body=' + payload.slice(0, 600));
}

const res = await fetch(url, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
  body: payload
});
const text = await res.text();
if (!res.ok) {
  console.error('生图后端返回 HTTP ' + res.status + '：' + text.slice(0, 400));
  process.exit(1);
}
let data;
try { data = JSON.parse(text); } catch (e) { console.error('后端返回不是 JSON：' + text.slice(0, 300)); process.exit(1); }

let bin = null;
const first = (data.data && data.data[0]) || null;
if (first) {
  if (first.b64_json) bin = Buffer.from(first.b64_json, 'base64');
  else if (first.url) {
    const img = await fetch(first.url);
    bin = Buffer.from(await img.arrayBuffer());
  }
}
if (!bin) {
  console.error('后端没有返回图片数据：' + JSON.stringify(data).slice(0, 300));
  process.exit(1);
}

fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
fs.writeFileSync(out, bin);
const isPng = bin.length > 8 && bin[0] === 0x89 && bin[1] === 0x50 && bin[2] === 0x4e && bin[3] === 0x47;
console.log(JSON.stringify({ ok: true, out: path.resolve(out), bytes: bin.length, png: isPng, model: model, size: size }));
