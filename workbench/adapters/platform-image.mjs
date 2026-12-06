#!/usr/bin/env node
/**
 * 平台生图适配器：把 CLI 的「提示词 → NN.png 落盘」契约接到平台图像接口。
 *
 * 用法：
 *   node adapters/platform-image.mjs --args-file <args.json> --out <目标图路径>
 *
 * 流程：读参数文件 → 调平台生图 → 拿 node_id → 取下载直链 → 下载落盘 → 校验 PNG。
 * 参数文件由 sb.mjs 生成（sb.mjs images --arg-template ...），提示词全文不进对话。
 *
 * 依赖：mcode-tools CLI（在 PATH 里）。换别的平台就换这个脚本，
 *      CLI 那边不用动——契约只有「落到 {out}」这一条。
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const argv = process.argv.slice(2);
function opt(name, dflt) {
  const i = argv.indexOf('--' + name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt;
}
const argsFile = opt('args-file');
const out = opt('out');
if (!argsFile || !out) {
  console.error('用法: node platform-image.mjs --args-file <args.json> --out <out.png>');
  process.exit(2);
}
if (!fs.existsSync(argsFile)) {
  console.error('参数文件不存在: ' + argsFile);
  process.exit(2);
}

function mcode(args) {
  // Windows：mcode-tools 是 .cmd 批次档，Node 唔会用 shell 解析佢，
  // 必须经 cmd.exe /c 先 exec 得到。Linux/macOS 直接行。
  const isWin = process.platform === 'win32';
  try {
    if (isWin) {
      const cmdLine = ['mcode-tools'].concat(args).map((a) => '"' + String(a).replace(/"/g, '\\"') + '"').join(' ');
      return execFileSync('cmd.exe', ['/c', cmdLine], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    }
    return execFileSync('mcode-tools', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  } catch (e) {
    const msg = (e.stderr || e.stdout || e.message || '').toString().slice(-400);
    console.error('调用 mcode-tools 失败: ' + msg);
    process.exit(1);
  }
}

// 1) 生图
const raw = mcode(['connector', 'call', 'connector__matrix__generate_image', '--args-file', argsFile]);
let res;
try { res = JSON.parse(raw); }
catch (e) { console.error('平台返回的不是 JSON: ' + raw.slice(0, 300)); process.exit(1); }
const item = (res.success_items && res.success_items[0]) || null;
if (!item || !item.node_id) {
  console.error('平台没有返回图片: ' + JSON.stringify(res).slice(0, 400));
  process.exit(1);
}

// 2) 取下载直链
let asset;
try { asset = JSON.parse(mcode(['get_asset_url', String(item.node_id)])); }
catch (e) { console.error('取下载地址失败'); process.exit(1); }
const url = asset && (asset.download_url || asset.url);
if (!url) { console.error('没有下载地址: ' + JSON.stringify(asset).slice(0, 200)); process.exit(1); }

// 3) 下载落盘
const bin = Buffer.from(await (await fetch(url)).arrayBuffer());
fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
fs.writeFileSync(out, bin);

// 4) 校验：PNG 魔数
const isPng = bin.length > 8 && bin[0] === 0x89 && bin[1] === 0x50 && bin[2] === 0x4e && bin[3] === 0x47;
if (!isPng && !/\.jpe?g$/i.test(out)) {
  console.error('落盘文件不是 PNG（size=' + bin.length + '），已写入但请检查: ' + out);
}
console.log(JSON.stringify({ ok: true, out: path.resolve(out), bytes: bin.length, png: isPng, file: item.file_name || null }));
