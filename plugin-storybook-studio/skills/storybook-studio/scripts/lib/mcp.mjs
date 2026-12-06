/**
 * MCP server —— 写稿流水线的「服务端」
 *
 * 目的：网页、助手、任何 MCP client 都用同一套流水线写稿、验稿，
 *      唔使再在「页面 ↔ 助手」之间复制粘贴等结果。
 *
 * 传输：
 *   - stdio（默认）：sb.mjs serve --mcp，给 Claude Desktop 一类 MCP client
 *   - HTTP：sb.mjs serve --mcp --http <port>，给本机 sidecar 与助手接单（JSON-RPC 2.0 over POST）
 *
 * 事实源：<JOBDIR>/pages.json
 * 门禁：只有 CLI 的 check 一份实现 —— 这里通过子进程调 sb.mjs，不复制判定逻辑
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { SKILL_DIR } from './util.mjs';
import { AGE_BANDS } from './options.mjs';

const SB = path.join(SKILL_DIR, 'sb.mjs');
/*
 * 目录解析（优先级从高到低）：
 *   1. 环境变量 SB_JOBS_DIR / SB_PROJECTS_DIR —— 可以是绝对路径，也可以是相对路径
 *      （相对路径以插件目录 skills/storybook-studio 为基准解析）。
 *   2. 向本机 sidecar 探测（插件装在别处时，靠它问清队列与项目目录，免手填路径）。
 *   3. 从技能目录向上找工作台的 .workbench-data / .storybook-studio
 *      （插件装在 <workbench>/plugins/storybook-studio/ 时会自动命中）。
 *   4. 兜底 ~/.storybook-studio。
 */
const SKILL_ROOT = path.resolve(SKILL_DIR, '..');
/** 插件包根目录：<plugin>/skills/storybook-studio/scripts -> <plugin> */
const PLUGIN_ROOT = path.resolve(SKILL_DIR, '..', '..', '..');

/** 把配置值解析成绝对路径：绝对路径原样用，相对路径以技能目录为基准。 */
function resolveConfigured(value) {
  const v = String(value == null ? '' : value).trim();
  if (!v) return '';
  if (path.isAbsolute(v)) return path.normalize(v);
  return path.resolve(SKILL_ROOT, v);
}

/**
 * 找同级的 workbench 数据目录：插件包放在 <X>/plugin-storybook-studio 或 <X>/plugins/<name> 时，
 * 往上是 <X>，睇下 <X>/workbench/.workbench-data 在唔在。
 */
function findSiblingWorkbenchData() {
  let dir = SKILL_ROOT;
  for (let i = 0; i < 6; i++) {
    const parent = path.dirname(dir);
    if (parent === dir) break;
    for (const rel of ['workbench/.workbench-data', 'workbench/.storybook-studio']) {
      const cand = path.join(parent, rel.replace(/\//g, path.sep));
      if (fs.existsSync(cand)) return cand;
    }
    dir = parent;
  }
  return '';
}

function findDataDir() {
  let dir = SKILL_DIR;
  for (let i = 0; i < 8; i++) {
    for (const name of ['.workbench-data', '.storybook-studio']) {
      const cand = path.join(dir, name);
      if (fs.existsSync(cand)) return cand;
    }
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  const sibling = findSiblingWorkbenchData();
  if (sibling) return sibling;
  return path.join(os.homedir(), '.storybook-studio');
}

/* 探测本机 sidecar：插件装在别处时，靠它问清队列与项目目录（免手填路径） */
let probedJobsDir = '';
let probedProjectsDir = '';
let probeTimer = null;

async function probeSidecar() {
  if (probedJobsDir) return;
  const port = process.env.SB_PORT || '5178';
  try {
    const res = await fetch('http://127.0.0.1:' + port + '/jobs');
    if (!res.ok) return;
    const j = await res.json();
    if (j && j.jobsDir) probedJobsDir = j.jobsDir;
    if (j && j.projectsDir) probedProjectsDir = j.projectsDir;
  } catch {
    /* sidecar 未运行：用自动发现的结果 */
  }
}

/**
 * sidecar 可能比 MCP server 迟启动（或中途重开），
 * 所以喺未探测到之前每 5 秒再问一次，探测到就停。
 */
function startProbeRetry() {
  if (probeTimer) return;
  probeTimer = setInterval(() => {
    if (probedJobsDir) {
      clearInterval(probeTimer);
      probeTimer = null;
      return;
    }
    void probeSidecar();
  }, 5000);
  if (typeof probeTimer.unref === 'function') probeTimer.unref();
}

function jobsDir() {
  const configured = resolveConfigured(process.env.SB_JOBS_DIR);
  if (configured) return configured;
  if (probedJobsDir) return probedJobsDir;
  return path.join(findDataDir(), 'jobs');
}

function projectsDir() {
  const configured = resolveConfigured(process.env.SB_PROJECTS_DIR);
  if (configured) return configured;
  if (probedProjectsDir) return probedProjectsDir;
  const d = path.join(findDataDir(), 'projects');
  return fs.existsSync(d) ? d : '';
}
const PROTOCOL_VERSION = '2024-11-05';
const SERVER_INFO = { name: 'storybook-studio', version: '1.0.0' };
const NL = String.fromCharCode(10);

/* ---------------- 子进程调 CLI（唯一实现） ---------------- */

export function runSb(args, timeout) {
  return new Promise(function (resolve) {
    const child = spawn(process.execPath, [SB].concat(args), {
      env: Object.assign({}, process.env, { FORCE_COLOR: '0', NO_COLOR: '1' })
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', function (d) { stdout += d.toString(); });
    child.stderr.on('data', function (d) { stderr += d.toString(); });
    const timer = setTimeout(function () { try { child.kill('SIGKILL'); } catch (e) { /* ignore */ } }, timeout || 180000);
    child.on('close', function (code) { clearTimeout(timer); resolve({ code: code == null ? -1 : code, stdout: stdout, stderr: stderr }); });
    child.on('error', function (e) { clearTimeout(timer); resolve({ code: -1, stdout: stdout, stderr: String(e.message) }); });
  });
}

function parseJsonLoose(text) {
  const s = String(text == null ? '' : text);
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(s.slice(a, b + 1)); } catch (e) { return null; }
}

/* ---------------- job 队列 ---------------- */

async function ensureJobsDir() {
  await fsp.mkdir(jobsDir(), { recursive: true });
  return jobsDir();
}

async function jobPath(id) {
  const clean = String(id == null ? '' : id).replace(/[^A-Za-z0-9_-]/g, '');
  if (!clean) throw new Error('job_id 缺失或非法');
  return path.join(jobsDir(), clean + '.json');
}

async function readJob(id) {
  const p = await jobPath(id);
  try { return JSON.parse(await fsp.readFile(p, 'utf8')); } catch (e) { return null; }
}

async function writeJob(job) {
  await ensureJobsDir();
  const p = await jobPath(job.id);
  const tmp = p + '.tmp';
  await fsp.writeFile(tmp, JSON.stringify(job, null, 2) + NL, 'utf8');
  await fsp.rename(tmp, p);
  return job;
}

async function listJobs(status) {
  let names = [];
  try { names = await fsp.readdir(jobsDir()); } catch (e) { names = []; }
  const out = [];
  for (const n of names.filter(function (x) { return /\.json$/.test(x); })) {
    try {
      const j = JSON.parse(await fsp.readFile(path.join(jobsDir(), n), 'utf8'));
      if (status && j.status !== status) continue;
      out.push(j);
    } catch (e) { /* 坏文件跳过 */ }
  }
  out.sort(function (a, b) { return String(a.createdAt).localeCompare(String(b.createdAt)); });
  return out;
}

/* ---------------- 项目目录 / pages.json ---------------- */

export function resolveProjectDir(args) {
  const dir = args && args.dir ? String(args.dir) : '';
  if (dir) {
    if (!path.isAbsolute(dir)) throw new Error('dir 必须是绝对路径');
    return dir;
  }
  const name = args && args.project ? String(args.project) : '';
  if (!name) throw new Error('缺少 project（项目名）或 dir（绝对路径）');
  if (/[\\/]/.test(name) || name.includes('..')) throw new Error('项目名非法: ' + name);
  if (!projectsDir()) throw new Error('未设置 SB_PROJECTS_DIR，不能按项目名定位；请改用 dir');
  return path.join(projectsDir(), name);
}

/** 找到真正含 pages.json 的目录（init 可能在 --out 下面建了子目录）。 */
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

async function readPages(dir) {
  const p = path.join(dir, 'pages.json');
  return JSON.parse(await fsp.readFile(p, 'utf8'));
}

async function writePages(dir, cfg) {
  await fsp.mkdir(dir, { recursive: true });
  const p = path.join(dir, 'pages.json');
  const tmp = p + '.tmp';
  await fsp.writeFile(tmp, JSON.stringify(cfg, null, 2) + NL, 'utf8');
  await fsp.rename(tmp, p);
  return p;
}

/* ---------------- 写稿指令（网页与助手看到同一份） ---------------- */

export function buildInstruction(job) {
  const band = AGE_BANDS[job.age_band] || AGE_BANDS['5-6'];
  const yue = job.lang !== 'zh';
  const lines = [
    '用 storybook-studio 技能给「' + job.title + '」写 ' + job.page_count + ' 页' + (yue ? '粤语' : '国语') + '绘本：',
    yue
      ? '繁体 + 粤语口语用字（背住→孭住，吃→食，看→睇，用：唔/咗/嘅/佢/睇/食/一齊/搵/孭/瞓）'
      : '简体中文，口语化，不用书面语',
    job.age_band + ' 岁档，每页旁白 ≤' + job.chars_per_page + ' 字，每句 ≤' + band.sentence + ' 字。',
    '角色外貌逐页逐字复述同一段；禁指代词（他/她/它/那只）；禁抽象词。',
    '每 3-4 页一个记忆点与提问；结尾要有亲子互动。',
    '项目目录：' + (job.dir || '(未绑定)'),
    '待办 ID：' + job.id,
    '写好后用 sb_draft_submit 交稿（会自动跑门禁）。'
  ];
  return lines.join(NL);
}

/* ---------------- 工具 ---------------- */

const TOOLS = [
  {
    name: 'sb_draft_create',
    description: '建一个写稿任务并入队。网页、助手、任何 MCP client 都用它排队；写完用 sb_draft_submit 交稿。',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: '主题，例如「小蝸牛搬家」' },
        project: { type: 'string', description: '项目名（SB_PROJECTS_DIR 下的目录名）' },
        dir: { type: 'string', description: '项目绝对路径（可选，优先于 project）' },
        lang: { type: 'string', enum: ['yue', 'zh'], description: '默认 yue（粤语）' },
        age_band: { type: 'string', description: '年龄档：3-4 / 4-5 / 5-6 / 6-8 / 8-10 / 10-12' },
        page_count: { type: 'number', description: '页数（4-40）' },
        chars_per_page: { type: 'number', description: '每页旁白字数上限（8-120）' }
      },
      required: ['title']
    },
    handler: async function (args) {
      const a = args || {};
      const band = AGE_BANDS[a.age_band] || AGE_BANDS['5-6'];
      const title = String(a.title || '').trim();
      if (!title) throw new Error('缺少 title');
      const job = {
        id: 'draft-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
        kind: 'storybook-draft',
        title: title,
        lang: a.lang === 'zh' ? 'zh' : 'yue',
        age_band: a.age_band || '5-6',
        page_count: Number(a.page_count) || band.pages[0],
        chars_per_page: Number(a.chars_per_page) || band.chars,
        project: a.project ? String(a.project) : '',
        dir: '',
        status: 'pending',
        createdAt: new Date().toISOString()
      };
      try { job.dir = resolveProjectDir(a); } catch (e) { /* 稍后绑定 */ }
      job.instruction = buildInstruction(job);
      await writeJob(job);
      return { ok: true, job: job };
    }
  },
  {
    name: 'sb_draft_jobs',
    description: '列出写稿任务。可按 status 过滤（pending/claimed/done/failed），也可用 job_id 取单个。',
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', description: 'pending / claimed / done / failed' },
        job_id: { type: 'string', description: '取单个任务' },
        limit: { type: 'number', description: '最多返回条数（默认 50）' }
      }
    },
    handler: async function (args) {
      const a = args || {};
      if (a.job_id) {
        const j = await readJob(a.job_id);
        if (!j) throw new Error('找不到 job: ' + a.job_id);
        return { ok: true, job: j, jobs: [j] };
      }
      const jobs = await listJobs(a.status);
      const limit = Number(a.limit) || 50;
      return { ok: true, jobs: jobs.slice(-limit), count: jobs.length };
    }
  },
  {
    name: 'sb_draft_claim',
    description: '领取一个待写任务（pending → claimed）。已被别人领取会报错，避免两个写稿员抢同一单。',
    inputSchema: {
      type: 'object',
      properties: {
        job_id: { type: 'string', description: '任务 ID' },
        agent: { type: 'string', description: '写稿员标识（例：mcode-assistant）' }
      },
      required: ['job_id']
    },
    handler: async function (args) {
      const a = args || {};
      const job = await readJob(a.job_id);
      if (!job) throw new Error('找不到 job: ' + a.job_id);
      if (job.status === 'claimed') throw new Error('任务已被领取（' + (job.claimedBy || '未知') + '）');
      if (job.status === 'done') return { ok: true, job: job, note: '任务已完成' };
      job.status = 'claimed';
      job.claimedAt = new Date().toISOString();
      job.claimedBy = String(a.agent || 'unknown');
      await writeJob(job);
      return { ok: true, job: job };
    }
  },
  {
    name: 'sb_draft_submit',
    description: '交稿：把 pages[] 写进项目的 pages.json（保留其它字段），然后跑 CLI 的 check 门禁并把结果写回任务。',
    inputSchema: {
      type: 'object',
      properties: {
        job_id: { type: 'string', description: '任务 ID' },
        pages: {
          type: 'array',
          description: '分镜数组，每项 {n, narration, visual}',
          items: {
            type: 'object',
            properties: {
              n: { type: 'number', description: '页号' },
              narration: { type: 'string', description: '旁白（繁体粤语或简体国语）' },
              visual: { type: 'string', description: '画面描述（给生图模型）' }
            },
            required: ['narration']
          }
        },
        dir: { type: 'string', description: '项目绝对路径（可选，默认用任务里绑定的目录）' }
      },
      required: ['job_id', 'pages']
    },
    handler: async function (args) {
      const a = args || {};
      const job = await readJob(a.job_id);
      if (!job) throw new Error('找不到 job: ' + a.job_id);
      const pages = Array.isArray(a.pages) ? a.pages : [];
      if (!pages.length) throw new Error('pages 为空');
      let dir = a.dir ? resolveProjectDir(a) : (job.dir || resolveProjectDir(job));
      dir = await findJobDir(dir);
      const clean = pages.map(function (p, i) {
        return {
          n: Number(p.n || i + 1),
          narration: String(p.narration || ''),
          visual: String(p.visual || '')
        };
      });
      let cfg = {};
      try { cfg = await readPages(dir); } catch (e) { cfg = {}; }
      cfg.pages = clean;
      if (!cfg.title) cfg.title = job.title;
      await writePages(dir, cfg);

      const r = await runSb(['check', '--dir', dir, '--json'], 180000);
      const gate = parseJsonLoose(r.stdout) || {
        pass: false,
        problems: [{ sev: 'FAIL', cat: 'cli', msg: String(r.stderr || 'check 没有输出 JSON').slice(0, 400) }]
      };
      const problems = gate.problems || [];
      const summary = {
        pass: !!gate.pass,
        total: problems.length,
        fail: problems.filter(function (p) { return p.sev === 'FAIL'; }).length,
        warn: problems.filter(function (p) { return p.sev === 'WARN'; }).length,
        detail: problems.slice(0, 40)
      };
      job.status = 'done';
      job.submittedAt = new Date().toISOString();
      job.pages = clean.length;
      job.dir = dir;
      job.gate = summary;
      await writeJob(job);
      return { ok: true, dir: dir, pages: clean.length, gate: summary, job: job };
    }
  },
  {
    name: 'sb_draft_fail',
    description: '把任务标记为失败并写明原因（助手离线、规则过不了等），页面会原样显示。',
    inputSchema: {
      type: 'object',
      properties: {
        job_id: { type: 'string', description: '任务 ID' },
        error: { type: 'string', description: '失败原因（原样记录，不粉饰）' }
      },
      required: ['job_id']
    },
    handler: async function (args) {
      const a = args || {};
      const job = await readJob(a.job_id);
      if (!job) throw new Error('找不到 job: ' + a.job_id);
      job.status = 'failed';
      job.error = String(a.error || '未说明原因');
      job.failedAt = new Date().toISOString();
      await writeJob(job);
      return { ok: true, job: job };
    }
  },
  {
    name: 'sb_pages',
    description: '读项目的 pages.json（唯一事实源）。',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string', description: '项目名' },
        dir: { type: 'string', description: '项目绝对路径' }
      }
    },
    handler: async function (args) {
      const dir = resolveProjectDir(args || {});
      const cfg = await readPages(dir);
      return { ok: true, dir: dir, pages: cfg.pages || [], title: cfg.title || '', lang: cfg.lang || '' };
    }
  },
  {
    name: 'sb_check',
    description: '跑门禁（CLI 的 check --json）。返回 pass 与问题清单。',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string', description: '项目名' },
        dir: { type: 'string', description: '项目绝对路径' }
      }
    },
    handler: async function (args) {
      const dir = resolveProjectDir(args || {});
      const r = await runSb(['check', '--dir', dir, '--json'], 180000);
      const gate = parseJsonLoose(r.stdout);
      if (!gate) throw new Error('check 没有输出 JSON：' + String(r.stderr || '').slice(0, 300));
      return gate;
    }
  },
  {
    name: 'sb_spec',
    description: '取生效清单（CLI 的 spec --json，内置 + 全局 + 项目三层合并）。',
    inputSchema: {
      type: 'object',
      properties: {
        what: { type: 'string', description: 'all / aspect / style / voice / sound / format，默认 all' },
        dir: { type: 'string', description: '项目绝对路径（用于项目级 catalog 叠加）' }
      }
    },
    handler: async function (args) {
      const a = args || {};
      const what = a.what || 'all';
      const argv = ['spec'];
      if (what && what !== 'all') argv.push(what);
      argv.push('--json');
      if (a.dir) argv.push('--dir', String(a.dir));
      const r = await runSb(argv, 60000);
      const doc = parseJsonLoose(r.stdout);
      if (!doc) throw new Error('spec 没有输出 JSON：' + String(r.stderr || '').slice(0, 300));
      return doc;
    }
  },
  {
    name: 'sb_wording',
    description: '取措辞规则表（简体专用字 + 国语词对照）。写稿前先看这张表，写完由 check 判定。',
    inputSchema: { type: 'object', properties: {} },
    handler: async function () {
      const r = await runSb(['spec', 'wording', '--json'], 60000);
      const doc = parseJsonLoose(r.stdout);
      if (!doc) throw new Error('wording 没有输出 JSON：' + String(r.stderr || '').slice(0, 300));
      return doc;
    }
  },
  {
    name: 'sb_project_list',
    description: '列出项目目录（名称、路径、页数、标题、语言）。',
    inputSchema: { type: 'object', properties: {} },
    handler: async function () {
      if (!projectsDir()) throw new Error('未设置 SB_PROJECTS_DIR');
      let names = [];
      try { names = await fsp.readdir(projectsDir()); } catch (e) { names = []; }
      const out = [];
      for (const n of names) {
        const dir = path.join(projectsDir(), n);
        try {
          if (!(await fsp.stat(dir)).isDirectory()) continue;
        } catch (e) { continue; }
        let cfg = null;
        try { cfg = await readPages(dir); } catch (e) { cfg = null; }
        out.push({
          name: n,
          dir: dir,
          hasPages: !!cfg,
          title: (cfg && cfg.title) || '',
          lang: (cfg && cfg.lang) || '',
          pages: (cfg && cfg.pages && cfg.pages.length) || 0
        });
      }
      return { ok: true, projects: out, projectsDir: projectsDir() };
    }
  },
  {
    name: 'sb_log',
    description: '写一行日志到插件的 logs/extension.log（接单器排查用）。扩展沙箱没有文件权限，只能透过 MCP server 写。',
    inputSchema: {
      type: 'object',
      properties: {
        message: { type: 'string', description: '一行日志内容' }
      },
      required: ['message']
    },
    handler: async function (args) {
      const a = args || {};
      const msg = String(a.message == null ? '' : a.message).replace(/[\r\n]+/g, ' ');
      if (!msg.trim()) return { ok: true, skipped: true };
      const dir = path.join(PLUGIN_ROOT, 'logs');
      const file = path.join(dir, 'extension.log');
      try {
        await fsp.mkdir(dir, { recursive: true });
        await fsp.appendFile(file, new Date().toISOString() + ' ' + msg + NL, 'utf8');
        // 日志会一直长（每 30 秒一行）：超过 1MB 就只留最后 2000 行
        const st = await fsp.stat(file);
        if (st.size > 1024 * 1024) {
          const lines = (await fsp.readFile(file, 'utf8')).split(NL);
          await fsp.writeFile(file, lines.slice(-2000).join(NL), 'utf8');
        }
      } catch (e) {
        return { ok: false, error: String(e.message || e) };
      }
      return { ok: true, file: file };
    }
  }
];

/* ---------------- JSON-RPC ---------------- */

export async function handleRpc(msg) {
  if (!msg || typeof msg !== 'object') return null;
  const id = msg.id;
  const method = String(msg.method || '');
  const params = msg.params || {};
  const reply = function (result) { return { jsonrpc: '2.0', id: id, result: result }; };
  const fail = function (code, message) { return { jsonrpc: '2.0', id: id, error: { code: code, message: message } }; };

  if (method === 'initialize') {
    return reply({
      protocolVersion: PROTOCOL_VERSION,
      capabilities: { tools: { listChanged: false } },
      serverInfo: SERVER_INFO,
      instructions: 'storybook-studio 写稿流水线。流程：sb_draft_create 建任务 → sb_draft_claim 领取 → 写稿 → sb_draft_submit 交稿（自动跑门禁）。'
    });
  }
  if (method === 'ping') return reply({});
  if (method.indexOf('notifications/') === 0) return null;
  if (method === 'tools/list') {
    return reply({
      tools: TOOLS.map(function (t) {
        return { name: t.name, description: t.description, inputSchema: t.inputSchema };
      })
    });
  }
  if (method === 'tools/call') {
    const name = String(params.name || '');
    let tool = null;
    for (const t of TOOLS) if (t.name === name) tool = t;
    if (!tool) return fail(-32602, '未知工具: ' + name);
    try {
      const out = await tool.handler(params.arguments || {});
      const text = typeof out === 'string' ? out : JSON.stringify(out, null, 2);
      return reply({ content: [{ type: 'text', text: text }], isError: false });
    } catch (e) {
      const message = e && e.message ? e.message : String(e);
      return reply({ content: [{ type: 'text', text: message }], isError: true });
    }
  }
  return fail(-32601, '未知方法: ' + method);
}

/* ---------------- 传输：stdio ---------------- */

let inflight = 0;
let stdinEnded = false;

async function handleLine(line) {
  let msg = null;
  try { msg = JSON.parse(line); } catch (e) { return; }
  const out = await handleRpc(msg);
  if (out) process.stdout.write(JSON.stringify(out) + NL);
}

export function serveStdio() {
  let buf = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', function (chunk) {
    buf += chunk;
    let idx = buf.indexOf(NL);
    while (idx >= 0) {
      const line = buf.slice(0, idx);
      buf = buf.slice(idx + 1);
      if (line.trim()) {
        // 处理中的请求要跑完才退出：stdin 一关就 exit 会把在途的工具调用砍掉
        inflight++;
        handleLine(line).catch(function (e) {
          process.stderr.write('[mcp] 工具调用失败：' + String(e && e.message ? e.message : e) + NL);
        }).finally(function () {
          inflight--;
          if (stdinEnded && inflight === 0) process.exit(0);
        });
      }
      idx = buf.indexOf(NL);
    }
  });
  process.stdin.on('end', function () {
    stdinEnded = true;
    if (inflight === 0) process.exit(0);
  });
  process.stderr.write('storybook-studio MCP server (stdio) 已启动  jobs=' + jobsDir() + NL);
}

/* ---------------- 传输：HTTP ---------------- */

export function serveHttp(port, host) {
  const h = host || '127.0.0.1';
  const server = http.createServer(function (req, res) {
    if (req.method === 'GET' && (req.url === '/health' || req.url === '/')) {
      const body = JSON.stringify({
        ok: true,
        server: SERVER_INFO,
        tools: TOOLS.length,
        jobsDir: jobsDir(),
        projectsDir: projectsDir() || null
      });
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(body)
      });
      res.end(body);
      return;
    }
    if (req.method !== 'POST') {
      res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32600, message: '只接受 POST' } }));
      return;
    }
    let raw = '';
    req.on('data', function (c) { raw += c; });
    req.on('end', async function () {
      let msg = null;
      try { msg = JSON.parse(raw); } catch (e) { msg = null; }
      if (!msg) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }));
        return;
      }
      const send = function (obj, code) {
        const body = JSON.stringify(obj);
        res.writeHead(code || 200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Length': Buffer.byteLength(body)
        });
        res.end(body);
      };
      if (Array.isArray(msg)) {
        const outs = [];
        for (const m of msg) {
          const o = await handleRpc(m);
          if (o) outs.push(o);
        }
        send(outs);
        return;
      }
      const out = await handleRpc(msg);
      if (!out) {
        res.writeHead(202, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end('');
        return;
      }
      send(out);
    });
  });
  server.listen(port, h, function () {
    process.stderr.write('storybook-studio MCP server 已启动 http://' + h + ':' + port + '/  jobs=' + jobsDir() + NL);
  });
  return server;
}

/* ---------------- 入口 ---------------- */

export async function cmdServe(o) {
  const opt = o || {};
  await probeSidecar();
  startProbeRetry();
  const port = opt.http !== undefined && opt.http !== true ? Number(opt.http) : (opt.port !== undefined && opt.port !== true ? Number(opt.port) : 0);
  if (port) {
    serveHttp(port, typeof opt.host === 'string' ? opt.host : '127.0.0.1');
    return;
  }
  serveStdio();
}
