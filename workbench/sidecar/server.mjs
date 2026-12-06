#!/usr/bin/env node
/**
 * 绘本工作台 · 本机 sidecar
 *
 * - 零 npm 依赖，只用 Node 内置 http
 * - 只监听 127.0.0.1
 * - 只允许执行白名单内的 sb.mjs 子命令，不做 shell 拼接
 * - sb.mjs 的 spec --json / check --json 尚未可用时，自动回落到 mock/spec.json，
 *   并在 /health 里如实标明当前用的是「真 CLI」还是「mock 回落」
 */
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SIMP_ONLY, YUE_WORDS, setRules, mockCheck, pageCharCount, splitSentences, simplifiedHits, yueWordHits } from './rules.mjs';
import { findCli } from './cli-path.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

const HOST = process.env.SB_HOST || '127.0.0.1';
const PORT = Number(process.env.SB_PORT || 5178);
const DATA_DIR = process.env.SB_DATA_DIR || path.join(ROOT, '.workbench-data');
const PROJECTS_DIR = process.env.SB_PROJECTS_DIR || path.join(DATA_DIR, 'projects');
const CATALOG_DIR = process.env.SB_CATALOG_DIR || path.join(DATA_DIR, 'catalog');
const TMP_DIR = path.join(DATA_DIR, 'tmp');
const DRAFT_DIR = path.join(DATA_DIR, 'drafts');
const JOBS_DIR = path.join(DATA_DIR, 'jobs');
/* 页面活动心跳：页面每 30 秒打一次，用来判断「有人正在用工作台」；
   写稿接单的定时任务据此在快周期（3 分钟）与慢周期（10 分钟）之间自动调速。 */
let lastActivity = Date.now();
const ACTIVITY_WINDOW_MS = 5 * 60 * 1000;
const MOCK_SPEC = process.env.SB_SPEC_FALLBACK || path.join(ROOT, 'mock', 'spec.json');

/** 白名单：以外的子命令一律拒绝。 */
const WHITELIST = new Set(['init', 'prompts', 'check', 'tts', 'sync', 'render', 'html', 'spec', 'bgm', 'images', 'catalog']);
/** 规则表来源：cli = 来自 sb.mjs 的 spec wording --json；fallback = 内置兜底 */
let rulesSource = 'fallback';
/** 这些子命令接受 --dir <JOBDIR> */
const DIR_SCOPED = new Set(['prompts', 'check', 'tts', 'sync', 'render', 'html', 'bgm', 'images']);

const MIME = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4',
  '.mp4': 'video/mp4', '.webm': 'video/webm',
  '.srt': 'text/plain; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8', '.html': 'text/html; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.zip': 'application/zip'
};

function resolveCli() {
  // 显式指定 SB_CLI 时不偷换人选：指定错了就是「没有 CLI」，走 mock 回落
  // 其余情况自动发现（与 tools/doctor.mjs 共用同一份逻辑）
  return findCli([ROOT]);
}

function _unusedResolveCli() {
  const candidates = [
    path.join(ROOT, 'node_modules/storybook-studio/scripts/sb.mjs'),
    path.join(os.homedir(), 'StorybookStudio', 'skills', 'storybook-studio', 'scripts', 'sb.mjs')
  ];
  // 常见摆放位置：工作台同级 / 工作台里面 / 上一级 / 插件包里面（插件自带技能副本）
  candidates.push(
    path.resolve(ROOT, 'skills/storybook-studio/scripts/sb.mjs'),
    path.resolve(ROOT, 'storybook-studio/scripts/sb.mjs'),
    path.resolve(ROOT, '../skills/storybook-studio/scripts/sb.mjs'),
    path.resolve(ROOT, '../storybook-studio/scripts/sb.mjs'),
    path.resolve(ROOT, '../../skills/storybook-studio/scripts/sb.mjs'),
    path.resolve(ROOT, '../../.skills/storybook-studio/scripts/sb.mjs'),
    path.resolve(ROOT, '../plugins/storybook-studio/skills/storybook-studio/scripts/sb.mjs')
  );
  // 再向上找几层（workbench 外面套了目录的情况）
  let dir = path.resolve(ROOT, '..');
  for (let i = 0; i < 4; i++) {
    candidates.push(
      path.join(dir, 'skills', 'storybook-studio', 'scripts', 'sb.mjs'),
      path.join(dir, 'storybook-studio', 'scripts', 'sb.mjs'),
      path.join(dir, '.skills', 'storybook-studio', 'scripts', 'sb.mjs')
    );
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  for (const c of candidates) {
    try {
      if (fs.existsSync(c)) return c;
    } catch {
      /* ignore */
    }
  }
  // 兜底：扫 plugins/*/skills/*/scripts/sb.mjs
  try {
    const pdir = path.resolve(ROOT, '../plugins');
    for (const p of fs.readdirSync(pdir)) {
      const sdir = path.join(pdir, p, 'skills');
      if (!fs.existsSync(sdir)) continue;
      for (const s of fs.readdirSync(sdir)) {
        const c = path.join(sdir, s, 'scripts', 'sb.mjs');
        if (fs.existsSync(c)) return c;
      }
    }
  } catch {
    /* ignore */
  }
  return null;
}

const CLI = resolveCli();

function stripAnsi(s) {
  return String(s == null ? '' : s).replace(/\u001b\[[0-9;]*m/g, '');
}

/** 从可能夹杂日志的 stdout 里抠出第一个 JSON 对象。 */
function parseJsonLoose(text) {
  const s = stripAnsi(text);
  const start = s.indexOf('{');
  if (start < 0) return null;
  const end = s.lastIndexOf('}');
  if (end <= start) return null;
  try {
    return JSON.parse(s.slice(start, end + 1));
  } catch {
    return null;
  }
}

function runCli(args, opts = {}) {
  return new Promise((resolve) => {
    if (!CLI) {
      resolve({ code: 127, stdout: '', stderr: '未找到 sb.mjs（请设置 SB_CLI 环境变量指向 scripts/sb.mjs）' });
      return;
    }
    const child = spawn(process.execPath, [CLI, ...args], {
      cwd: opts.cwd || ROOT,
      env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' }
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d.toString(); });
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* ignore */ } }, opts.timeout || 180000);
    child.on('close', (code) => { clearTimeout(timer); resolve({ code: code == null ? -1 : code, stdout, stderr }); });
    child.on('error', (e) => { clearTimeout(timer); resolve({ code: -1, stdout, stderr: String(e.message) }); });
  });
}


/* ---------------- MCP client：写稿任务队列 ---------------- */
/*
 * 网页与助手走同一条路：网页点「AI 起草」→ 侧边车建 job → 助手接单写稿 →
 * sb_draft_submit 落盘 + 跑门禁 → 网页轮询到 done 自动刷新分镜。
 * 全程唔使用户在页面与助手之间复制粘贴。
 */
const MCP_PORT = Number(process.env.SB_MCP_PORT || 5179);
let mcpUrl = process.env.SB_MCP_URL || 'http://127.0.0.1:' + MCP_PORT + '/';
let mcpProc = null;
let mcpSeq = 0;
let mcpLastError = '';
let mcpState = { ok: false, endpoint: mcpUrl, mode: 'down', error: '未启动' };

async function mcpCall(method, params) {
  if (!mcpUrl) throw new Error('MCP 未配置');
  const res = await fetch(mcpUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++mcpSeq, method: method, params: params || {} })
  });
  if (!res.ok) throw new Error('MCP HTTP ' + res.status);
  const j = await res.json();
  if (j && j.error) throw new Error(j.error.message || 'MCP 错误');
  return j.result;
}

/** 调一个 MCP 工具，返回解析后的 JSON（工具报错的原话照传，不粉饰）。 */
async function mcpTool(name, args) {
  const r = await mcpCall('tools/call', { name: name, arguments: args || {} });
  const text = r && r.content && r.content[0] && r.content[0].text;
  let data = text;
  try { data = JSON.parse(text); } catch { /* 保留原文 */ }
  if (r && r.isError) {
    throw new Error(typeof data === 'string' ? data : JSON.stringify(data));
  }
  return data;
}

/** MCP server 是否已经可用（health 通了就算）。 */
async function waitMcpHealthy() {
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(mcpUrl + 'health');
      if (r.ok) return true;
    } catch { /* 未就绪 */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  return false;
}

/** 起一个 MCP server（默认自己拉起 sb.mjs serve --mcp --http），等它就绪。 */
async function startMcp() {
  if (!CLI) {
    mcpState = { ok: false, endpoint: '', mode: 'no-cli', error: '未找到 sb.mjs（设 SB_CLI）' };
    return;
  }
  // 已经有 MCP server 在跑（例如另一个 sidecar 或手工起的），直接用，别抢端口
  if (await waitMcpHealthy()) {
    mcpState = { ok: true, endpoint: mcpUrl, mode: 'external', error: '' };
    return;
  }
  if (!process.env.SB_MCP_URL) {
    mcpProc = spawn(process.execPath, [CLI, 'serve', '--mcp', '--http', String(MCP_PORT)], {
      cwd: ROOT,
      env: Object.assign({}, process.env, {
        SB_JOBS_DIR: JOBS_DIR,
        SB_PROJECTS_DIR: PROJECTS_DIR,
        FORCE_COLOR: '0',
        NO_COLOR: '1'
      }),
      stdio: ['ignore', 'ignore', 'pipe']
    });
    mcpProc.stderr.on('data', (d) => { process.stderr.write('[mcp] ' + d.toString()); });
    mcpProc.on('error', (e) => { mcpLastError = String(e.message || e); });
    mcpProc.on('exit', (code) => {
      // 只有「自己起的那个」挂掉才算故障；用外部 server 时唔好覆盖状态
      if (mcpState.mode === 'spawned') {
        mcpState = Object.assign({}, mcpState, { ok: false, mode: 'exited', error: 'MCP server 退出（code ' + code + '）' });
      }
    });
  }
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(mcpUrl + 'health');
      if (r.ok) {
        mcpState = { ok: true, endpoint: mcpUrl, mode: mcpProc ? 'spawned' : 'external', error: '' };
        return;
      }
    } catch { /* 还没起来 */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  mcpState = { ok: false, endpoint: mcpUrl, mode: 'down', error: mcpLastError || 'MCP server 6 秒内没就绪' };
}

/* ---------------- 写稿：年龄档 / 平台 API / 提示词 / 解析 ---------------- */

/** 建一个写稿 job（MCP 队列）：助手接单后交稿，页面自动刷新。 */
async function createDraftJob(opts) {
  const o = opts || {};
  const id = 'draft-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  const draft = {
    id: id, title: o.title || '', lang: o.lang || 'yue', age_band: o.ageBand || '5-6',
    page_count: o.pageCount || 12, chars_per_page: o.chars || 42,
    project: o.dir ? path.basename(o.dir) : '', dir: o.dir || '',
    brief: o.brief || '', createdAt: new Date().toISOString(), status: 'pending'
  };
  await fsp.mkdir(DRAFT_DIR, { recursive: true });
  await fsp.writeFile(path.join(DRAFT_DIR, id + '.json'), JSON.stringify(draft, null, 2), 'utf8');
  const band = await ageBandInfo(draft.age_band);
  const instruction = [
    '用 storybook-studio 技能给「' + draft.title + '」写 ' + draft.page_count + ' 页' + (draft.lang === 'zh' ? '国语' : '粤语') + '绘本：',
    draft.lang === 'zh' ? '简体中文' : '繁体 + 粤语口语用字（背住→孭住，吃→食，看→睇）',
    draft.age_band + ' 岁档，每页旁白 ≤' + draft.chars_per_page + ' 字，每句 ≤' + band.sentence + ' 字。',
    draft.brief ? '故事梗概（用户给的）：' + draft.brief : '',
    '项目目录：' + draft.dir,
    '待办 ID：' + id,
    '写好后把 pages.json 的 pages[] 写好，并跑 sb.mjs check。'
  ].filter(Boolean).join('\n');
  return { id: id, draft: draft, instruction: instruction };
}

// 年龄档建议（来自 CLI 的 spec --json，CLI 不可用时用兜底）
let ageBandCache = null;
async function ageBandInfo(id) {
  if (!ageBandCache) {
    ageBandCache = {};
    try {
      const r = await runCli(['spec', '--json'], { timeout: 30000 });
      const j = parseJsonLoose(r.stdout);
      ((j && j.meta && j.meta.ageBands) || []).forEach((b) => { ageBandCache[b.id] = b; });
    } catch { /* 下面用兜底 */ }
  }
  return ageBandCache[id] || ageBandCache['5-6'] || { id: id, sentence: 28, chars: 42, pages: [12, 16] };
}

/*
 * 浏览器没填 key 时，用服务端默认后端补齐：
 *   SB_LLM_BASE_URL / SB_LLM_API_KEY / SB_LLM_MODEL
 * 这样 key 唔经过浏览器、唔落 localStorage，只存在起 sidecar 的那台机。
 */
function withEnvProvider(p) {
  const provider = Object.assign({}, p || {});
  if (!provider.apiKey && process.env.SB_LLM_API_KEY) {
    provider.apiKey = process.env.SB_LLM_API_KEY;
    if (!provider.baseUrl) provider.baseUrl = process.env.SB_LLM_BASE_URL || '';
    if (!provider.model) provider.model = process.env.SB_LLM_MODEL || '';
    provider.mode = 'api';
    provider.source = 'env';
  }
  return provider;
}

// OpenAI 兼容的 /chat/completions
async function callProvider(provider, messages, timeoutSec) {
  const base = String(provider.baseUrl || '').trim().replace(/\/+$/, '');
  if (!base) throw new Error('没填 Base URL');
  if (!provider.model) throw new Error('没填模型名');
  const url = base.endsWith('/chat/completions') ? base : base + '/chat/completions';
  const headers = { 'Content-Type': 'application/json' };
  if (provider.apiKey) headers.Authorization = 'Bearer ' + provider.apiKey;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), (timeoutSec || 120) * 1000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      signal: ctrl.signal,
      headers: headers,
      body: JSON.stringify({
        model: provider.model,
        messages: messages,
        temperature: provider.temperature === undefined ? 0.8 : Number(provider.temperature),
        max_tokens: provider.maxTokens ? Number(provider.maxTokens) : 8000
      })
    });
    const text = await res.text();
    if (!res.ok) throw new Error('HTTP ' + res.status + '：' + text.slice(0, 300));
    let j;
    try { j = JSON.parse(text); } catch (e) { throw new Error('返回不是 JSON：' + text.slice(0, 200)); }
    const content = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
    if (!content) throw new Error('返回里没有 choices[0].message.content');
    return String(content);
  } finally {
    clearTimeout(timer);
  }
}

// 写稿提示词：规则取自 CLI 的规则表（简体字表 + 国语词对照），保证与门禁一致
async function buildDraftPrompt(title, lang, ageBand, pageCount, chars, brief) {
  let simp = [];
  let yue = [];
  try {
    const r = await runCli(['spec', 'wording', '--json'], { timeout: 30000 });
    const j = parseJsonLoose(r.stdout);
    if (j) { simp = j.simpOnly || []; yue = j.yueWords || []; }
  } catch { /* 规则拿不到就只写基础要求 */ }
  const isYue = lang !== 'zh';
  const lines = [
    '你是儿童有声绘本的写稿助手。产出一本给 ' + ageBand + ' 岁孩子的绘本。',
    '',
    '硬性要求：',
    '1. 页数：' + pageCount + ' 页，一页一件事。',
    '2. 每页旁白 ≤ ' + chars + ' 字，每句 ≤ ' + (await ageBandInfo(ageBand)).sentence + ' 字。',
    isYue
      ? '3. 用繁体中文，并且用粤语口语用字（唔/咗/嘅/佢/睇/食/咗/啲），不要国语书面词。'
      : '3. 用简体中文，口语化，不要书面语。',
    isYue && simp.length ? '4. 禁止出现这些简体字：' + simp.join('') : '',
    isYue && yue.length ? '5. 下列国语词要换成粤语词：' + yue.map((w) => w[0] + '→' + w[1]).join('、') : '',
    '',
    'visual 字段要求（给生图模型看的画面描述）：40-180 字，只写看得见的具体物，角色外貌逐字复述同一段，禁指代词（他/她/它/那只），禁抽象词。',
    '',
    '只输出 JSON，不要解释：',
    '{"pages":[{"n":1,"narration":"...","visual":"..."}]}',
    '',
    '主题：' + title,
    brief ? '' : '',
    brief ? '故事梗概（用户给的）：' + brief : ''
  ].filter(Boolean);
  const ask = brief
    ? '请按上面的故事梗概写 ' + pageCount + ' 页分镜（先给草稿，用户会修订）。'
    : '请写《' + title + '》的 ' + pageCount + ' 页分镜。';
  return [
    { role: 'system', content: lines.join(String.fromCharCode(10)) },
    { role: 'user', content: ask }
  ];
}

// 从模型输出里抠出分镜 JSON
function parsePagesFromText(text) {
  const s = String(text || '').trim().replace(/^```[a-zA-Z]*\s*/, '').replace(/```\s*$/, '');
  const i = s.indexOf('{'), j = s.lastIndexOf('}');
  if (i >= 0 && j > i) {
    try {
      const o = JSON.parse(s.slice(i, j + 1));
      if (Array.isArray(o.pages)) return o.pages;
      if (Array.isArray(o)) return o;
    } catch { /* 试数组 */ }
  }
  const a = s.indexOf('['), b = s.lastIndexOf(']');
  if (a >= 0 && b > a) {
    try { const arr = JSON.parse(s.slice(a, b + 1)); if (Array.isArray(arr)) return arr; } catch { /* 放弃 */ }
  }
  return null;
}

/* ---------------- spec（CLI 优先，mock 回落） ---------------- */

let specProbe = null;
const specCache = new Map();

function normalizeItem(it) {
  const o = { ...it };
  if (!o.name) o.name = o.title || o.id || '';
  if (!o.source) o.source = 'builtin';
  return o;
}

function normalizeSpec(json, fallbackMeta) {
  const groups = {};
  if (json && json.groups && typeof json.groups === 'object') {
    for (const [g, v] of Object.entries(json.groups)) {
      const items = Array.isArray(v) ? v : v && Array.isArray(v.items) ? v.items : [];
      groups[g] = { label: (v && v.label) || g, items: items.map(normalizeItem) };
    }
  } else if (json && typeof json === 'object') {
    for (const [g, v] of Object.entries(json)) {
      if (Array.isArray(v)) groups[g] = { label: g, items: v.map(normalizeItem) };
    }
  }
  return {
    version: (json && json.version) || 1,
    generatedFrom: (json && json.generatedFrom) || 'sb.mjs',
    groups,
    meta: { ...(fallbackMeta || {}), ...((json && json.meta) || {}) }
  };
}

async function readMock() {
  const raw = await fsp.readFile(MOCK_SPEC, 'utf8');
  return JSON.parse(raw);
}

async function probeCli() {
  if (specProbe) return specProbe;
  const caps = { path: CLI, specJson: false, checkJson: false, catalog: false };
  if (CLI) {
    let src = '';
    try {
      src = await fsp.readFile(CLI, 'utf8');
    } catch {
      src = '';
    }
    caps.catalog = false;   // 运行时探测，见下方 probeCatalogCli()
    const r = await runCli(['spec', 'all', '--json'], { timeout: 30000 });
    if (r.code === 0) {
      try {
        JSON.parse(stripAnsi(r.stdout));
        caps.specJson = true;
      } catch {
        caps.specJson = false;
      }
    }
    caps.catalog = await probeCatalogCli();
    // check --json：CLI 在有 FAIL 时退出码是 1，所以按 stdout 能否解析成 JSON 判定
    const probeProjects = await listProjects();
    if (probeProjects.length) {
      const rc = await runCli(['check', '--dir', probeProjects[0].dir, '--json'], { cwd: probeProjects[0].dir, timeout: 60000 });
      caps.checkJson = parseJsonLoose(rc.stdout) != null;
    } else {
      caps.checkJson = /function cmdCheck[\s\S]{0,20000}?o\.json/.test(src);
    }
  }
  specProbe = caps;
  return caps;
}

/** 探测 sb.mjs catalog 是否已接线（另一个 agent 在做，未落地时返回 false）。 */
async function probeCatalogCli() {
  if (!CLI) return false;
  const r = await runCli(['catalog', 'list', '--json'], { timeout: 30000 });
  if (r.code === 0) {
    try {
      JSON.parse(stripAnsi(r.stdout));
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

/** CLI 侧的全局选项目录目录（与 sb.mjs catalog 一致）。 */
function cliGlobalCatalogDir() {
  return path.join(os.homedir(), '.storybook-studio', 'catalog');
}

/**
 * 取生效清单：CLI 优先（spec --json 已经把 内置 + 全局 + 项目 合并好，
 * 带 source / overridable），CLI 不可用时回落到 mock/spec.json 并自己合并 catalog 目录。
 */
async function loadSpecFor(projectName) {
  const key = projectName || '';
  if (specCache.has(key)) return specCache.get(key);
  const caps = await probeCli();
  let spec = null;
  let source = 'mock';
  let mockMeta = {};
  try {
    const mock = await readMock();
    mockMeta = mock.meta || {};
  } catch {
    mockMeta = {};
  }
  if (caps.specJson) {
    const argv = ['spec', 'all', '--json'];
    const dir = projectName ? projectDir(projectName) : null;
    if (dir) argv.push('--dir', dir);
    const r = await runCli(argv, { timeout: 30000 });
    const j = parseJsonLoose(r.stdout);
    if (j) {
      spec = normalizeSpec(j, mockMeta);
      source = 'cli';
    }
  }
  if (!spec) {
    try {
      spec = normalizeSpec(await readMock(), mockMeta);
    } catch (e) {
      spec = { version: 1, groups: {}, meta: mockMeta };
    }
    source = 'mock';
  }
  // 生效清单只有一份实现：CLI 的 spec --json 返回的就是三层合并后的结果。
  // CLI 不可用时回落 mock/spec.json（此时没有 catalog 能力，目录功能会明确提示需要升级技能包）。
  const overlays = [];
  const result = { spec, source, overlays };
  specCache.set(key, result);
  return result;
}

function projectDir(name) {
  const clean = decodeURIComponent(String(name == null ? '' : name)).trim();
  if (!clean || clean === '.' || clean === '..') return null;
  if (/[\\/]/.test(clean)) return null;
  if (clean.includes('..')) return null;
  return path.join(PROJECTS_DIR, clean);
}

/** 生效清单 = 基础清单（CLI 或 mock）+ 全局 catalog + 项目 catalog。 */
async function effectiveSpec(projectName) {
  const base = await loadSpecFor(projectName);
  return { ...base.spec, source: base.source, overlays: base.overlays };
}

/* ---------------- 项目与产物 ---------------- */

async function listProjects() {
  let names = [];
  try {
    names = await fsp.readdir(PROJECTS_DIR);
  } catch {
    return [];
  }
  const out = [];
  for (const name of names) {
    const dir = path.join(PROJECTS_DIR, name);
    let st = null;
    try {
      st = await fsp.stat(dir);
    } catch {
      continue;
    }
    if (!st.isDirectory()) continue;
    const cfgPath = path.join(dir, 'pages.json');
    let cfg = null;
    try {
      cfg = JSON.parse(await fsp.readFile(cfgPath, 'utf8'));
    } catch {
      cfg = null;
    }
    let artifacts = 0;
    try {
      artifacts = (await fsp.readdir(dir)).filter((f) => /\.(png|mp3|srt|mp4|html)$/i.test(f)).length;
    } catch {
      artifacts = 0;
    }
    out.push({ name, dir, hasPages: !!cfg, title: (cfg && cfg.title) || name, lang: (cfg && cfg.lang) || '', pages: (cfg && cfg.pages || []).length, artifacts });
  }
  return out;
}

/** 找到真正含 pages.json 的任务目录（init 会按主题在 --out 下面建子目录）。 */
async function findJobDir(dir) {
  if (fs.existsSync(path.join(dir, 'pages.json'))) return dir;
  let names = [];
  try { names = await fsp.readdir(dir); } catch { return dir; }
  const hits = [];
  for (const n of names) {
    const p = path.join(dir, n);
    try {
      if ((await fsp.stat(p)).isDirectory() && fs.existsSync(path.join(p, 'pages.json'))) hits.push(p);
    } catch { /* 跳过 */ }
  }
  return hits.length === 1 ? hits[0] : dir;
}

/** 把 init 建出来的子目录内容提到项目目录本身，保证 <项目>/pages.json 存在。 */
async function flattenJobDir(dir) {
  const inner = await findJobDir(dir);
  if (inner === dir) return dir;
  const names = await fsp.readdir(inner);
  for (const n of names) {
    const from = path.join(inner, n);
    const to = path.join(dir, n);
    try {
      if (fs.existsSync(to)) await fsp.rm(to, { recursive: true, force: true });
      await fsp.rename(from, to);
    } catch { /* 提不动就留着 */ }
  }
  try { await fsp.rm(inner, { recursive: true, force: true }); } catch { /* ignore */ }
  return dir;
}

async function readPages(dir) {
  const p = path.join(dir, 'pages.json');
  const raw = await fsp.readFile(p, 'utf8');
  return JSON.parse(raw);
}

async function writePages(dir, cfg) {
  await fsp.mkdir(dir, { recursive: true });
  const p = path.join(dir, 'pages.json');
  const tmp = p + '.tmp';
  await fsp.writeFile(tmp, JSON.stringify(cfg, null, 2) + '\n', 'utf8');
  await fsp.rename(tmp, p);
  return p;
}

/* ---------------- 门禁 ---------------- */

async function runCheck(dir) {
  const caps = await probeCli();
  if (caps.checkJson && CLI) {
    const r = await runCli(['check', '--dir', dir, '--json'], { cwd: dir, timeout: 60000 });
    const j = parseJsonLoose(r.stdout);
    if (j && Array.isArray(j.problems)) {
      const problems = j.problems;
      return {
        source: 'cli',
        exitCode: r.code,
        pass: !!j.pass,
        problems: problems.map((p) => ({
          sev: p.sev === 'FAIL' ? 'FAIL' : 'WARN',
          cat: p.cat || 'manifest',
          msg: p.msg || '',
          page: parsePageFromMsg(p.msg)
        })),
        raw: j
      };
    }
  }
  // mock 回落：用 sidecar 侧的规则镜像跑一遍
  let cfg = null;
  try {
    cfg = await readPages(dir);
  } catch {
    cfg = null;
  }
  const base = await loadSpecFor(null);
  const ageBands = (base.spec.meta && base.spec.meta.ageBands) || [];
  const report = mockCheck(cfg || {}, {
    ageBands,
    // mockCheck 是同步的，这里必须给同步判断（artifactExists 是 async，不能直接用）
    exists: (name) => {
      try {
        return fs.existsSync(path.join(dir, name));
      } catch {
        return false;
      }
    }
  });
  return { source: 'mock', pass: report.pass, problems: report.problems, raw: report };
}

function parsePageFromMsg(msg) {
  const s = String(msg || '');
  let m = s.match(/^\s*(\d{1,2})\s/);   // CLI 风格：「01 缺画面 01.png」
  if (m) return Number(m[1]);
  m = s.match(/第\s*(\d{1,2})\s*页/);    // 前端口径：「第 3 页 …」
  if (m) return Number(m[1]);
  return undefined;
}

/* ---------------- HTTP 工具 ---------------- */

function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET,PUT,POST,OPTIONS',
    'Access-Control-Allow-Private-Network': 'true'
  });
  res.end(body);
}

function sendError(res, code, message, extra) {
  sendJson(res, code, { error: message, ...(extra || {}) });
}

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch (e) {
    throw new Error('请求体不是合法 JSON：' + e.message);
  }
}

/* ---------------- 静态资源（构建版前端） ---------------- */

const STATIC_TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4', '.txt': 'text/plain; charset=utf-8', '.map': 'application/json; charset=utf-8'
};

/**
 * 伺服构建好的前端（dist/）。
 * 目的：用户只需要起一个进程、一个网址（127.0.0.1:5178），唔使另外开 vite。
 * @returns {Promise<boolean>} 有没有送出内容
 */
async function serveStatic(res, p) {
  const DIST = path.join(ROOT, 'dist');
  if (!fs.existsSync(DIST)) return false;
  const rel = p.replace(/^\/app\/?/, '/').replace(/^\/+/, '');
  let file = path.join(DIST, rel || 'index.html');
  if (!file.startsWith(DIST)) return false;
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    // SPA 回退：未知路径一律回 index.html（前端路由自己处理）
    file = path.join(DIST, 'index.html');
    if (!fs.existsSync(file)) return false;
  }
  const type = STATIC_TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const body = await fsp.readFile(file);
  const isHtml = type.indexOf('text/html') === 0;
  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': body.length,
    'Cache-Control': isHtml ? 'no-cache' : 'public, max-age=86400'
  });
  res.end(body);
  return true;
}

/* ---------------- 路由 ---------------- */

async function handle(req, res) {
  const url = new URL(req.url, 'http://127.0.0.1');
  let p = decodeURIComponent(url.pathname);
  if (p.startsWith('/api/')) p = p.slice(4);
  if (p === '/api') p = '/';

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Allow-Methods': 'GET,PUT,POST,OPTIONS',
      // Chrome 的 Private Network Access：公网 https 页面访问本机 127.0.0.1 时必须带这个头
      'Access-Control-Allow-Private-Network': 'true'
    });
    res.end();
    return;
  }

  /* 根路径：这是后端，前端在 5173 —— 给人指路，别让人以为坏咗 */
  if (p === '/' && req.method === 'GET' && !fs.existsSync(path.join(ROOT, 'dist', 'index.html'))) {
    sendJson(res, 200, {
      ok: true,
      service: 'storybook-workbench-sidecar',
      message: '这是后端（sidecar）。工作台网页请开 http://' + HOST + ':' + (process.env.SB_WEB_PORT || '5173'),
      endpoints: {
        health: '/health',
        projects: '/projects',
        jobs: '/jobs',
        write: '/project/:dir/write',
        drafts: '/project/:dir/drafts',
        pages: '/project/:dir/pages.json',
        check: '/project/:dir/check',
        run: '/project/:dir/run'
      }
    });
    return;
  }

  /* 健康检查 */
  if (p === '/health' && req.method === 'GET') {
    const caps = await probeCli();
    const base = await loadSpecFor(null);
    let checkSource = 'mock';
    if (caps.checkJson) checkSource = 'cli';
    sendJson(res, 200, {
      ok: true,
      service: 'storybook-workbench-sidecar',
      version: '0.1.0',
      cli: caps,
      specSource: base.source,
      checkSource,
      catalogSource: caps.catalog ? 'cli' : 'cli-missing-catalog',
      rulesSource: rulesSource,
      mockSpec: MOCK_SPEC,
      mockSpecExists: fs.existsSync(MOCK_SPEC),
      projectsDir: PROJECTS_DIR,
      catalogDir: CATALOG_DIR,
      whitelist: Array.from(WHITELIST),
      mcp: mcpState,
      llm: {
        configured: !!process.env.SB_LLM_API_KEY,
        baseUrl: process.env.SB_LLM_BASE_URL || null,
        model: process.env.SB_LLM_MODEL || null,
        note: '浏览器没填 key 时，写稿通道自动走这个服务端默认后端'
      }
    });
    return;
  }

  /* 页面活动心跳：POST 记一次心跳（页面每 30 秒一次），GET 查是否活跃 */
  if (p === '/activity' && (req.method === 'GET' || req.method === 'POST')) {
    if (req.method === 'POST') lastActivity = Date.now();
    sendJson(res, 200, {
      ok: true,
      active: Date.now() - lastActivity < ACTIVITY_WINDOW_MS,
      lastActivity: lastActivity,
      windowMs: ACTIVITY_WINDOW_MS
    });
    return;
  }

  /* 写稿任务队列（MCP） */
  if (p === '/jobs' && req.method === 'GET') {
    if (!mcpState.ok) {
      sendJson(res, 200, { ok: false, jobs: [], mcp: mcpState });
      return;
    }
    try {
      const r = await mcpTool('sb_draft_jobs', {});
      sendJson(res, 200, { ok: true, jobs: r.jobs || [], jobsDir: JOBS_DIR, projectsDir: PROJECTS_DIR, mcp: mcpState });
    } catch (e) {
      sendJson(res, 200, { ok: false, jobs: [], error: String(e.message || e), mcp: mcpState });
    }
    return;
  }

  const jobCancel = /^\/jobs\/([^/]+)\/cancel$/.exec(p);
  if (jobCancel && req.method === 'POST') {
    if (!mcpState.ok) {
      sendJson(res, 200, { ok: false, error: 'MCP 队列不可用：' + mcpState.error });
      return;
    }
    try {
      const r = await mcpTool('sb_draft_fail', {
        job_id: decodeURIComponent(jobCancel[1]),
        error: '用户取消'
      });
      sendJson(res, 200, { ok: true, job: r.job });
    } catch (e) {
      sendJson(res, 200, { ok: false, error: String(e.message || e) });
    }
    return;
  }

  const jobMatch = /^\/jobs\/([^/]+)$/.exec(p);
  if (jobMatch && req.method === 'GET') {
    if (!mcpState.ok) {
      sendJson(res, 200, { ok: false, job: null, mcp: mcpState });
      return;
    }
    try {
      const r = await mcpTool('sb_draft_jobs', { job_id: decodeURIComponent(jobMatch[1]) });
      sendJson(res, 200, { ok: true, job: r.job || null, mcp: mcpState });
    } catch (e) {
      sendJson(res, 200, { ok: false, job: null, error: String(e.message || e), mcp: mcpState });
    }
    return;
  }

  /* 选项清单 */
  if (p === '/spec' && req.method === 'GET') {
    const what = url.searchParams.get('what') || 'all';
    const project = url.searchParams.get('project') || '';
    try {
      const spec = await effectiveSpec(project);
      if (what === 'wording') {
        sendJson(res, 200, {
          what,
          source: rulesSource,
          simpOnly: Array.from(new Set(SIMP_ONLY.split(''))),
          yueWords: YUE_WORDS,
          note: '规则表来自 sb.mjs（spec wording --json）；CLI check 才是权威判定'
        });
        return;
      }
      if (what !== 'all' && spec.groups[what]) {
        sendJson(res, 200, {
          version: spec.version,
          generatedFrom: spec.generatedFrom,
          source: spec.source,
          groups: { [what]: spec.groups[what] },
          meta: spec.meta,
          overlays: spec.overlays
        });
        return;
      }
      sendJson(res, 200, { ...spec, what });
    } catch (e) {
      sendError(res, 500, '读取选项目录失败：' + e.message);
    }
    return;
  }

  /* 项目列表 */
  if (p === '/projects' && req.method === 'GET') {
    sendJson(res, 200, { projects: await listProjects(), projectsDir: PROJECTS_DIR });
    return;
  }

  /* 新建项目（走 CLI init；CLI 不可用时直接写 pages.json） */
  if (p === '/projects' && req.method === 'POST') {
    let body;
    try {
      body = await readBody(req);
    } catch (e) {
      sendError(res, 400, e.message);
      return;
    }
    const name = String(body.name || '').trim();
    if (!name) {
      sendError(res, 400, '缺少项目名');
      return;
    }
    const dir = projectDir(name);
    if (!dir) {
      sendError(res, 400, '项目名非法（只允许目录名，不允许路径分隔符）');
      return;
    }
    const caps = await probeCli();
    if (caps.specJson || CLI) {
      const args = ['init', '--theme', String(body.title || name), '--out', dir];
      if (body.lang) args.push('--lang', String(body.lang));
      if (body.age) args.push('--age', String(body.age));
      if (body.aspect) args.push('--aspect', String(body.aspect));
      if (body.res) args.push('--res', String(body.res));
      if (body.style) args.push('--style', String(body.style));
      const r = await runCli(args, { timeout: 60000 });
      if (r.code === 0) {
        // init 会按主题名在 --out 下面建子目录；项目目录本身要含 pages.json，所以把内容提上来
        const flat = await flattenJobDir(dir);
        sendJson(res, 200, { ok: true, source: 'cli', dir: flat, log: stripAnsi(r.stdout + r.stderr) });
        return;
      }
      if (!/unknown|未知|usage|用法/i.test(r.stdout + r.stderr)) {
        sendError(res, 500, 'sb.mjs init 失败（原文透传）：\n' + stripAnsi(r.stdout + r.stderr));
        return;
      }
    }
    // 回落：直接写一份 pages.json
    const cfg = {
      title: String(body.title || name),
      lang: body.lang || 'yue',
      style: body.style || 'kidsbook',
      mood: 'gentle',
      aspect: body.aspect || 'horizontal',
      resolution: body.res || '720p',
      age_band: body.age || '5-6',
      page_count: body.pages != null ? Number(body.pages) : null,
      chars_per_page: body.chars != null ? Number(body.chars) : null,
      voices: { '旁白': { voice: 'zh-HK-HiuMaanNeural', rate: '-10%', pitch: '+0Hz' } },
      characters: [],
      pages: []
    };
    await writePages(dir, cfg);
    sendJson(res, 200, { ok: true, source: 'sidecar-fallback', dir });
    return;
  }

  /* 背景音乐试听：直接送技能包里的内置曲目（原始 96k 文件） */
  const bgmMatch = /^\/bgm\/([a-z0-9_-]+)\.mp3$/i.exec(p);
  if (bgmMatch && req.method === 'GET') {
    if (!CLI) {
      sendError(res, 503, '未找到 sb.mjs，无法提供内置曲目');
      return;
    }
    const bgmFile = path.join(path.dirname(CLI), 'bgm', bgmMatch[1] + '.mp3');
    if (!fs.existsSync(bgmFile)) {
      sendError(res, 404, '内置曲目不存在：' + bgmMatch[1]);
      return;
    }
    const buf = fs.readFileSync(bgmFile);
    res.writeHead(200, {
      'Content-Type': 'audio/mpeg',
      'Content-Length': buf.length,
      'Cache-Control': 'public, max-age=86400'
    });
    res.end(buf);
    return;
  }

  /* 项目路由：/project/:dir/... */
  const m = /^\/project\/([^/]+)(?:\/(.*))?$/.exec(p);
  if (m) {
    const name = m[1];
    const rest = m[2] || '';
    const dir = projectDir(name);
    if (!dir) {
      sendError(res, 400, '项目名非法');
      return;
    }

    /* pages.json 读取 */
    if (rest === 'pages.json' && req.method === 'GET') {
      try {
        const cfg = await readPages(dir);
        sendJson(res, 200, { ...cfg, __dir: dir });
      } catch (e) {
        sendError(res, 404, '读不到 pages.json：' + e.message, { dir });
      }
      return;
    }

    /* pages.json 写入 */
    if (rest === 'pages.json' && req.method === 'PUT') {
      let body;
      try {
        body = await readBody(req);
      } catch (e) {
        sendError(res, 400, e.message);
        return;
      }
      if (!body || typeof body !== 'object' || !Array.isArray(body.pages)) {
        sendError(res, 400, 'pages.json 必须含 pages[] 数组');
        return;
      }
      await writePages(dir, body);
      sendJson(res, 200, { ok: true, dir, savedAt: new Date().toISOString() });
      return;
    }

    /* 产物清单（一次拿全，避免前端逐个探测产生 404 噪音） */
    if (rest === 'artifacts' && req.method === 'GET') {
      const files = await fsp.readdir(dir).catch(() => []);
      const out = { images: [], audio: [], video: [], html: [], srt: [], prompts: [], files: files.sort() };
      for (const name of files) {
        // 出图后端可能落 .png / .jpg / .jpeg / .webp（sb.mjs images 与门禁都认这几种）
        if (/^\d{2}\.(png|jpe?g|webp)$/i.test(name)) out.images.push(name);
        else if (/^\d{2}\.(mp3|wav|m4a)$/i.test(name)) out.audio.push(name);
        else if (/\.mp4$/i.test(name)) out.video.push(name);
        else if (/\.html$/i.test(name)) out.html.push(name);
        else if (/\.srt$/i.test(name)) out.srt.push(name);
      }
      try {
        out.prompts = (await fsp.readdir(path.join(dir, 'prompts'))).sort();
      } catch {
        out.prompts = [];
      }
      sendJson(res, 200, out);
      return;
    }

    /* 门禁报告 */
    if (rest === 'check' && req.method === 'GET') {
      try {
        const report = await runCheck(dir);
        sendJson(res, 200, report);
      } catch (e) {
        sendError(res, 500, '门禁失败：' + e.message);
      }
      return;
    }

    /* 产物读取 */
    if (rest.startsWith('artifact/') && (req.method === 'GET' || req.method === 'HEAD')) {
      const rel = rest.slice('artifact/'.length);
      const target = path.resolve(dir, rel);
      if (target !== dir && !target.startsWith(dir + path.sep)) {
        sendError(res, 400, '产物路径越界');
        return;
      }
      let st = null;
      try {
        st = await fsp.stat(target);
      } catch {
        sendError(res, 404, '产物不存在：' + rel);
        return;
      }
      const type = MIME[path.extname(target).toLowerCase()] || 'application/octet-stream';
      res.writeHead(200, {
        'Content-Type': type,
        'Content-Length': st.size,
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*'
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      fs.createReadStream(target).pipe(res);
      return;
    }

    /* 跑白名单子命令（SSE 进度流） */
    if (rest === 'run' && req.method === 'POST') {
      let body;
      try {
        body = await readBody(req);
      } catch (e) {
        sendError(res, 400, e.message);
        return;
      }
      const cmd = String(body.cmd || '');
      if (!WHITELIST.has(cmd)) {
        sendError(res, 400, '子命令「' + cmd + '」不在白名单内（允许：' + Array.from(WHITELIST).join('/') + '）');
        return;
      }
      let args = Array.isArray(body.args) ? body.args.map((x) => String(x)) : [];
      if (cmd === 'images' && body.allowImagesCmd !== true) {
        sendError(res, 400, 'images 需要出图后端命令模板：确认后带 allowImagesCmd=true 重试');
        return;
      }
      if (cmd === 'init') {
        args = args.filter((a, i) => a !== '--out' && a !== '--dir' && args[i - 1] !== '--out' && args[i - 1] !== '--dir');
        args.push('--out', dir);
      } else if (DIR_SCOPED.has(cmd)) {
        args = args.filter((a, i) => a !== '--dir' && args[i - 1] !== '--dir');
        args.push('--dir', dir);
      }
      if (!CLI) {
        sendError(res, 503, '未找到 sb.mjs，无法执行 ' + cmd + '（设置 SB_CLI 环境变量）');
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no',
        'Access-Control-Allow-Origin': '*'
      });
      const send = (event, data) => {
        res.write('event: ' + event + '\n');
        res.write('data: ' + JSON.stringify(data) + '\n\n');
      };
      send('start', { cmd, args, dir });
      const child = spawn(process.execPath, [CLI, cmd, ...args], {
        cwd: dir,
        env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' }
      });
      child.stdout.on('data', (d) => send('stdout', { chunk: stripAnsi(d.toString()) }));
      child.stderr.on('data', (d) => send('stderr', { chunk: stripAnsi(d.toString()) }));
      child.on('error', (e) => {
        send('stderr', { chunk: String(e.message) });
        send('exit', { code: -1 });
        res.end();
      });
      child.on('close', (code) => {
        send('exit', { code: code == null ? -1 : code });
        res.end();
      });
      return;
    }

/** 把用户原文写进临时文件，交给 CLI 去解析（格式以用户写的为准）。 */
async function writeCatalogTmp(text, name) {
  await fsp.mkdir(TMP_DIR, { recursive: true });
  const base = String(name || 'import').replace(/[^\w.\-一-龥]/g, '_');
  const looksJson = String(text || '').trim().startsWith('{');
  const file = path.join(TMP_DIR, base + (looksJson ? '.json' : '.txt'));
  await fsp.writeFile(file, String(text || ''), 'utf8');
  return file;
}

/** CLI 的 changes → 前端要的 added / overridden。 */
function changesToLists(changes) {
  const added = [];
  const overridden = [];
  const removed = [];
  for (const c of changes || []) {
    const key = c.group + '/' + c.id;
    if (c.op === 'add') added.push(key);
    else if (c.op === 'remove') removed.push(key);
    else overridden.push(key);
  }
  return { added, overridden, removed };
}

    /* 选项目录预检 */
    if (rest === 'catalog/validate' && req.method === 'POST') {
      let body;
      try {
        body = await readBody(req);
      } catch (e) {
        sendError(res, 400, e.message);
        return;
      }
      const scope = body.scope === 'global' ? 'global' : 'project';
      const caps = await probeCli();
      if (caps.catalog) {
        const tmp = await writeCatalogTmp(body.text, body.name);
        const argv = ['catalog', 'validate', '--json', '--file', tmp, '--scope', scope];
        if (scope === 'project') argv.push('--dir', dir);
        const r = await runCli(argv, { cwd: dir, timeout: 60000 });
        const j = parseJsonLoose(r.stdout);
        if (j) {
          const lists = changesToLists(j.changes);
          sendJson(res, 200, {
            ok: !!j.ok,
            source: 'cli',
            format: j.format || null,
            problems: j.problems || [],
            summary: j.summary || null,
            added: lists.added,
            overridden: lists.overridden,
            removed: lists.removed
          });
          return;
        }
      }
      // CLI 不支持 catalog：明确提示，不在这里维护第二套预检实现
      sendJson(res, 501, {
        ok: false,
        source: 'cli-missing-catalog',
        problems: [{ code: 'E-CAT-NO-CLI', level: 'error', msg: '当前技能包的 sb.mjs 不支持 catalog 子命令，请升级 storybook-studio 技能包后重试' }]
      });
      return;
    }

    /* 选项目录导入 */
    if (rest === 'catalog/import' && req.method === 'POST') {
      let body;
      try {
        body = await readBody(req);
      } catch (e) {
        sendError(res, 400, e.message);
        return;
      }
      const scope = body.scope === 'global' ? 'global' : 'project';
      const caps = await probeCli();

      // CLI 优先：sb.mjs catalog 负责预检、写盘与合并
      if (caps.catalog) {
        const tmp = await writeCatalogTmp(body.text, body.name);
        const argv = ['catalog', 'import', '--json', '--file', tmp, '--scope', scope];
        if (scope === 'project') argv.push('--dir', dir);
        const r = await runCli(argv, { cwd: dir, timeout: 60000 });
        const j = parseJsonLoose(r.stdout);
        if (j) {
          specCache.clear();
          const lists = changesToLists(j.changes);
          sendJson(res, 200, {
            ok: !!j.ok,
            source: 'cli',
            scope,
            problems: j.problems || [],
            summary: j.summary || null,
            added: lists.added,
            overridden: lists.overridden,
            removed: lists.removed,
            imported: !!j.ok,
            log: stripAnsi(r.stdout).trim()
          });
          return;
        }
        // CLI 没给出 JSON：原文透传，不静默回落
        sendJson(res, 200, {
          ok: false,
          source: 'cli',
          scope,
          problems: [{ code: 'E-CAT-CLI', level: 'error', msg: stripAnsi(r.stdout + r.stderr).trim() }],
          imported: false
        });
        return;
      }

      // CLI 不支持 catalog：明确提示，不在这里维护第二套写入实现
      sendJson(res, 501, {
        ok: false,
        source: 'cli-missing-catalog',
        scope,
        imported: false,
        problems: [{ code: 'E-CAT-NO-CLI', level: 'error', msg: '当前技能包的 sb.mjs 不支持 catalog 子命令，请升级 storybook-studio 技能包后重试' }]
      });
      return;
    }

    /* 参数模板与批量生产 */
    if (rest === 'templates' && req.method === 'GET') {
      const r = await runCli(['template', 'list', '--json'], { timeout: 30000 });
      const j = parseJsonLoose(r.stdout);
      sendJson(res, 200, j || { ok: false, templates: [], error: stripAnsi(r.stdout + r.stderr).trim() });
      return;
    }
    if (rest === 'templates/save' && req.method === 'POST') {
      const body = await readBody(req);
      const name = String(body.name || '').trim();
      if (!name) { sendError(res, 400, '模板名不能为空'); return; }
      const args = ['template', 'save', '--name', name, '--dir', dir];
      if (body.scope === 'project') args.push('--scope', 'project');
      const r = await runCli(args, { timeout: 30000 });
      sendJson(res, r.code === 0 ? 200 : 400, {
        ok: r.code === 0,
        log: stripAnsi(r.stdout + r.stderr).trim()
      });
      return;
    }
    if (rest === 'templates/apply' && req.method === 'POST') {
      const body = await readBody(req);
      const name = String(body.name || '').trim();
      if (!name) { sendError(res, 400, '模板名不能为空'); return; }
      const r = await runCli(['template', 'apply', '--name', name, '--dir', dir], { timeout: 30000 });
      sendJson(res, r.code === 0 ? 200 : 400, {
        ok: r.code === 0,
        log: stripAnsi(r.stdout + r.stderr).trim()
      });
      return;
    }
    if (rest === 'batch' && req.method === 'POST') {
      const body = await readBody(req);
      const plan = body.plan && typeof body.plan === 'object' ? body.plan : null;
      if (!plan || !Array.isArray(plan.projects) || !plan.projects.length) {
        sendError(res, 400, '批量计划里要有 projects[]（每项至少给 title）');
        return;
      }
      const tmp = path.join(TMP_DIR, 'plan-' + Date.now() + '.json');
      await fsp.writeFile(tmp, JSON.stringify(plan, null, 2), 'utf8');
      const r = await runCli(['batch', '--plan', tmp, '--out', PROJECTS_DIR, '--json'], { timeout: 600000 });
      const j = parseJsonLoose(r.stdout);
      sendJson(res, 200, j || { ok: false, results: [], error: stripAnsi(r.stdout + r.stderr).trim() });
      return;
    }

    /*
     * 分镜页「写稿」：用户填一行提示词 → 出一稿（默认 4-5 页）→ 用户在表格里修订。
     * mode=draft  重新起稿（替换全部分镜）
     * mode=append 接着现有页往后写
     * 有可用 LLM（浏览器填的 key 或服务端默认后端）就直接写；
     * 没有就退回 MCP 队列（助手接单），页面会显示「已入队」。
     */
    if (rest === 'write' && req.method === 'POST') {
      let body = {};
      try {
        body = await readBody(req);
      } catch {
        body = {};
      }
      const brief = String(body.prompt || body.brief || '').trim();
      if (!brief) {
        sendJson(res, 400, '先写一句你想讲嘅故事（提示词）');
        return;
      }
      const lang = body.lang === 'zh' ? 'zh' : 'yue';
      const ageBand = String(body.age_band || '5-6');
      const bandInfo = await ageBandInfo(ageBand);
      const pageCount = Math.max(1, Math.min(40, Number(body.pages) || 4));
      const chars = Number(body.chars_per_page) || bandInfo.chars;
      const writeMode = body.mode === 'append' ? 'append' : 'draft';
      const title = String(body.title || '').trim() || brief.slice(0, 12);
      const provider = withEnvProvider(body.provider);

      if (!provider.apiKey) {
        // 冇可用 LLM：入队，等助手接单（页面会轮询 job）
        const job = await createDraftJob({
          title: title, dir: dir, lang: lang, ageBand: ageBand,
          pageCount: pageCount, chars: chars, brief: brief
        });
        sendJson(res, 200, {
          ok: true, mode: 'queue', id: job.id, job: job.draft, instruction: job.instruction,
          note: '冇可用嘅写稿后端，已入队等助手接单。'
        });
        return;
      }

      /*
       * 最多试 3 次：把门禁里 story/wording/visual 的问题回喂给模型重写
       * （缺画面/缺配音那类 FAIL 与写稿无关，不重试）
       */
      const MAX_TRY = 3;
      let fresh = [];
      let problems = [];
      let gate = { pass: false, problems: [] };
      let lastRaw = '';
      for (let attempt = 0; attempt < MAX_TRY; attempt++) {
        let content;
        try {
          const prompt = await buildDraftPrompt(title, lang, ageBand, pageCount, chars, brief);
          if (problems.length) {
            prompt[1].content +=
              '\n\n上次输出的问题，请全部修正后重新输出完整 JSON：\n' +
              problems.map((p) => '- ' + p.msg).join('\n');
          }
          content = await callProvider(provider, prompt, Number(provider.timeoutSec) || 240);
        } catch (e) {
          sendJson(res, 200, { ok: false, mode: 'api', error: String(e.message || e) });
          return;
        }
        const parsed = parsePagesFromText(content);
        if (!parsed || !parsed.length) {
          lastRaw = String(content).slice(0, 600);
          problems = [{ sev: 'FAIL', cat: 'story', msg: '输出不是可解析的分镜 JSON' }];
          continue;
        }
        fresh = parsed.map((p, i) => ({
          n: Number(p.n || i + 1),
          narration: String(p.narration || ''),
          visual: String(p.visual || '')
        }));
        let cfg = {};
        try { cfg = await readPages(dir); } catch { cfg = {}; }
        const old = writeMode === 'append' && Array.isArray(cfg.pages) ? cfg.pages : [];
        const merged = old.concat(fresh).map((p, i) => ({ n: i + 1, narration: p.narration || '', visual: p.visual || '' }));
        cfg.pages = merged;
        if (!cfg.title) cfg.title = title;
        if (!cfg.lang) cfg.lang = lang;
        if (!cfg.age_band) cfg.age_band = ageBand;
        if (!cfg.style) cfg.style = 'kidsbook';
        if (!cfg.aspect) cfg.aspect = 'horizontal';
        await writePages(dir, cfg);
        gate = await runCheck(dir);
        const all = gate.problems || [];
        problems = all.filter((p) => p.sev === 'FAIL' && (p.cat === 'story' || p.cat === 'wording' || p.cat === 'visual'));
        if (!problems.length) break;
      }
      const allProblems = gate.problems || [];
      if (!fresh.length) {
        sendJson(res, 200, { ok: false, mode: 'api', error: '模型没给出可解析的分镜 JSON', raw: lastRaw });
        return;
      }
      sendJson(res, 200, {
        ok: true, mode: 'api', pages: fresh.length, dir: dir,
        gate: {
          pass: !!gate.pass,
          fail: allProblems.filter((p) => p.sev === 'FAIL').length,
          warn: allProblems.filter((p) => p.sev === 'WARN').length,
          problems: allProblems.slice(0, 20)
        },
        retried: problems.length ? '写稿规则未过，已按门禁提示重写（仍有问题请手动改）' : null,
        note: writeMode === 'append' ? '已接着现有页写' : '已起稿（替换全部分镜）'
      });
      return;
    }

    /* 写稿通道：默认 MCode 助手（生成待办 + 可复制指令），也可填平台 API 直接起草 */
    if ((rest === 'chat' || rest === 'drafts') && req.method === 'POST') {
      let body = {};
      try {
        body = await readBody(req);
      } catch {
        body = {};
      }
      const title = String(body.title || '').trim();
      if (!title) { sendError(res, 400, '要写稿得先给个主题'); return; }
      const lang = body.lang === 'zh' ? 'zh' : 'yue';
      const ageBand = String(body.age_band || '5-6');
      const bandInfo = await ageBandInfo(ageBand);
      const pageCount = Number(body.page_count) || bandInfo.pages[0];
      const chars = Number(body.chars_per_page) || bandInfo.chars;
      const provider = withEnvProvider(body.provider);
      // 选了「平台 API」但没填 key/baseUrl（浏览器留空 + 无服务端后端）→ 走 MCP 队列，别直接报错
      const mode = (provider.mode === 'api' && (provider.apiKey || provider.baseUrl)) ? 'api' : 'mcode';

      if (mode === 'api') {
        // 平台 API：OpenAI 兼容的 /chat/completions
        let content;
        try {
          // 注意：buildDraftPrompt 是 async，必须 await —— 否则 messages 会以 Promise 传下去
          // （JSON.stringify(Promise) → {}，后端报「messages: invalid type: map」）
          const prompt = await buildDraftPrompt(title, lang, ageBand, pageCount, chars);
          content = await callProvider(provider, prompt, Number(provider.timeoutSec) || 180);
        } catch (e) {
          sendJson(res, 200, { ok: false, mode: 'api', error: String(e.message || e) });
          return;
        }
        const pages = parsePagesFromText(content);
        if (!pages || !pages.length) {
          sendJson(res, 200, { ok: false, mode: 'api', error: '模型没给出可解析的分镜 JSON', raw: String(content).slice(0, 600) });
          return;
        }
        const cfg = await readPages(dir);
        cfg.pages = pages.map((p, i) => ({
          n: Number(p.n || i + 1),
          narration: String(p.narration || ''),
          visual: String(p.visual || '')
        }));
        await writePages(dir, cfg);
        sendJson(res, 200, { ok: true, mode: 'api', pages: cfg.pages.length, dir: dir, note: '已直接写进 pages.json' });
        return;
      }

      // MCode 助手：优先走 MCP 任务队列（助手接单 → 落盘 → 页面自动更新，唔使复制粘贴）
      const jobArgs = {
        title: title,
        dir: dir,
        lang: lang,
        age_band: ageBand,
        page_count: pageCount,
        chars_per_page: chars,
        project: path.basename(dir)
      };
      if (mcpState.ok) {
        try {
          const r = await mcpTool('sb_draft_create', jobArgs);
          sendJson(res, 200, {
            ok: true,
            mode: 'mcode',
            id: r.job.id,
            job: r.job,
            instruction: r.job.instruction,
            queue: 'mcp',
            note: '已入队：助手接单写稿后会直接落盘并自动跑门禁，页面会自动更新，唔使复制粘贴。'
          });
          return;
        } catch (e) {
          mcpLastError = String((e && e.message) || e);
        }
      }
      // 兜底：MCP 不可用时仍然给待办 + 可复制指令（原文照传 MCP 的错误）
      const id = 'draft-' + Date.now().toString(36);
      const draft = {
        id: id, title: title, lang: lang, age_band: ageBand,
        page_count: pageCount, chars_per_page: chars,
        project: path.basename(dir), dir: dir,
        createdAt: new Date().toISOString(), status: 'pending'
      };
      await fsp.mkdir(DRAFT_DIR, { recursive: true });
      await fsp.writeFile(path.join(DRAFT_DIR, id + '.json'), JSON.stringify(draft, null, 2), 'utf8');
      const instruction = [
        '用 storybook-studio 技能给「' + title + '」写 ' + pageCount + ' 页' + (lang === 'zh' ? '国语' : '粤语') + '绘本：',
        lang === 'zh' ? '简体中文' : '繁体 + 粤语口语用字（背住→孭住，吃→食，看→睇）',
        ageBand + ' 岁档，每页旁白 ≤' + chars + ' 字，每句 ≤' + bandInfo.sentence + ' 字。',
        '项目目录：' + dir,
        '待办 ID：' + id,
        '写好后把 pages.json 的 pages[] 写好，并跑 sb.mjs check。'
      ].join('\n');
      sendJson(res, 200, {
        ok: true,
        mode: 'mcode',
        id: id,
        draft: draft,
        instruction: instruction,
        queue: 'fallback',
        note: 'MCP 队列不可用（' + (mcpState.error || mcpLastError || '未知原因') + '），已退回复制指令模式。'
      });
      return;
    }

    /* 待办列表：助手写稿期间可以看到进度（MCP 队列优先，旧目录兜底） */
    if (rest === 'drafts' && req.method === 'GET') {
      if (mcpState.ok) {
        try {
          const r = await mcpTool('sb_draft_jobs', {});
          const jobs = (r.jobs || []).filter((j) => !j.dir || j.dir === dir);
          sendJson(res, 200, { ok: true, drafts: jobs, jobs: jobs, source: 'mcp' });
          return;
        } catch (e) {
          /* 落到旧目录逻辑 */
        }
      }
      let names = [];
      try { names = await fsp.readdir(DRAFT_DIR); } catch { names = []; }
      const drafts = [];
      for (const n of names.filter((x) => x.endsWith('.json')).sort()) {
        try {
          const d = JSON.parse(await fsp.readFile(path.join(DRAFT_DIR, n), 'utf8'));
          drafts.push(d);
        } catch { /* 跳过坏文件 */ }
      }
      sendJson(res, 200, { ok: true, drafts: drafts });
      return;
    }

    /* 平台 API 连通性测试 */
    if (rest === 'provider/test' && req.method === 'POST') {
      let body = {};
      try { body = await readBody(req); } catch { body = {}; }
      const provider = withEnvProvider(body.provider);
      try {
        const reply = await callProvider(provider, [{ role: 'user', content: '只回一个字：好' }], Number(provider.timeoutSec) || 60);
        sendJson(res, 200, { ok: true, reply: String(reply).slice(0, 200), model: provider.model || null });
      } catch (e) {
        sendJson(res, 200, { ok: false, error: String(e.message || e) });
      }
      return;
    }

    sendError(res, 404, '未知路由：' + p);
    return;
  }

  // 静态资源 / SPA 回退：优先伺服构建好的前端（一个进程一个网址，唔使另开 vite）
  if (await serveStatic(res, p)) return;

  sendError(res, 404, '未知路由：' + p);
}

/* ---------------- 启动 ---------------- */

const DEMO_PAGES = [
  { n: 1, narration: '小蝸牛孭住個殼，慢慢噉爬過葉片。', visual: '一隻淺棕色小蝸牛，殼上有一圈圈深色紋路，四隻短短嘅腳黏住綠色葉片。' },
  { n: 2, narration: '落雨喇，佢哋躲入葉底下面，一齊等雨停。', visual: '一隻淺棕色小蝸牛同兩隻深棕色小螞蟻，躲在一片寬大綠葉底下，雨點打在葉面上。' },
  { n: 3, narration: '小蜗牛背着壳，慢慢地爬上叶子。', visual: '一隻淺棕色小蝸牛在葉片上移動，殼上的紋路清晰。' },
  { n: 4, narration: '雨停之後，太陽又露出來啦。', visual: '太陽從雲縫裡露出，葉片上的水珠閃閃發光。' }
];

async function bootstrap() {
  // 规则表权威来源是 sb.mjs（spec wording --json）；拉不到就用内置兜底并在 /health 标明
  try {
    const r = await runCli(['spec', 'wording', '--json'], { timeout: 30000 });
    const j = parseJsonLoose(r.stdout);
    if (j && setRules(j)) rulesSource = 'cli';
  } catch { /* CLI 不支持 spec wording 时保持兜底 */ }
  await fsp.mkdir(PROJECTS_DIR, { recursive: true });
  await fsp.mkdir(CATALOG_DIR, { recursive: true });
  await fsp.mkdir(TMP_DIR, { recursive: true });
  await fsp.mkdir(JOBS_DIR, { recursive: true });
  await startMcp();
  if (mcpState.ok) console.log('  MCP server：' + mcpState.endpoint + '（' + mcpState.mode + '）');
  else console.log('  MCP server 未就绪：' + mcpState.error + '（写稿会退回复制指令模式）');
  const projects = await listProjects();
  if (!projects.length) {
    const dir = projectDir('小蝸牛搬家');
    if (dir) {
      await writePages(dir, {
        title: '小蝸牛搬家',
        lang: 'yue',
        style: 'kidsbook',
        mood: 'gentle',
        aspect: 'horizontal',
        resolution: '720p',
        age_band: '5-6',
        page_count: null,
        chars_per_page: null,
        voices: { '旁白': { voice: 'zh-HK-HiuMaanNeural', rate: '-10%', pitch: '+0Hz' } },
        characters: [],
        pages: DEMO_PAGES
      });
    }
  }
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((e) => {
    try {
      sendError(res, 500, 'sidecar 内部错误：' + (e && e.message ? e.message : String(e)));
    } catch {
      /* ignore */
    }
  });
});

await bootstrap();
process.on('exit', () => { try { if (mcpProc) mcpProc.kill(); } catch { /* ignore */ } });
server.on('error', (e) => {
  if (e && e.code === 'EADDRINUSE') {
    console.error('');
    console.error('✗ 端口 ' + PORT + ' 已被占用 —— 多半已经有一个 sidecar 在跑。');
    console.error('  · 想用现有那个：直接开 http://' + HOST + ':' + PORT + ' 就得，唔使再起。');
    console.error('  · 想换成新版本：先关掉旧窗口，或执行');
    console.error('      Get-NetTCPConnection -LocalPort ' + PORT + ' -State Listen |');
    console.error('        Select-Object -ExpandProperty OwningProcess | ForEach-Object { Stop-Process -Id $_ -Force }');
    console.error('    然后再起。换个端口也行：$env:SB_PORT=5180; node sidecar\\server.mjs');
    console.error('');
  } else {
    console.error('✗ sidecar 启动失败：' + String(e && e.message ? e.message : e));
  }
  process.exit(1);
});
server.listen(PORT, HOST, () => {
  console.log('绘本工作台 sidecar 已启动： http://' + HOST + ':' + PORT);
  console.log('  sb.mjs：' + (CLI || '未找到（SB_CLI）'));
  console.log('  项目目录：' + PROJECTS_DIR);
  console.log('  mock 回落：' + MOCK_SPEC);
});
