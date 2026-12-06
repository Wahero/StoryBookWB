#!/usr/bin/env node
// 跨平台媒体工具探测：ffmpeg / ffprobe 可执行路径。
// 探测顺序（Windows/macOS/Linux 通用，无需任何 PATH 预配置）：
//   ① 环境变量 FFMPEG_PATH / FFPROBE_PATH
//   ② 系统 PATH（spawnSync 直接可用）
//   ③ 本专家工作区 ffmpeg-static / ffprobe-static 包内二进制（自动兼容 .exe 与 arm64/x64）
// 其他脚本应 import 本模块取得可执行路径，禁止直接硬编码 'ffmpeg'。
import fs from 'fs';
import os from 'node:os';
import path from 'path';
import { spawnSync } from 'child_process';

const WS_NM = path.join(os.homedir(), '.workbuddy', 'binaries', 'node', 'workspace', 'node_modules');

function candidatePaths(tool) {
  const list = [];
  if (tool === 'ffmpeg' && process.env.FFMPEG_PATH) list.push(process.env.FFMPEG_PATH);
  if (tool === 'ffprobe' && process.env.FFPROBE_PATH) list.push(process.env.FFPROBE_PATH);
  // ffmpeg-static / ffprobe-static 包内二进制（npm 装到哪里都能找到；Windows 自动为 .exe）
  const st = path.join(WS_NM, 'ffmpeg-static', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
  const pr1 = path.join(WS_NM, 'ffprobe-static', 'bin', process.platform === 'win32' ? 'win32' : process.platform === 'darwin' ? 'darwin' : 'linux', process.arch === 'arm64' && process.platform === 'darwin' ? 'arm64' : process.platform === 'win32' ? 'x64' : process.arch, process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe');
  const pr2 = path.join(WS_NM, 'ffprobe-static', 'bin', process.platform, process.arch, process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe');
  if (tool === 'ffmpeg') list.push(st);
  if (tool === 'ffprobe') list.push(pr1, pr2);
  return list;
}

function works(cmd, args = ['-version']) {
  // Windows：spawnSync 不自动解析 PATHEXT，用 shell 让系统按 .exe 查找
  try { const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 20000, shell: process.platform === 'win32' }); return r.status === 0; } catch { return false; }
}

// 返回可执行路径；系统 PATH 的 'ffmpeg' 视为可用时返回原名。
export function resolveFfmpeg() {
  for (const p of candidatePaths('ffmpeg')) {
    if (p.includes(path.sep) && fs.existsSync(p)) { if (works(p)) return p; }
  }
  return works('ffmpeg') ? 'ffmpeg' : null;
}

export function resolveFfprobe() {
  for (const p of candidatePaths('ffprobe')) {
    if (p.includes(path.sep) && fs.existsSync(p)) { if (works(p)) return p; }
  }
  return works('ffprobe') ? 'ffprobe' : null;
}

// 两者任一不可用时给出可执行的修复指引（供脚本 fail 前调用）
export function ffmpegHint() {
  return '[error] ffmpeg/ffprobe 不可用。修复方式（任选其一）：\n'
    + '  ① 系统安装 ffmpeg 并加入 PATH；\n'
    + '  ② 运行本 skill 的 ensure-env.mjs（自动安装 ffmpeg-static 到工作区并完成探测）；\n'
    + '  ③ 设置环境变量 FFMPEG_PATH / FFPROBE_PATH 指向可执行文件。';
}
