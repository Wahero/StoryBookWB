#!/usr/bin/env node
// 环境一键就绪（幂等，秒级跳过已就绪项）。每次会话跑一次即可；重复运行不会重复下载。
// 用法: node ensure-env.mjs [--install]
//   不带 --install：只检测并报告状态（exit 0=全部就绪，exit 3=有缺失需 --install）
//   带 --install  ：自动安装缺失项（ffmpeg-static/ffprobe-static/pinyin-pro 经 npm；edge-tts 经 pip）
// 覆盖 macOS / Windows / Linux；全程只写 ~/.workbuddy/binaries/ 工作区，不改系统环境。
import { spawnSync } from 'child_process';
import fs from 'fs';
import os from 'node:os';
import path from 'path';

const HOME = os.homedir();
const WS = path.join(HOME, '.workbuddy', 'binaries', 'node', 'workspace');
const NM = path.join(WS, 'node_modules');
const isWin = process.platform === 'win32';
const npmBin = isWin ? 'npm.cmd' : 'npm';
const py = path.join(HOME, '.workbuddy', 'binaries', 'python', 'envs', 'default', 'bin', isWin ? 'python.exe' : 'python3');
const pyWin = path.join(HOME, '.workbuddy', 'binaries', 'python', 'envs', 'default', 'Scripts', 'python.exe');
const pyExe = fs.existsSync(py) ? py : (fs.existsSync(pyWin) ? pyWin : 'python3');

const install = process.argv.includes('--install');
const status = [];

function works(cmd, args = ['-version']) {
  try { const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 20000 }); return r.status === 0; } catch { return false; }
}
function ffmpegStaticPath() {
  const p = path.join(NM, 'ffmpeg-static', isWin ? 'ffmpeg.exe' : 'ffmpeg');
  return fs.existsSync(p) ? p : null;
}
function ffprobeStaticPath() {
  const base = path.join(NM, 'ffprobe-static', 'bin');
  if (!fs.existsSync(base)) return null;
  const candidates = [];
  if (isWin) candidates.push(path.join(base, 'win32', 'x64', 'ffprobe.exe'));
  else if (process.platform === 'darwin') candidates.push(path.join(base, 'darwin', process.arch, 'ffprobe'), path.join(base, 'darwin', 'x64', 'ffprobe'));
  else candidates.push(path.join(base, 'linux', process.arch, 'ffprobe'), path.join(base, 'linux', 'x64', 'ffprobe'));
  return candidates.find((p) => fs.existsSync(p)) || null;
}

// 1) ffmpeg / ffprobe
for (const [tool, staticPath] of [['ffmpeg', ffmpegStaticPath()], ['ffprobe', ffprobeStaticPath()]]) {
  if (works(tool)) { status.push(`${tool}: PATH 就绪`); continue; }
  if (staticPath && works(staticPath)) { status.push(`${tool}: 工作区就绪（${staticPath}）——渲染脚本可自动探测，无需 PATH`); continue; }
  if (install) {
    fs.mkdirSync(WS, { recursive: true });
    if (!fs.existsSync(path.join(NM, 'ffmpeg-static')) || !fs.existsSync(path.join(NM, 'ffprobe-static'))) {
      console.log(`安装 ffmpeg-static/ffprobe-static（仅首次，下载约 70MB）…`);
      const r = spawnSync(npmBin, ['install', 'ffmpeg-static', 'ffprobe-static', '--no-audit', '--no-fund'], { encoding: 'utf8', cwd: WS, stdio: ['ignore', 'pipe', 'pipe'] });
      if (r.status !== 0) { status.push(`${tool}: npm 安装失败: ${(r.stderr || '').slice(-200)}`); continue; }
    }
    const p2 = tool === 'ffmpeg' ? ffmpegStaticPath() : ffprobeStaticPath();
    status.push(p2 && works(p2) ? `${tool}: 工作区安装完成` : `${tool}: 安装后仍不可用`);
  } else status.push(`${tool}: ✗ 缺失（用 --install 自动安装）`);
}

// 2) pinyin-pro（拼音注音）
if (fs.existsSync(path.join(NM, 'pinyin-pro', 'package.json'))) status.push('pinyin-pro: 就绪');
else if (install) {
  const r = spawnSync(npmBin, ['install', 'pinyin-pro', '--no-audit', '--no-fund'], { encoding: 'utf8', cwd: WS, stdio: ['ignore', 'pipe', 'pipe'] });
  status.push(r.status === 0 ? 'pinyin-pro: 安装完成' : 'pinyin-pro: 安装失败');
} else status.push('pinyin-pro: ✗ 缺失（用 --install 自动安装）');

// 3) edge-tts（免费云端语音合成，装在隔离 venv）
const pyExeReal = fs.existsSync(pyExe) && pyExe !== 'python3' ? pyExe : null;
let edgeOk = false;
if (pyExeReal) {
  const r = spawnSync(pyExeReal, ['-c', 'import edge_tts'], { encoding: 'utf8' });
  edgeOk = r.status === 0;
}
if (edgeOk) status.push('edge-tts: 就绪');
else if (install) {
  const r = spawnSync(pyExeReal || (isWin ? 'python' : 'python3'), ['-m', 'pip', 'install', 'edge-tts', '-q'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  status.push(r.status === 0 ? 'edge-tts: 安装完成' : `edge-tts: 安装失败（需先创建 venv，见 SKILL.md）`);
} else status.push('edge-tts: ✗ 缺失（用 --install 自动安装）');

console.log(status.join('\n'));
const missing = status.filter((s) => s.includes('✗')).length;
console.log(missing === 0 ? '环境就绪 ✓' : `环境缺 ${missing} 项 —— 重跑: node ensure-env.mjs --install`);
process.exit(missing === 0 ? 0 : 3);
