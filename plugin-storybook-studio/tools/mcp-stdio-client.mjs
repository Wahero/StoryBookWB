#!/usr/bin/env node
/**
 * 迷你 MCP stdio 客户端 —— 用嚟验证插件嘅 MCP server 接线
 *
 *   node tools/mcp-stdio-client.mjs sb_draft_jobs '{"status":"pending"}'
 *   node tools/mcp-stdio-client.mjs sb_draft_submit --args-file pages.json
 *
 * 它会照插件的 *.mcp.json 一样，用 stdio 起一个 sb.mjs serve --mcp，
 * 发一条 tools/call，打印工具返回的 JSON。
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const SB = path.join(ROOT, 'skills', 'storybook-studio', 'scripts', 'sb.mjs');

const tool = process.argv[2];
if (!tool) {
  console.error('用法: node tools/mcp-stdio-client.mjs <工具名> [JSON 参数] | --args-file <文件>');
  process.exit(2);
}
let args = {};
const fi = process.argv.indexOf('--args-file');
if (fi >= 0) args = JSON.parse(fs.readFileSync(process.argv[fi + 1], 'utf8'));
else if (process.argv[3]) args = JSON.parse(process.argv[3]);

const child = spawn(process.execPath, [SB, 'serve', '--mcp'], { stdio: ['pipe', 'pipe', 'inherit'] });
let buf = '';
let done = false;

child.stdout.on('data', (d) => {
  buf += d.toString();
  let idx = buf.indexOf('\n');
  while (idx >= 0) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (line) {
      let msg = null;
      try { msg = JSON.parse(line); } catch (e) { /* ignore */ }
      if (msg && msg.id === 2) {
        const text = msg.result && msg.result.content && msg.result.content[0] && msg.result.content[0].text;
        let out = text;
        try { out = JSON.parse(text); } catch (e) { /* 原文 */ }
        console.log(typeof out === 'string' ? out : JSON.stringify(out, null, 2));
        done = true;
        child.kill();
        process.exit(msg.result && msg.result.isError ? 1 : 0);
      }
    }
    idx = buf.indexOf('\n');
  }
});

child.on('exit', (code) => {
  if (!done) {
    console.error('MCP server 没有返回结果（退出码 ' + code + '）');
    process.exit(1);
  }
});

child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }) + '\n');
child.stdin.write(JSON.stringify({
  jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: tool, arguments: args }
}) + '\n');
