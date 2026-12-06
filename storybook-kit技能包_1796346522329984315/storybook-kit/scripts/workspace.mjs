#!/usr/bin/env node
// 建本次绘本的 job 目录，打印绝对路径 JOBDIR。
// ⚠️ 全局铁律「任务过程产物收敛」：JOBDIR 必须建在会话任务目录 <任务名>-dev/ 内，严禁散落空间根目录。
// 用法:
//   node workspace.mjs new --topic "<主题>" --root <会话任务目录>   // 推荐：显式指定任务目录
//   node workspace.mjs new --topic "<主题>"                        // 兼容旧用法：落在当前目录
import fs from 'fs';
import path from 'path';

const args = process.argv.slice(2);
function argVal(name, def) { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : def; }
if (args[0] !== 'new') { console.error('用法: node workspace.mjs new --topic "<主题>" [--root <会话任务目录>]'); process.exit(1); }
const topic = argVal('--topic');
if (!topic) { console.error('用法: node workspace.mjs new --topic "<主题>" [--root <会话任务目录>]'); process.exit(1); }

const root = argVal('--root') ? path.resolve(argVal('--root')) : process.cwd();
if (!fs.existsSync(root)) {
  console.error(`[error] --root 目录不存在: ${root}\n按全局铁律，请先创建会话任务目录 <空间根>/<任务名>-dev/，再以 --root 传入。`);
  process.exit(1);
}

const d = new Date();
const p2 = (x) => String(x).padStart(2, '0');
const stamp = `${String(d.getFullYear()).slice(2)}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
const dir = path.join(root, `${topic}-${stamp}`);
fs.mkdirSync(dir, { recursive: true });
console.log(path.resolve(dir));
