#!/usr/bin/env node
// 生成单文件互动有声绘本 HTML（封面+翻页+自动朗读+重读+进度点，图音全 base64 内嵌）
// 用法: node build-html.mjs --jobdir <JOBDIR> [--title "<标题>"] [--out 默认 <主题>.html]
// 前置: JOBDIR 有 pages.json、NN.jpg（若无 jpg 会自动用 NN.png，体积更大）、NN.mp3
import os from 'node:os';
import fs from 'fs';
import path from 'path';
import { listAssets, loadManifest, resolveAsset } from './page-manifest.mjs';

const args = process.argv.slice(2);
function argVal(name, def) { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : def; }
const jobdirArg = argVal('--jobdir');
if (!jobdirArg || !fs.existsSync(jobdirArg)) { console.error('用法: node build-html.mjs --jobdir <JOBDIR> [--title 标题] [--out 输出路径]'); process.exit(1); }
const jobdir = path.resolve(jobdirArg);
let manifest;
try { manifest = loadManifest(jobdir); } catch (err) { console.error('[error] pages.json 校验失败: ' + err.message); process.exit(2); }
const { conf, pages: manifestPages } = manifest;
const title = argVal('--title', conf.title || '有声绘本');
// 默认输出名 = 主题名（非法文件名字符清洗）
const sanitizeName = (s) => String(s).replace(/[\\\/:*?"<>|]/g, '').replace(/\s+/g, '').trim() || '有声绘本';
const out = path.resolve(argVal('--out', path.join(jobdir, sanitizeName(conf.title || '有声绘本') + '.html')));

const b64 = (p) => fs.readFileSync(p).toString('base64');
const escapeHtml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const safeJsonForScript = (value) => JSON.stringify(value)
  .replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026')
  .replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const titleHtml = escapeHtml(title);
// 拼音注音（pinyin-pro 多音字消歧；缺失时降级为纯文本）
let pinyinFn = null;
try {
  const { createRequire } = await import('module');
  const wsRequire = createRequire(os.homedir() + '/.workbuddy/binaries/node/workspace/node_modules/');
  ({ pinyin: pinyinFn } = wsRequire('pinyin-pro'));
} catch { /* 降级 */ }
const isHanzi = (ch) => /[\u4e00-\u9fff]/.test(ch);
function rubyHtml(text) {
  if (!pinyinFn) return null;
  let py = [];
  try { py = pinyinFn(text, { type: 'array', toneType: 'symbol', nonZh: 'consecutive' }); } catch { return null; }
  if (!py || py.length !== [...text].length) return null;
  const chars = [...text];
  return chars.map((ch, i) => (isHanzi(ch) ? `<ruby>${escapeHtml(ch)}<rt>${escapeHtml(py[i])}</rt></ruby>` : escapeHtml(ch))).join('');
}
const pages = manifestPages.map((p) => {
  const img = resolveAsset(jobdir, p.nn, 'jpg') || resolveAsset(jobdir, p.nn, 'png');
  if (!img) {
    const present = listAssets(jobdir, 'jpg').concat(listAssets(jobdir, 'png'));
    throw new Error(`第 ${p.nn} 页找不到画面文件（期望 ${p.nn}.jpg 或 ${p.nn}.png）。JOBDIR 内实际图片：${present.length ? present.join('、') : '（一张都没有）'}`);
  }
  const mime = /\.jpe?g$/i.test(img) ? 'image/jpeg' : 'image/png';
  const audio = resolveAsset(jobdir, p.nn, 'mp3');
  // 多角色标记【角色】只用于配音分派，展示与注音前清洗
  const cleanText = String(p.narration || '').replace(/【[^】]+】/g, '').replace(/\s+/g, ' ').trim();
  return {
    n: p.nn,
    text: cleanText,
    ruby: rubyHtml(cleanText),
    img: `data:${mime};base64,${b64(img)}`,
    audio: audio ? `data:audio/mpeg;base64,${b64(audio)}` : null,
  };
});

const DATA = safeJsonForScript({ title: String(title), pages });

const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${titleHtml} · 有声绘本</title>
<style>
  * { margin:0; padding:0; box-sizing:border-box; -webkit-tap-highlight-color:transparent; }
  body {
    font-family: "PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;
    background: linear-gradient(180deg,#FFF3D6 0%,#FFE9C2 60%,#FFDFAD 100%);
    min-height:100vh; display:flex; flex-direction:column; align-items:center;
    padding: 14px 12px 28px;
  }
  .book {
    width:100%; max-width:900px; background:#FFFDF7;
    border-radius:26px; box-shadow:0 14px 40px rgba(180,120,40,.25);
    overflow:hidden; border:3px solid #FFD98E;
  }
  .topbar {
    display:flex; align-items:center; justify-content:space-between;
    padding:14px 20px; background:#FF9F43; color:#fff;
  }
  .topbar h1 { font-size:clamp(17px,3.4vw,24px); letter-spacing:1px; text-shadow:0 1px 2px rgba(0,0,0,.15); }
  .pagenum { background:rgba(255,255,255,.25); padding:4px 14px; border-radius:999px; font-size:14px; font-weight:600; }
  .stage { position:relative; background:#FFF8E7; }
  .stage img { display:block; width:100%; aspect-ratio:16/9; object-fit:contain; background:#FFF8E7; user-select:none; }
  .navarrow {
    position:absolute; top:50%; transform:translateY(-50%);
    width:52px; height:52px; border-radius:50%; border:none; cursor:pointer;
    background:rgba(255,255,255,.85); color:#E86A17; font-size:26px; font-weight:bold;
    box-shadow:0 4px 12px rgba(0,0,0,.18); transition:.15s;
  }
  .navarrow:hover { background:#fff; transform:translateY(-50%) scale(1.08); }
  .navarrow:disabled { opacity:.25; cursor:default; }
  #prev { left:12px; } #next { right:12px; }
  .textbar {
    padding:16px 22px 14px; min-height:76px; display:flex; align-items:center; justify-content:center;
    font-size:clamp(18px,3.6vw,25px); color:#5B3A12; font-weight:600; text-align:center; line-height:1.5;
  }
  .textbar ruby { ruby-align:center; }
  .textbar .saywrap { min-width:0; overflow-wrap:break-word; word-break:break-word; }
  .textbar ruby rt { font-size:.45em; color:#C98A2D; font-weight:500; letter-spacing:.05em; }
  .controls {
    display:flex; gap:12px; justify-content:center; align-items:center;
    padding:6px 16px 18px; flex-wrap:wrap;
  }
  .btn {
    border:none; cursor:pointer; border-radius:999px; padding:11px 22px;
    font-size:16px; font-weight:700; color:#fff; background:#FF9F43;
    box-shadow:0 4px 0 #E07B1F; transition:.12s; font-family:inherit;
  }
  .btn:active { transform:translateY(3px); box-shadow:0 1px 0 #E07B1F; }
  .btn.playing { background:#54B86A; box-shadow:0 4px 0 #3B9450; }
  .btn.ghost { background:#FFF; color:#E86A17; border:2px solid #FFC978; box-shadow:none; }
  .dots { display:flex; gap:7px; justify-content:center; padding:0 16px 20px; flex-wrap:wrap; }
  .dot { width:11px; height:11px; border-radius:50%; background:#FFDFAE; cursor:pointer; transition:.15s; border:none; }
  .dot.on { background:#FF7F27; transform:scale(1.35); }
  .tip { color:#A97B3F; font-size:13px; padding-bottom:14px; text-align:center; }
  @media (max-width:600px){ .navarrow{ width:42px;height:42px;font-size:20px; } }
</style>
</head>
<body>
  <div class="book">
    <div class="topbar">
      <h1>📚 ${titleHtml}</h1>
      <div class="pagenum" id="pagenum">封面</div>
    </div>
    <div class="stage">
      <img id="pic" alt="绘本画面">
      <button class="navarrow" id="prev">‹</button>
      <button class="navarrow" id="next">›</button>
    </div>
    <div class="textbar" id="say"></div>
    <div id="soundtip" style="display:none;font-size:14px;color:#B4762F;background:#FFF3D6;border:1px solid #E8C98A;border-radius:10px;padding:6px 14px;margin:4px 16px 0;">🔊 浏览器拦截了自动播放——点一下页面任意位置即可开始朗读</div>
    <div class="controls">
      <button class="btn" id="autoplay">▶ 自动朗读</button>
      <button class="btn ghost" id="replay">🔁 重读本页</button>
    </div>
    <div class="dots" id="dots"></div>
    <div class="tip">点箭头或按 ← → 翻页 · 自动朗读会一页一页读给小朋友听</div>
  </div>
<script>
const DATA = ${DATA};
const PAGES = DATA.pages;
let idx = -1;            // -1 = 封面
let auto = false, timer = null;
const $ = id => document.getElementById(id);
const audio = new Audio();
audio.preload = 'auto';
// 图片真实比例自适应（横版/竖版/方版都正确显示）
$('pic').addEventListener('load', function(){ if(this.naturalWidth && this.naturalHeight) this.style.aspectRatio = this.naturalWidth+' / '+this.naturalHeight; });

const dots = $('dots');
PAGES.forEach((p,i)=>{ const d=document.createElement('button'); d.className='dot'; d.title='第'+(i+1)+'页'; d.onclick=()=>go(i); dots.appendChild(d); });

function render(){
  if(idx===-1){
    $('pic').src = PAGES[0].img; $('pic').style.opacity=.45; $('pic').style.filter='blur(2px)';
    $('say').innerHTML = '<span class="saywrap">📖 <b>'+DATA.title+'</b><br><span style="font-size:16px;font-weight:500;color:#B4762F">一个让小朋友咯咯笑的小故事</span></span>';
    $('pagenum').textContent='封面'; $('prev').disabled=true; $('next').disabled=false;
  } else {
    const p = PAGES[idx];
    $('pic').src = p.img; $('pic').style.opacity=1; $('pic').style.filter='none';
    if (p.ruby) { $('say').innerHTML = '<span class="saywrap">' + p.ruby + '</span>'; }
    else { const s = document.createElement('span'); s.className = 'saywrap'; s.textContent = p.text; $('say').replaceChildren(s); }
    $('pagenum').textContent = '第 '+(idx+1)+' / '+PAGES.length+' 页';
    $('prev').disabled = (idx===0); $('next').disabled = (idx===PAGES.length-1);
  }
  [...dots.children].forEach((d,i)=>d.classList.toggle('on', i===idx));
}
function stopAudio(){ audio.pause(); audio.currentTime=0; }
function go(i){
  if(i>=PAGES.length){ stopAuto(); idx=PAGES.length-1; render();
    $('say').innerHTML='<span class="saywrap">🎉 故事讲完啦！<span style="font-size:16px;font-weight:500;color:#B4762F">点「自动朗读」再听一遍吧</span></span>'; return; }
  idx = Math.max(-1, Math.min(PAGES.length-1, i));
  stopAudio(); render();
  if(auto){ clearTimeout(timer); playCurrent(); }
}
let pendingResume = false;
function showTip(){ const s=document.getElementById('soundtip'); if(s) s.style.display='block'; }
function hideTip(){ const s=document.getElementById('soundtip'); if(s) s.style.display='none'; }
function playAudio(){
  audio.play().then(()=>{ hideTip(); }).catch(()=>{
    pendingResume = true; showTip();
  });
}
// 浏览器自动播放拦截后的自愈：用户点击页面任意位置即恢复朗读
document.addEventListener('pointerdown', ()=>{
  if(!pendingResume) return;
  pendingResume = false; hideTip();
  if(auto) playCurrent(); else playAudio();
});
function playCurrent(){
  if(idx<0){ go(0); return; }
  const p = PAGES[idx];
  stopAudio();
  if(!p.audio){ if(auto){ timer=setTimeout(()=>go(idx+1), 900); } return; }
  audio.src = p.audio;
  playAudio();
  audio.onended = ()=>{ if(auto){ timer=setTimeout(()=>go(idx+1), 900); } };
}
function startAuto(){ auto=true; $('autoplay').textContent='⏸ 暂停朗读'; $('autoplay').classList.add('playing');
  if(idx===-1) go(0); else playCurrent(); }
function stopAuto(){ auto=false; clearTimeout(timer); stopAudio();
  $('autoplay').textContent='▶ 自动朗读'; $('autoplay').classList.remove('playing'); }
$('autoplay').onclick = ()=> auto ? stopAuto() : startAuto();
$('replay').onclick = ()=>{ if(idx<0){ startAuto(); return; } const wasAuto=auto; stopAuto(); auto=wasAuto; playCurrent(); };
$('prev').onclick = ()=> go(idx-1);
$('next').onclick = ()=> go(idx+1);
$('pic').onclick = ()=> go(idx+1);
document.addEventListener('keydown', e=>{
  if(e.key==='ArrowRight'||e.key===' ') go(idx+1);
  if(e.key==='ArrowLeft') go(idx-1);
});
render();
</script>
</body>
</html>`;

fs.writeFileSync(out, html);
console.log(JSON.stringify({ ok: true, out, sizeBytes: fs.statSync(out).size, pages: pages.length }));
