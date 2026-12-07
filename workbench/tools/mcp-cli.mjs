#!/usr/bin/env node
/**
 * MCP client CLI —— 助手 / 定时任务 / 人喺终端都可以用嘅「接单」入口
 *
 *   node tools/mcp-cli.mjs sb_draft_jobs '{"status":"pending"}'
 *   node tools/mcp-cli.mjs sb_draft_claim '{"job_id":"draft-xxx","agent":"mcode-assistant"}'
 *   node tools/mcp-cli.mjs sb_draft_submit --args-file pages.json
 *
 * 行为：
 *   1) 先试连已在运行的 MCP server（SB_MCP_URL 或 127.0.0.1:5179）
 *   2) 连唔上就自己起一个 sb.mjs serve --mcp --http <port>，用完收摊
 *
 * 输出：JSON（工具返回的原文），出错时退出码 1，原话照传不粉饰。
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const DATA_DIR = process.env.SB_DATA_DIR || path.join(ROOT, '.workbench-data');
const JOBS_DIR = process.env.SB_JOBS_DIR || path.join(DATA_DIR, 'jobs');
const PROJECTS_DIR = process.env.SB_PROJECTS_DIR || path.join(DATA_DIR, 'projects');
const PORT = Number(process.env.SB_MCP_PORT || 5179);
const NL = String.fromCharCode(10);

function findCli() {
  const cands = [
    // SB_CLI 可能是相對路徑，一律先解析成絕對路徑（同 sidecar/cli-path.mjs 一致）
    process.env.SB_CLI ? path.resolve(process.env.SB_CLI) : null,
    path.resolve(ROOT, '../../.skills/storybook-studio/scripts/sb.mjs'),
    path.join(ROOT, 'node_modules/storybook-studio/scripts/sb.mjs'),
    path.join(os.homedir(), 'StorybookStudio', 'skills', 'storybook-studio', 'scripts', 'sb.mjs')
  ].filter(Boolean);
  for (const c of cands) {
    try { if (fs.existsSync(c)) return c; } catch { /* ignore */ }
  }
  return null;
}

async function waitHealthy(url, tries) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url + 'health');
      if (r.ok) return true;
    } catch { /* 未就绪 */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  return false;
}

async function ensureServer() {
  const url = process.env.SB_MCP_URL || 'http://127.0.0.1:' + PORT + '/';
  if (await waitHealthy(url, 4)) return { url: url, proc: null };
  const cli = findCli();
  if (!cli) throw new Error('未找到 sb.mjs（设 SB_CLI 指向 scripts/sb.mjs）');
  const proc = spawn(process.execPath, [cli, 'serve', '--mcp', '--http', String(PORT)], {
    cwd: ROOT,
    env: Object.assign({}, process.env, {
      SB_JOBS_DIR: JOBS_DIR,
      SB_PROJECTS_DIR: PROJECTS_DIR,
      FORCE_COLOR: '0',
      NO_COLOR: '1'
    }),
    stdio: ['ignore', 'ignore', 'pipe']
  });
  proc.stderr.on('data', (d) => { process.stderr.write('[mcp] ' + d.toString()); });
  if (!(await waitHealthy(url, 40))) {
    try { proc.kill(); } catch { /* ignore */ }
    throw new Error('MCP server 起唔来');
  }
  return { url: url, proc: proc };
}

async function main() {
  const argv = process.argv.slice(2);
  const tool = argv[0];
  if (!tool) {
    console.error('用法: node tools/mcp-cli.mjs <工具名> [JSON 参数] | --args-file <文件>');
    process.exit(2);
  }
  let args = {};
  const fileIdx = argv.indexOf('--args-file');
  if (fileIdx >= 0) {
    const f = argv[fileIdx + 1];
    args = JSON.parse(fs.readFileSync(f, 'utf8'));
  } else if (argv[1]) {
    args = JSON.parse(argv[1]);
  }

  const srv = await ensureServer();
  try {
    const res = await fetch(srv.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: args } })
    });
    const j = await res.json();
    if (j && j.error) {
      console.error(String(j.error.message || j.error));
      process.exit(1);
    }
    const text = j.result && j.result.content && j.result.content[0] && j.result.content[0].text;
    let data = text;
    try { data = JSON.parse(text); } catch { /* 原文 */ }
    console.log(typeof data === 'string' ? data : JSON.stringify(data, null, 2));
    if (j.result && j.result.isError) process.exit(1);
  } finally {
    if (srv.proc) {
      try { srv.proc.kill(); } catch { /* ignore */ }
    }
  }
}

main().catch((e) => {
  console.error(String((e && e.message) || e));
  process.exit(1);
});
