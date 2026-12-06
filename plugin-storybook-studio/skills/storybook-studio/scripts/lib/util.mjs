// 通用小工具：配色、退出、子进程、字符串与文件读写。catalog 子系统与主程序共用，不含业务常量。
// node 内置模块
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// 技能包 scripts/ 目录：本文件在 scripts/lib/ 下，取上一层才是 scripts/（与拆分前 sb.mjs 的 SKILL_DIR 同值）
export const SKILL_DIR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

// 终端配色（ANSI）
export const C = { r: '\x1b[31m', g: '\x1b[32m', y: '\x1b[33m', b: '\x1b[36m', d: '\x1b[2m', x: '\x1b[0m' };

// 命令行参数解析：--key value / --flag / --no-flag
export function parseArgs(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.slice(0, 2) === '--') {
      const k = a.slice(2);
      if (k.slice(0, 3) === 'no-') { o[k.slice(3)] = false; continue; }
      const nx = argv[i + 1];
      if (nx === undefined || nx.slice(0, 2) === '--') o[k] = true;
      else { o[k] = nx; i++; }
    } else o._.push(a);
  }
  return o;
}
export function pad(n) { return String(n).padStart(2, '0'); }

// 退出与子进程执行
export function die(msg, code) {
  console.error(C.r + '✗ ' + msg + C.x);
  process.exit(code === undefined ? 1 : code);
}
export function run(cmd, args, opts) {
  const res = spawnSync(cmd, args, Object.assign({ encoding: 'utf8' }, opts || {}));
  if (res.error) throw res.error;
  if (res.status !== 0) {
    const tail = ((res.stderr || '') + '\n' + (res.stdout || '')).split('\n').slice(-6).join('\n');
    throw new Error(cmd + ' 失败: ' + tail);
  }
  return res.stdout || '';
}
export function has(cmd) {
  const r = spawnSync('sh', ['-c', 'command -v ' + cmd], { encoding: 'utf8' });
  return r.status === 0 && (r.stdout || '').trim().length > 0;
}

// 文本处理：文件名 slug、字数统计
export function slugify(t) {
  const s = String(t || '').trim().replace(/[\\/:*?"<>|\s]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  return s || 'storybook';
}
export function countChars(t) {
  return String(t || '').replace(/【[^】]*】/g, '').replace(/[\s,，。！？；：、…"'()（）\-—]/g, '').length;
}

// 任务目录与 pages.json 读写
export function loadCfg(dir) {
  const f = path.join(dir, 'pages.json');
  if (!fs.existsSync(f)) die('找不到 ' + f + '（先跑 sb.mjs init）');
  try { return JSON.parse(fs.readFileSync(f, 'utf8')); }
  catch (e) { die('pages.json 解析失败: ' + e.message); }
}
export function resolveDir(o) {
  if (o.dir) {
    const d = path.resolve(String(o.dir));
    if (!fs.existsSync(d)) die('目录不存在: ' + d);
    return d;
  }
  if (fs.existsSync(path.join(process.cwd(), 'pages.json'))) return process.cwd();
  const kids = fs.readdirSync(process.cwd()).filter((n) => {
    try { return fs.statSync(path.join(process.cwd(), n)).isDirectory() && fs.existsSync(path.join(process.cwd(), n, 'pages.json')); }
    catch (e) { return false; }
  });
  if (kids.length === 1) return path.join(process.cwd(), kids[0]);
  die('未指定 --dir，且当前目录下没有唯一的任务目录。用法: sb.mjs <cmd> --dir <JOBDIR>');
}

// 字幕排版：断行与 ASS 转义
export function splitLines(text, maxLine) {
  const out = [];
  const parts = String(text || '').split(/(?<=[。！？；…!?,;])/);
  for (const p of parts) {
    let rest = String(p || '').trim();
    if (!rest) continue;
    while (rest.length > maxLine) {
      let cut = -1;
      for (let i = Math.min(maxLine, rest.length) - 1; i >= Math.floor(maxLine * 0.55); i--) {
        if (/[，、。！？；…：,]/.test(rest[i])) { cut = i + 1; break; }
      }
      if (cut <= 0) cut = maxLine;
      out.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut).trim();
    }
    if (rest) out.push(rest);
  }
  return out;
}
export function escAss(s) {
  return String(s).replace(/\\/g, '／').replace(/\{/g, '（').replace(/\}/g, '）');
}
