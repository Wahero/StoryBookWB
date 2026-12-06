#!/usr/bin/env node
/**
 * Playwright 冒烟测试
 *
 * 自己拉起 sidecar + vite dev，然后：
 *   1. 页面能加载
 *   2. 六步都能切
 *   3. spec 数据能渲染出画风卡片
 *   4. 门禁面板能读出报告
 *   5. 控制台零报错
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

// playwright 可能只装在全局（NODE_PATH），ESM 的 import 看不到它，所以走 require
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const SIDE_PORT = Number(process.env.SB_PORT || 5178);
const WEB_PORT = Number(process.env.SB_WEB_PORT || 5173);
const SHOT_DIR = path.join(ROOT, '.workbench-data', 'smoke');

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail: detail || '' });
  console.log((ok ? '  ✓ ' : '  ✗ ') + name + (detail ? '  → ' + detail : ''));
}

const procs = [];
function start(cmd, args, env, label) {
  const p = spawn(cmd, args, { cwd: ROOT, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  p.stdout.on('data', () => {});
  p.stderr.on('data', (d) => process.stderr.write('[' + label + '] ' + d));
  procs.push(p);
  return p;
}

async function waitHttp(url, tries = 80) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url);
      if (res.ok || res.status < 500) return true;
    } catch {
      /* 还没起来 */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

const consoleErrors = [];
const pageErrors = [];

try {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  start(process.execPath, [path.join(ROOT, 'sidecar', 'server.mjs')], { SB_PORT: String(SIDE_PORT) }, 'sidecar');
  start(
    process.execPath,
    [path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), '--host', '127.0.0.1', '--port', String(WEB_PORT), '--strictPort'],
    {},
    'vite'
  );
  const okSidecar = await waitHttp('http://127.0.0.1:' + SIDE_PORT + '/health');
  const okWeb = await waitHttp('http://127.0.0.1:' + WEB_PORT + '/');
  check('sidecar 启动', okSidecar);
  check('前端 dev server 启动', okWeb);
  if (!okSidecar || !okWeb) throw new Error('服务没起来');

  const projList = await (await fetch('http://127.0.0.1:' + SIDE_PORT + '/projects')).json();
  const projName = (projList.projects || [])[0]?.name || '';
  check('sidecar 能列出项目', !!projName, projName);

  const specRes = await fetch('http://127.0.0.1:' + SIDE_PORT + '/spec?what=style');
  const specJson = await specRes.json();
  const firstStyle = (specJson?.groups?.style?.items || [])[0];
  check('spec 接口有画风数据', !!firstStyle, firstStyle ? firstStyle.name + ' / ' + firstStyle.id : '');

  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text());
  });
  page.on('pageerror', (e) => pageErrors.push(String(e)));

  await page.goto('http://127.0.0.1:' + WEB_PORT + '/', { waitUntil: 'networkidle' });
  await page.waitForSelector('.nav-item', { timeout: 15000 });
  const navCount = await page.locator('.nav-item').count();
  check('页面加载且七步导航齐全', navCount === 7, navCount + ' 个步骤');

  await page.waitForTimeout(800);
  const bodyText = await page.locator('body').innerText();
  check('顶栏显示清单来源', /清单来源/.test(bodyText), (bodyText.match(/清单来源[^\n]*/) || [''])[0]);

  if (firstStyle) {
    const styleCount = await page.locator('.pick').count();
    check('设置页渲染出画风卡片', styleCount > 0, styleCount + ' 张卡片');
    check('画风卡片来自接口数据', bodyText.includes(firstStyle.name), firstStyle.name);
  }

  const steps = [
    { label: '设置', heading: '① 设置' },
    { label: '分镜', heading: '② 分镜' },
    { label: '画面', heading: '③ 画面' },
    { label: '声音', heading: '④ 声音' },
    { label: '门禁与预览', heading: '⑤ 门禁与预览' },
    { label: '导出', heading: '⑥ 导出' },
    { label: '批量与模板', heading: '⑦ 批量与模板' }
  ];
  // ⑦ 批量与模板：模板区与批量区都在
  await page.locator('.nav-item', { hasText: '批量与模板' }).first().click();
  await page.waitForTimeout(400);
  const batchPane = await page.locator('#root').innerText();
  check('批量与模板页可用', /参数模板/.test(batchPane) && /批量建项目/.test(batchPane));

  let allSteps = true;
  for (const s of steps) {
    await page.locator('.nav-item', { hasText: s.label }).first().click();
    await page.waitForTimeout(250);
    const h2 = await page.locator('h2').first().innerText().catch(() => '');
    const ok = h2.includes(s.heading);
    if (!ok) allSteps = false;
    check('切到「' + s.label + '」步骤', ok, h2);
  }

  await page.locator('.nav-item', { hasText: '门禁与预览' }).first().click();
  await page.waitForTimeout(1200);
  const gateText = await page.locator('body').innerText();
  check('门禁面板读出报告', /门禁 (PASS|FAIL)/.test(gateText), (gateText.match(/门禁 (PASS|FAIL[^\n]*)/) || [''])[0]);
  check('门禁列出六类分组', ['manifest', 'story', 'visual', 'image', 'audio', 'wording'].every((c) => gateText.includes(c)));
  check('门禁条目带跳转动作', /定位第|去看这页|去修/.test(gateText));
  await page.screenshot({ path: path.join(SHOT_DIR, 'gate.png'), fullPage: true });

  await page.locator('.nav-item', { hasText: '分镜' }).first().click();
  await page.waitForTimeout(600);
  const scriptText = await page.locator('body').innerText();
  check('分镜页有字数统计', /每页 ≤/.test(scriptText));
  check('分镜页有实时校验结果', /无问题|超|简体字|偏国语|句长/.test(scriptText));
  await page.screenshot({ path: path.join(SHOT_DIR, 'script.png'), fullPage: true });

  // 编辑旁白 → 800ms 防抖写回 pages.json（唯一事实源）
  const firstBox = page.locator('textarea').first();
  const original = await firstBox.inputValue();
  const probe = '冒烟测试旁白' + Date.now();
  await firstBox.fill(probe);
  await page.waitForTimeout(1600);
  const savedPages = await (
    await fetch('http://127.0.0.1:' + SIDE_PORT + '/project/' + encodeURIComponent(projName) + '/pages.json')
  ).json();
  check(
    '编辑后自动写回 pages.json',
    (savedPages.pages || []).some((p) => String(p.narration || '').includes(probe)),
    '第 1 页旁白已落盘'
  );
  await firstBox.fill(original);
  await page.waitForTimeout(1600);

  // 选项目录导入 → 生效清单多出条目并标出「自定义」
  const catText = JSON.stringify({
    version: 1,
    group: 'style',
    entries: [{ id: 'smoke-style', name: '冒烟画风', fit: '测试用', prompt: '仅用于冒烟测试的画风描述' }]
  });
  const imp = await (
    await fetch('http://127.0.0.1:' + SIDE_PORT + '/project/' + encodeURIComponent(projName) + '/catalog/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: catText, name: 'smoke-style', scope: 'project' })
    })
  ).json();
  check('选项目录导入成功', !!imp.ok, '来源 ' + imp.source + ' 新增 ' + (imp.added || []).join('、'));
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(900);
  const afterImport = await page.locator('body').innerText();
  check('导入后清单出现自定义条目', afterImport.includes('冒烟画风'));
  check('自定义条目带角标', /全局自定义|项目自定义/.test(afterImport));
  await page.screenshot({ path: path.join(SHOT_DIR, 'catalog.png'), fullPage: true });

  await page.locator('.nav-item', { hasText: '设置' }).first().click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(SHOT_DIR, 'settings.png'), fullPage: true });

  /* 写稿通道设置是全局一份：填一次 Key，切项目唔使再填 */
  await page.locator('.nav-item', { hasText: '分镜' }).first().click();
  await page.waitForTimeout(500);
  await page.locator('label', { hasText: '平台 API' }).first().click();
  await page.waitForTimeout(400);
  const keyInput = page.locator('input[placeholder="留空则不带鉴权头（本地模型常用）"]');
  if (await keyInput.count()) {
    await keyInput.fill('smoke-global-key');
    await page.waitForTimeout(700);
    const projSelect = page.locator('select').first();
    const names = await projSelect.locator('option').allTextContents();
    if (names.length > 1) {
      await projSelect.selectOption({ index: 1 });
      await page.waitForTimeout(1000);
      await page.locator('.nav-item', { hasText: '分镜' }).first().click();
      await page.waitForTimeout(500);
      const val = await keyInput.inputValue();
      check('写稿 Key 全局共用（切项目唔使再填）', val === 'smoke-global-key', '切到「' + names[1] + '」后 Key=' + (val || '(空)'));
      await projSelect.selectOption({ index: 0 });
      await page.waitForTimeout(800);
      await keyInput.fill('');
      await page.waitForTimeout(400);
    } else {
      check('写稿 Key 全局共用（切项目唔使再填）', false, '只有一个项目可切：' + names.join('/'));
    }
  } else {
    check('写稿 Key 全局共用（切项目唔使再填）', false, '找不到 API Key 输入框');
  }

  check('控制台零报错', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));
  check('页面无未捕获异常', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));

  await browser.close();
} catch (e) {
  check('冒烟过程无异常', false, e.message);
  if (typeof pageErrors !== 'undefined' && pageErrors.length) console.log('  pageerror: ' + pageErrors.slice(0, 2).join(' | '));
  if (typeof consoleErrors !== 'undefined' && consoleErrors.length) console.log('  console: ' + consoleErrors.slice(0, 3).join(' | '));
} finally {
  for (const p of procs) {
    try {
      p.kill('SIGTERM');
    } catch {
      /* ignore */
    }
  }
}

const failed = results.filter((r) => !r.ok);
console.log('');
console.log('冒烟通过 ' + (results.length - failed.length) + ' / ' + results.length + ' 项');
if (failed.length) {
  for (const f of failed) console.log('  - ' + f.name + ' ' + f.detail);
}
process.exit(failed.length ? 1 : 0);
