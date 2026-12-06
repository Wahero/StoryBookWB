#!/usr/bin/env node
/**
 * MiniMax 粤语配音适配器（t2a_v2）
 *
 * 用法：
 *   node adapters/minimax-tts.mjs --text "夜晚啦，小晴坐喺窗邊。" --out 01.mp3 [--voice Cantonese_GentleLady] [--speed 0.95] [--pitch 0]
 *
 * 用途：Windows 上没 Python 就装唔到 edge-tts 时，用呢个适配器照样出粤语配音。
 * 凭据从环境变量读（不落盘）：
 *   SB_IMAGE_API_KEY 或 MINIMAX_API_KEY   —— 与出图共用同一把 key
 *   SB_TTS_BASE_URL  默认 https://api.minimax.chat
 *   SB_TTS_MODEL    默认 speech-02-hd
 */
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
function opt(name, dflt) {
  const i = argv.indexOf('--' + name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt;
}
const text = opt('text', '');
const out = opt('out', '');
const voice = opt('voice', 'Cantonese_GentleLady');
const speed = Number(opt('speed', '0.95'));
const pitch = Number(opt('pitch', '0'));
const model = process.env.SB_TTS_MODEL || 'speech-02-hd';
const base = (process.env.SB_TTS_BASE_URL || 'https://api.minimax.chat').replace(/\/+$/, '');
const key = process.env.SB_IMAGE_API_KEY || process.env.MINIMAX_API_KEY || '';

if (!text) { console.error('缺少 --text'); process.exit(2); }
if (!out) { console.error('缺少 --out'); process.exit(2); }
if (!key) { console.error('缺少环境变量 SB_IMAGE_API_KEY（或 MINIMAX_API_KEY）'); process.exit(2); }

const res = await fetch(base + '/v1/t2a_v2', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
  body: JSON.stringify({
    model: model,
    text: text,
    stream: false,
    voice_setting: { voice_id: voice, speed: speed, vol: 1.0, pitch: pitch },
    audio_setting: { sample_rate: 32000, bitrate: 128000, format: 'mp3', channel: 1 }
  })
});
const body = await res.text();
if (!res.ok) { console.error('MiniMax 返回 HTTP ' + res.status + '：' + body.slice(0, 300)); process.exit(1); }
let data;
try { data = JSON.parse(body); } catch (e) { console.error('返回不是 JSON：' + body.slice(0, 200)); process.exit(1); }
const hex = data && data.data && data.data.audio;
if (!hex) {
  const st = data && data.base_resp ? (data.base_resp.status_msg + ' ' + (data.base_resp.status_code || '')) : '';
  console.error('MiniMax 没有返回音频：' + st + ' ' + body.slice(0, 200));
  process.exit(1);
}
const bin = Buffer.from(hex, 'hex');
fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
fs.writeFileSync(out, bin);
console.log(JSON.stringify({ ok: true, out: path.resolve(out), bytes: bin.length, voice: voice, model: model }));
