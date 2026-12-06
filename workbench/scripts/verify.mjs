#!/usr/bin/env node
/**
 * npm run verify —— sidecar 自检
 *
 * 起一个临时 sidecar（独立端口与数据目录），按 PRD `8.3 的路由逐个打一遍，
 * 最后打印 PASS/FAIL 清单。退出码非 0 表示有检查没过。
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const PORT = Number(process.env.SB_VERIFY_PORT || 5180);
const MCP_PORT = Number(process.env.SB_VERIFY_MCP_PORT || PORT + 1);
const BASE = 'http://127.0.0.1:' + PORT;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-verify-'));

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail: detail || '' });
  console.log((ok ? '  ✓ ' : '  ✗ ') + name + (detail ? '  → ' + detail : ''));
}

async function get(pathname) {
  const res = await fetch(BASE + pathname);
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, json };
}

async function post(pathname, body) {
  const res = await fetch(BASE + pathname, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {})
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, json };
}

const child = spawn(process.execPath, [path.join(ROOT, 'sidecar', 'server.mjs')], {
  env: { ...process.env, SB_PORT: String(PORT), SB_DATA_DIR: DATA_DIR, SB_MCP_PORT: String(MCP_PORT) },
  stdio: ['ignore', 'pipe', 'pipe']
});
child.stdout.on('data', () => {});
child.stderr.on('data', (d) => process.stderr.write('[sidecar] ' + d));

async function waitReady(tries = 40) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await get('/health');
      if (r.status === 200) return true;
    } catch {
      /* 还没起来 */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

try {
  console.log('sidecar 自检：' + BASE + '（临时数据目录 ' + DATA_DIR + '）');
  const ready = await waitReady();
  if (!ready) throw new Error('sidecar 没能在 10 秒内启动');

  const health = await get('/health');
  check('/health 返回 200', health.status === 200);
  check('/health 标明 spec 来源', !!health.json.specSource, 'specSource=' + health.json.specSource);
  check('/health 标明 check 来源', !!health.json.checkSource, 'checkSource=' + health.json.checkSource);
  check('/health 给出 sb.mjs 路径', !!health.json.cli && !!health.json.cli.path, health.json.cli?.path || '(未找到)');
  check('/health 标明 MCP 队列就绪', health.json?.mcp?.ok === true, JSON.stringify(health.json?.mcp || {}));

  check(
    '白名单只含允许的子命令',
    Array.isArray(health.json.whitelist) &&
      health.json.whitelist.every((c) =>
        ['init', 'prompts', 'check', 'tts', 'sync', 'render', 'html', 'spec', 'bgm', 'images', 'catalog'].includes(c)
      ),
    (health.json.whitelist || []).join('/')
  );

  const style = await get('/spec?what=style');
  check('/spec?what=style 返回 200', style.status === 200);
  const styleItems = style.json?.groups?.style?.items || [];
  check('/spec?what=style 带画风条目', styleItems.length > 0, styleItems.length + ' 种');
  check('画风条目带来源标记', styleItems.every((s) => !!s.source), styleItems[0]?.source || '');

  for (const what of ['aspect', 'bgm', 'voice', 'sound', 'format']) {
    const r = await get('/spec?what=' + what);
    const items = r.json?.groups?.[what]?.items || [];
    check('/spec?what=' + what + ' 有数据', r.status === 200 && items.length > 0, items.length + ' 条');
  }

  const wording = await get('/spec?what=wording');
  check('/spec?what=wording 返回规则', wording.status === 200 && Array.isArray(wording.json.simpOnly), (wording.json.simpOnly || []).length + ' 个简体字');

  const projects = await get('/projects');
  const proj = (projects.json.projects || [])[0];
  check('/projects 能列出项目', !!proj, proj ? proj.name : '(空)');

  if (proj) {
    const enc = encodeURIComponent(proj.name);
    const pages = await get('/project/' + enc + '/pages.json');
    check('GET pages.json', pages.status === 200 && Array.isArray(pages.json.pages), (pages.json.pages || []).length + ' 页');

    const put = await fetch(BASE + '/project/' + enc + '/pages.json', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(pages.json)
    });
    check('PUT pages.json', put.status === 200);

    const check1 = await get('/project/' + enc + '/check');
    check('GET /check 返回门禁报告', check1.status === 200 && typeof check1.json.pass === 'boolean', 'source=' + check1.json.source + ' problems=' + (check1.json.problems || []).length);

    const bad = await post('/project/' + enc + '/run', { cmd: 'rm', args: ['-rf', '/'] });
    check('白名单外的子命令被拒绝', bad.status === 400, bad.json?.error || '');

    const spec = await post('/project/' + enc + '/run', { cmd: 'spec', args: ['style'] });
    check('白名单内的子命令可执行', spec.status === 200);

    const draft = await post('/project/' + enc + '/drafts', {
      title: '接口自檢主題',
      lang: 'yue',
      age_band: '5-6',
      page_count: 8,
      chars_per_page: 24,
      provider: { mode: 'mcode' }
    });
    check('写稿待办生成（MCode 助手模式）', draft.status === 200 && draft.json?.ok === true && !!draft.json?.id, draft.json?.id || draft.json?.error || '');
    check('写稿走 MCP 任务队列（免复制粘贴）', draft.json?.queue === 'mcp', 'queue=' + draft.json?.queue + ' note=' + (draft.json?.note || ''));
    check('写稿指令可复制', typeof draft.json?.instruction === 'string' && draft.json.instruction.length > 20);
    const drafts = await get('/project/' + enc + '/drafts');
    check('待办列表可读', drafts.status === 200 && Array.isArray(drafts.json?.drafts) && drafts.json.drafts.length >= 1, (drafts.json?.drafts || []).length + ' 个');
    const jobs = await get('/jobs');
    check('MCP 任务队列可读（/jobs）', jobs.status === 200 && Array.isArray(jobs.json?.jobs) && jobs.json.jobs.length >= 1, (jobs.json?.jobs || []).length + ' 个任务');
    const one = (jobs.json?.jobs || [])[0];
    if (one) {
      const j = await get('/jobs/' + encodeURIComponent(one.id));
      check('单个任务可查（/jobs/:id）', j.status === 200 && j.json?.job?.id === one.id, one.id + ' ' + one.status);
    }
    const prov = await post('/project/' + enc + '/provider/test', {
      provider: { mode: 'api', baseUrl: 'http://127.0.0.1:59999/v1', model: 'probe' }
    });
    check('平台 API 测试如实报错不崩', prov.status === 200 && prov.json?.ok === false, prov.json?.error || '');

    const art = await get('/project/' + enc + '/artifact/01.png');
    check('产物接口可用（缺文件时 404）', art.status === 404 || art.status === 200);
  }
} catch (e) {
  check('自检过程无异常', false, e.message);
} finally {
  child.kill('SIGTERM');
  fs.rmSync(DATA_DIR, { recursive: true, force: true });
}

const failed = results.filter((r) => !r.ok);
console.log('');
console.log('通过 ' + (results.length - failed.length) + ' / ' + results.length + ' 项');
if (failed.length) {
  console.log('未通过：');
  for (const f of failed) console.log('  - ' + f.name + ' ' + f.detail);
}
process.exit(failed.length ? 1 : 0);
