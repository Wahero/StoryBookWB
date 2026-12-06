#!/usr/bin/env node
/**
 * 端到端：网页点「排队给助手写稿」→ job 入队 → 助手接单 → 落盘 → 页面自动刷新
 *
 *   node scripts/smoke-queue.mjs
 *
 * 需要：sidecar（127.0.0.1:5178）+ vite dev（127.0.0.1:5173）在跑。
 * 这一段「接单」由本脚本模拟成插件扩展做的事（MCP 工具 claim / submit）。
 */
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const MCP_CLI = path.join(ROOT, 'tools', 'mcp-cli.mjs');

const SIDE = process.env.SB_PORT || '5178';
const WEB = process.env.SB_WEB_PORT || '5173';

function mcp(tool, args) {
  const out = execFileSync(process.execPath, [MCP_CLI, tool, JSON.stringify(args || {})], { encoding: 'utf8' });
  try { return JSON.parse(out); } catch { return out; }
}

const PAGES = [
  { n: 1, narration: '太陽落山喇。小烏鴉自己喺樹頂等媽媽返嚟。', visual: '一隻黑色嘅小烏鴉，圓圓嘅黑色身體，兩隻烏黑嘅翅膀，一對黃色嘅腳爪，橙黃色嘅尖嘴，圓碌碌嘅黑色眼仔，尾羽有三條短短嘅羽毛。小烏鴉企喺高樹嘅粗樹枝上面。' },
  { n: 2, narration: '風吹過樹葉，沙沙沙。小烏鴉嘅兩隻翅膀好想郁，但佢仲未識點樣飛。你猜佢飛得起唔？', visual: '一隻黑色嘅小烏鴉，圓圓嘅黑色身體，兩隻烏黑嘅翅膀，一對黃色嘅腳爪，橙黃色嘅尖嘴，圓碌碌嘅黑色眼仔，尾羽有三條短短嘅羽毛。小烏鴉企喺同一枝樹枝上面，兩隻翅膀張開少少。' },
  { n: 3, narration: '媽媽飛過嚟，教小烏鴉張開翅膀。媽媽話：跌低咗都要再試。', visual: '一隻黑色嘅小烏鴉，圓圓嘅黑色身體，兩隻烏黑嘅翅膀，一對黃色嘅腳爪，橙黃色嘅尖嘴，圓碌碌嘅黑色眼仔，尾羽有三條短短嘅羽毛。一隻大啲嘅黑色大烏鴉喺半空中張開兩隻長翅膀。' },
  { n: 4, narration: '小烏鴉一飛就上咗天。你同小烏鴉一齊張開翅膀，試下飛一飛？', visual: '一隻黑色嘅小烏鴉，圓圓嘅黑色身體，兩隻烏黑嘅翅膀，一對黃色嘅腳爪，橙黃色嘅尖嘴，圓碌碌嘅黑色眼仔，尾羽有三條短短嘅羽毛。小烏鴉喺橙紅色嘅晚霞天空飛緊。' }
];

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail: detail || '' });
  console.log((ok ? '  ✓ ' : '  ✗ ') + name + (detail ? '  → ' + detail : ''));
}

const browser = await chromium.launch();
const page = await browser.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });

try {
  await page.goto('http://127.0.0.1:' + WEB, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);

  await page.locator('.nav-item', { hasText: '分镜' }).first().click();
  await page.waitForTimeout(700);
  const rowsBefore = await page.locator('textarea').count();
  const firstBefore = await page.locator('textarea').first().evaluate((el) => el.value);

  // 1) 网页按「排队给助手写稿」
  await page.locator('input[placeholder="例：小蝸牛搬家"]').fill('网页排队自检');
  await page.locator('button', { hasText: '排队给助手写稿' }).first().click();
  await page.waitForTimeout(1500);
  const body1 = await page.locator('body').innerText();
  check('网页点按钮 → 已入队', /已入队/.test(body1), (body1.match(/已入队[^\n]{0,40}/) || [''])[0]);
  check('页面显示任务状态卡', /排队中，等助手接单/.test(body1));

  // 2) 从队列取 job id（模拟插件扩展做的事）
  const jobs = mcp('sb_draft_jobs', { status: 'pending' });
  const job = (jobs.jobs || []).find((j) => j.title === '网页排队自检');
  check('job 已进 MCP 队列', !!job, job ? job.id : '队列里没找到');
  if (!job) throw new Error('队列里没有新任务');

  // 3) 领取 → 交稿
  mcp('sb_draft_claim', { job_id: job.id, agent: 'storybook-studio-worker' });
  const submitted = mcp('sb_draft_submit', { job_id: job.id, pages: PAGES });
  check('交稿成功（写进 pages.json）', submitted.ok === true, 'pages=' + submitted.pages + ' gate.pass=' + submitted.gate.pass);

  // 4) 页面应自动刷新（轮询 job → done → reloadPages）
  await page.waitForTimeout(4500);
  const body2 = await page.locator('body').innerText();
  check('页面自动显示「已交稿并落盘」', /已交稿并落盘/.test(body2));
  const rowsAfter = await page.locator('textarea').count();
  const values = await page.locator('textarea').evaluateAll((els) => els.map((e) => e.value));
  const newLine = '你同小烏鴉一齊張開翅膀';
  check('分镜行数一致（4 页 = 8 个字段框）', rowsAfter === rowsBefore, rowsBefore + ' → ' + rowsAfter);
  check('分镜内容已刷新为新稿', values.join('\n').includes(newLine), '第 1 页现为：' + String(values[0] || '').slice(0, 18) + '…');
  check('旧稿已被替换', !String(firstBefore || '').includes(newLine), '刷新前第 1 页：' + String(firstBefore || '').slice(0, 18) + '…');

  check('控制台零报错', errs.length === 0, errs.slice(0, 2).join(' | '));
} catch (e) {
  check('流程无异常', false, e.message);
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.ok);
console.log('');
console.log('队列闭环通过 ' + (results.length - failed.length) + ' / ' + results.length + ' 项');
process.exit(failed.length ? 1 : 0);
