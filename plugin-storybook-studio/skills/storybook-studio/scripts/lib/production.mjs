// 批量生产与参数模板：把一套配置（画风/BGM/声线/画幅/规模）复用到多本绘本。
// 模板 = 项目配置的一个快照（不含 pages[] 与 title）；批量 = 按计划批量建项目并跑流水线。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { C, die, pad, slugify, loadCfg } from './util.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.resolve(HERE, '..', 'sb.mjs');

// 模板只带这些配置字段（不含 pages[] 与 title——那是每本书自己的）
export const TPL_FIELDS = ['lang', 'style', 'aspect', 'resolution', 'age_band', 'mood', 'page_count', 'chars_per_page', 'voices'];

export function templateDirs(jobdir) {
  return {
    global: process.env.SB_TEMPLATES ? path.resolve(process.env.SB_TEMPLATES) : path.join(os.homedir(), '.storybook-studio', 'templates'),
    project: jobdir ? path.join(jobdir, 'templates') : null
  };
}
export function templateFiles(dir) {
  if (!dir || !fs.existsSync(dir)) return [];
  let names = [];
  try { names = fs.readdirSync(dir); } catch (e) { return []; }
  return names.filter((n) => /^[^.].*\.json$/i.test(n)).sort().map((n) => path.join(dir, n));
}
function readJson(f) {
  try { const d = JSON.parse(fs.readFileSync(f, 'utf8')); return (d && typeof d === 'object' && !Array.isArray(d)) ? d : null; }
  catch (e) { return null; }
}
function writeJson(f, obj) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = f + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n');
  fs.renameSync(tmp, f);
}

// 当前项目的配置 → 模板
export function templateFromCfg(cfg, name) {
  const t = { version: 1, name: name || '', createdAt: new Date().toISOString() };
  TPL_FIELDS.forEach((k) => { if (cfg[k] !== undefined) t[k] = cfg[k]; });
  return t;
}
// 模板 → 合并进配置（只覆盖模板里出现的字段，pages[] 与 title 不动）
export function applyTemplate(cfg, tpl) {
  TPL_FIELDS.forEach((k) => { if (tpl[k] !== undefined) cfg[k] = tpl[k]; });
  return cfg;
}

function findTemplate(name, jobdir) {
  const dirs = templateDirs(jobdir);
  const hits = [];
  [dirs.project, dirs.global].forEach((d) => {
    if (!d) return;
    templateFiles(d).forEach((f) => {
      const t = readJson(f);
      if (t && (t.name === name || path.basename(f, '.json') === name)) hits.push({ file: f, tpl: t, scope: d === dirs.project ? 'project' : 'global' });
    });
  });
  if (!hits.length) die('找不到模板「' + name + '」（全局 ' + dirs.global + (jobdir ? ' / 项目 ' + dirs.project : '') + '）');
  return hits[0];
}

/* ---------------- template ---------------- */
export function cmdTemplate(o) {
  const action = String(o._ && o._[0] || o.action || 'list');
  const jobdir = o.dir ? path.resolve(String(o.dir)) : null;

  if (action === 'save') {
    const name = String(o.name || '').trim();
    if (!name) die('保存模板需要 --name <名称>');
    const dir = jobdir || process.cwd();
    const cfg = loadCfg(dir);
    const tpl = templateFromCfg(cfg, name);
    const scope = o.scope === 'project' && jobdir ? 'project' : 'global';
    const d = scope === 'project' ? templateDirs(jobdir).project : templateDirs(jobdir).global;
    const f = path.join(d, slugify(name) + '.json');
    writeJson(f, tpl);
    console.log(C.g + '✓' + C.x + ' 模板已保存 → ' + f);
    console.log(C.d + '  含字段：' + TPL_FIELDS.filter((k) => tpl[k] !== undefined).join('、') + C.x);
    return;
  }

  if (action === 'apply') {
    const name = String(o.name || '').trim();
    if (!name) die('应用模板需要 --name <名称>');
    const dir = jobdir || process.cwd();
    const cfg = loadCfg(dir);
    const hit = findTemplate(name, jobdir);
    applyTemplate(cfg, hit.tpl);
    fs.writeFileSync(path.join(dir, 'pages.json'), JSON.stringify(cfg, null, 2));
    console.log(C.g + '✓' + C.x + ' 已应用模板「' + name + '」→ ' + path.join(dir, 'pages.json'));
    console.log(C.d + '  覆盖字段：' + TPL_FIELDS.filter((k) => hit.tpl[k] !== undefined).join('、') + '（pages[] 与 title 未动）' + C.x);
    return;
  }

  // list
  const dirs = templateDirs(jobdir);
  const rows = [];
  [['project', dirs.project], ['global', dirs.global]].forEach(([scope, d]) => {
    if (!d) return;
    templateFiles(d).forEach((f) => {
      const t = readJson(f);
      if (t) rows.push({ scope: scope, name: t.name || path.basename(f, '.json'), file: f, fields: TPL_FIELDS.filter((k) => t[k] !== undefined) });
    });
  });
  if (o.json) { console.log(JSON.stringify({ ok: true, templates: rows }, null, 2)); return; }
  console.log(C.b + '参数模板' + C.x + C.d + '（全局 ' + dirs.global + (jobdir ? ' / 项目 ' + dirs.project : '') + '）' + C.x);
  if (!rows.length) { console.log('  （还没有模板：sb.mjs template save --name <名称>）'); return; }
  rows.forEach((r) => console.log('  ' + r.name.padEnd(18) + '[' + r.scope + ']  ' + r.fields.join('、')));
}

/* ---------------- batch ---------------- */
export function cmdBatch(o) {
  const planPath = String(o.plan || '');
  if (!planPath) die('需要 --plan <计划.json>');
  if (!fs.existsSync(planPath)) die('计划文件不存在: ' + planPath);
  const plan = readJson(planPath);
  if (!plan) die('计划文件不是合法 JSON 对象');
  const items = Array.isArray(plan.projects) ? plan.projects : [];
  if (!items.length) die('计划里没有 projects[]');
  // 计划字段：title 主题 / page_count 总页数 / chars_per_page 每页字数 / script 内联分镜
  // 默认只建骨架：prompts/check 需要先有分镜（计划里带 script 才自动往下跑）
  const defaultSteps = items.some((it) => Array.isArray(it.script) && it.script.length)
    ? ['init', 'prompts', 'check']
    : ['init'];
  const steps = Array.isArray(plan.steps) && plan.steps.length ? plan.steps : defaultSteps;
  const outRoot = path.resolve(String(o.out || process.cwd()));
  const template = plan.template ? findTemplate(String(plan.template), o.dir ? path.resolve(String(o.dir)) : null) : null;

  const results = [];
  for (const it of items) {
    const title = String(it.title || '').trim();
    if (!title) { results.push({ title: '(缺标题)', ok: false, error: '缺 title' }); continue; }
    const rec = { title: title, ok: true, steps: [], problems: 0 };
    if (o['dry-run']) { rec.dryRun = true; results.push(rec); continue; }
    const jobdir = path.join(outRoot, slugify(title));
    try {
      if (steps.indexOf('init') >= 0) {
        const args = [CLI, 'init', '--theme', title, '--out', outRoot];
        if (it.age_band) args.push('--age', String(it.age_band));
        if (it.aspect) args.push('--aspect', String(it.aspect));
        if (it.lang) args.push('--lang', String(it.lang));
        if (it.style) args.push('--style', String(it.style));
        if (it.page_count) args.push('--pages', String(it.page_count));
        if (it.chars_per_page) args.push('--chars', String(it.chars_per_page));
        const r = spawnSync(process.execPath, args, { encoding: 'utf8' });
        if (r.status !== 0) throw new Error('init 失败: ' + String(r.stderr || r.stdout || '').trim().slice(-200));
        // 模板与覆盖项写进 pages.json
        const cfgPath = path.join(jobdir, 'pages.json');
        if (fs.existsSync(cfgPath)) {
          const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
          if (template) applyTemplate(cfg, template.tpl);
          ['lang','style','aspect','resolution','age_band','mood','page_count','chars_per_page'].forEach((k) => {
            if (it[k] !== undefined) cfg[k] = it[k];
          });
          // 计划里直接带分镜：写进 pages[]，后续 prompts/check 才有东西可做
          if (Array.isArray(it.script) && it.script.length) {
            cfg.pages = it.script.map((pg, i) => ({
              n: Number(pg.n || i + 1),
              narration: String(pg.narration || ''),
              visual: String(pg.visual || '')
            }));
          }
          fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));
        }
        rec.dir = jobdir;
        rec.steps.push('init');
      }
      if (steps.indexOf('prompts') >= 0) {
        const r = spawnSync(process.execPath, [CLI, 'prompts', '--dir', jobdir], { encoding: 'utf8' });
        if (r.status !== 0) throw new Error('prompts 失败: ' + String(r.stderr || r.stdout || '').trim().slice(-200));
        rec.steps.push('prompts');
      }
      if (steps.indexOf('check') >= 0) {
        const r = spawnSync(process.execPath, [CLI, 'check', '--dir', jobdir, '--json'], { encoding: 'utf8' });
        rec.steps.push('check');
        try {
          const j = JSON.parse(r.stdout);
          rec.gate = j.pass ? 'PASS' : 'FAIL';
          rec.problems = (j.problems || []).filter((p) => p.sev === 'FAIL').length;
          rec.warns = (j.problems || []).filter((p) => p.sev === 'WARN').length;
        } catch (e) { rec.gate = '?'; }
      }
      rec.pages = pagesCount(jobdir);
    } catch (e) {
      rec.ok = false; rec.error = String(e.message || e);
    }
    results.push(rec);
  }

  if (o.json) { console.log(JSON.stringify({ ok: results.every((r) => r.ok), steps: steps, results: results }, null, 2)); return; }
  console.log(C.b + '批量生产' + C.x + C.d + '（步骤：' + steps.join(' → ') + (template ? '，模板：' + template.tpl.name : '') + '）' + C.x);
  results.forEach((r) => {
    const mark = r.ok ? C.g + '✓' + C.x : C.r + '✗' + C.x;
    console.log('  ' + mark + ' ' + String(r.title).padEnd(16) +
      (r.dir ? path.basename(r.dir) : '') +
      (r.pages ? ' · ' + r.pages + ' 页' : '') +
      (r.gate ? ' · 门禁 ' + r.gate + (r.problems ? '（' + r.problems + ' 阻断）' : '') : '') +
      (r.error ? ' · ' + r.error : ''));
  });
  const bad = results.filter((r) => !r.ok).length;
  console.log((bad ? C.y : C.g) + '完成 ' + results.length + ' 本' + (bad ? '，失败 ' + bad + ' 本（已隔离，不影响其他）' : '') + C.x);
}

function pagesCount(jobdir) {
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(jobdir, 'pages.json'), 'utf8'));
    return (cfg.pages || []).length;
  } catch (e) { return 0; }
}
