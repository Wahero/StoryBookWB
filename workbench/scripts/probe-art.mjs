import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SIDE = 5178, WEB = 5173;
const procs = [];
function start(cmd, args, env, label) {
  const p = spawn(cmd, args, { cwd: ROOT, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  p.stderr.on('data', (d) => process.stderr.write('[' + label + '] ' + d));
  procs.push(p); return p;
}
async function waitHttp(url, tries=80){for(let i=0;i<tries;i++){try{const r=await fetch(url);if(r.status<500)return true;}catch{}await new Promise(r=>setTimeout(r,250));}return false;}
const netLog = [];
try {
  start(process.execPath, [path.join(ROOT,'sidecar','server.mjs')], { SB_PORT: String(SIDE) }, 'sidecar');
  start(process.execPath, [path.join(ROOT,'node_modules','vite','bin','vite.js'), '--host','127.0.0.1','--port',String(WEB),'--strictPort'], {}, 'vite');
  await waitHttp('http://127.0.0.1:'+SIDE+'/health');
  await waitHttp('http://127.0.0.1:'+WEB+'/');
  const res = await (await fetch('http://127.0.0.1:'+SIDE+'/projects')).json();
  console.log('projects:', (res.projects||[]).map(p=>p.name+'('+p.pages+'p,'+p.artifacts+'a)').join(', '));
  const art = await (await fetch('http://127.0.0.1:'+SIDE+'/project/'+encodeURIComponent('縮圖測試')+'/artifacts')).json();
  console.log('artifacts.images =', JSON.stringify(art.images));
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
  page.on('console', m => { if (m.type()==='error') console.log('CONSOLE-ERR:', m.text()); });
  page.on('pageerror', e => console.log('PAGEERROR:', String(e)));
  page.on('response', r => { const u=r.url(); if (/artifact/.test(u)) netLog.push(r.status()+' '+u); });
  await page.goto('http://127.0.0.1:'+WEB+'/', { waitUntil: 'networkidle' });
  await page.waitForSelector('.nav-item', { timeout: 15000 });
  // 选项目
  const sel = page.locator('select').first();
  const opts = await sel.locator('option').allTextContents();
  console.log('select options:', opts.join(' | '));
  const target = opts.findIndex(o => o.includes('縮圖測試'));
  if (target >= 0) { await sel.selectOption({ index: target }); await page.waitForTimeout(1200); }
  await page.locator('.nav-item', { hasText: '画面' }).first().click();
  await page.waitForTimeout(1500);
  const cards = await page.locator('.page-grid .shot').count();
  const imgs = await page.locator('.page-grid .shot img').count();
  console.log('cards=', cards, 'imgs=', imgs);
  for (let i=0;i<cards;i++){
    const c = page.locator('.page-grid .shot').nth(i);
    const hasImg = await c.locator('img').count();
    const txt = (await c.innerText()).replace(/\n/g,' / ');
    let nat='';
    if (hasImg) { nat = await c.locator('img').evaluate(el => el.naturalWidth+'x'+el.naturalHeight+' complete='+el.complete+' src='+el.getAttribute('src')); }
    console.log('card'+i, 'img='+hasImg, nat, '|', txt.slice(0,80));
  }
  console.log('artifact network:', netLog.join(' ;; '));
  await page.screenshot({ path: path.join(ROOT,'.workbench-data','smoke','art-probe.png'), fullPage: true });
  await browser.close();
} catch(e){ console.log('ERR', e.message); }
finally { for (const p of procs) { try{p.kill('SIGTERM');}catch{} } }
