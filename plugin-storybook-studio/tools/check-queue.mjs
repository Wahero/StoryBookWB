#!/usr/bin/env node
/**
 * 插件接单诊断 —— 一条命令看清「队列 → 插件」链路断在边
 *
 *   node tools/check-queue.mjs
 *
 * 会检查：
 *   1) 本机 sidecar（127.0.0.1:5178）在不在、佢嘅队列目录喺边
 *   2) 插件自己嘅 MCP server 解析到的队列目录喺边（同一唔同就系断点）
 *   3) 队列里有咩任务、状态係咩
 *   4) 本机磁盘上搵到嘅 .workbench-data 目录
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import url from 'node:url';
import { spawn } from 'node:child_process';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const PLUGIN = path.resolve(HERE, '..');
const SB = path.join(PLUGIN, 'skills', 'storybook-studio', 'scripts', 'sb.mjs');
const SIDE = 'http://127.0.0.1:5178';
const MCP_PORT = 5199;

function get(u, ms) {
  return new Promise((res) => {
    const ctrl = new AbortController();
    const t = setTimeout(() => { ctrl.abort(); res(null); }, ms || 3000);
    fetch(u, { signal: ctrl.signal })
      .then((r) => r.ok ? r.json() : null)
      .then((j) => { clearTimeout(t); res(j); })
      .catch(() => { clearTimeout(t); res(null); });
  });
}
function scanDataDirs() {
  const hits = [];
  let dir = PLUGIN;
  for (let i = 0; i < 5; i++) {
    // 这一层自己
    const own = path.join(dir, '.workbench-data');
    if (fs.existsSync(path.join(own, 'jobs'))) hits.push(own);
    // 这一层下面的子目录
    try {
      for (const n of fs.readdirSync(dir)) {
        const sub = path.join(dir, n, '.workbench-data');
        if (fs.existsSync(path.join(sub, 'jobs'))) hits.push(sub);
      }
    } catch (e) { /* ignore */ }
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return [...new Set(hits)];
}

console.log('=== 1. 磁盘上找到的工作台数据目录 ===');
const found = scanDataDirs();
if (found.length) found.forEach((f) => console.log('   ' + f));
else console.log('   （没找到 .workbench-data —— 工作台可能装在别处，或还没解压到本机）');

console.log('');
console.log('=== 2. 本机 sidecar ===');
const h = await get(SIDE + '/health');
if (!h) {
  console.log('   sidecar 未运行（' + SIDE + '）—— 先起工作台：node .\\sidecar\\server.mjs');
} else {
  console.log('   sidecar ok=' + h.ok + ' | mcp=' + (h.mcp && h.mcp.ok) + ' | 写稿后端=' + (h.llm && h.llm.configured ? h.llm.model : '无'));
  const jobs = await get(SIDE + '/jobs');
  console.log('   sidecar 队列目录 = ' + ((jobs && jobs.jobsDir) || '（旧版 sidecar 没回传 jobsDir —— 请更新 workbench.zip）'));
  if (jobs && jobs.jobs) {
    console.log('   队列任务 ' + jobs.jobs.length + ' 个：');
    for (const j of jobs.jobs.slice(-8)) console.log('     ' + j.id + '  ' + j.status + '  ' + (j.title || ''));
  }
}

console.log('');
console.log('=== 3. 插件自己的 MCP server 解析到的队列目录 ===');
const child = spawn(process.execPath, [SB, 'serve', '--mcp', '--http', String(MCP_PORT)], {
  env: Object.assign({}, process.env, { SB_JOBS_DIR: process.env.SB_JOBS_DIR || '' })
});
child.stderr.on('data', (d) => process.stderr.write('[mcp] ' + d.toString()));
await new Promise((r) => setTimeout(r, 2500));
const mh = await get('http://127.0.0.1:' + MCP_PORT + '/health');
if (mh) console.log('   插件 MCP 队列目录 = ' + (mh.jobsDir || '（未解析到）'));
else console.log('   插件 MCP server 没起来');
try { child.kill(); } catch (e) { /* ignore */ }

console.log('');
console.log('=== 4. 接单器扩展日志（logs\\extension.log）===');
const LOG = path.join(PLUGIN, 'logs', 'extension.log');
if (fs.existsSync(LOG)) {
  const lines = fs.readFileSync(LOG, 'utf8').trim().split('\n');
  for (const l of lines.slice(-25)) console.log('   ' + l);
  if (lines.length > 25) console.log('   …（只看最后 25 行）');
} else {
  console.log('   （没有日志 —— 扩展可能从未启动：检查 MCode 是否加载了插件 / 重新加载插件）');
}

console.log('');
const sideJobs = await get(SIDE + '/jobs');
const a = sideJobs && sideJobs.jobsDir;
const b = mh && mh.jobsDir;
if (a && b && a === b) {
  console.log('=== 结论：队列目录一致 ✓ 插件应该睇到同一批任务 ===');
} else if (a && b) {
  console.log('=== 结论：两边目录唔同 ✗ —— 这就是接唔到单的原因 ===');
  console.log('   sidecar: ' + a);
  console.log('   插件MCP: ' + b);
  console.log('   修法：把 plugin-storybook-studio\storybook-studio.mcp.json 里的 env.SB_JOBS_DIR 设成 sidecar 那个路径');
} else {
  console.log('=== 结论：资料不足 —— 请把上面输出贴给我 ===');
}
