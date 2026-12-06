#!/usr/bin/env node
// 措辞合规扫描器：执行「对外措辞客观化」全局铁律。
// 扫描对象：包内全部 .md / .json 文本文件（跳过本文件与 node_modules）。
// 检查模式：①黑话与个人化枚举词表 ②开发过程标记（版本号/变更标记/日期戳）——用正则模式而非纯枚举，防止清单外形态漏检。
// 用法: node check_wording.mjs <包根目录>   （exit 0=通过，exit 1=发现违规，违规明细打印）
import fs from 'fs';
import path from 'path';

const root = process.argv[2] ? path.resolve(process.argv[2]) : process.cwd();
const selfWords = (process.argv[3] || '').split(',').filter(Boolean); // 包名/skill 名等合法自引用（逗号分隔）
if (!fs.existsSync(root)) { console.error('用法: node check_wording.mjs <包根目录>'); process.exit(2); }

const ENUM_BAD = [
  '嘟嘟', '狐狸导演', 'fun-picturebook', 'picturebook-kit', '兜底', '偷懒', '翻倍炸弹', '自检口令',
  '我们专家', '内部版', '对内', '开发时', '踩坑记录', '实战迭代', '实战沉淀', '实测踩坑',
  '上一版', '旧版', '本次开发', '开发组', '子 agent', '主线程',
];
const PATTERNS = [
  { re: /\bv\d+(\.\d+)*\b/g, label: '版本号标记（如 v2）——交付文档只写事实，不写演变' },
  { re: /TODO|FIXME|XXX(?!X)/g, label: '未完成标记 TODO/FIXME' },
  { re: /20\d{2}-\d{2}-\d{2}/g, label: '具体日期戳（开发过程叙事）' },
];

let hits = 0;
function scanFile(f) {
  const rel = path.relative(root, f);
  const t = fs.readFileSync(f, 'utf8');
  const lines = t.split('\n');
  const report = (msg) => { console.log(`  ✗ ${rel}: ${msg}`); hits++; };
  for (const bad of ENUM_BAD) {
    if (selfWords.some((w) => bad.includes(w) || w.includes(bad))) continue; // 合法自引用豁免
    let li = 0;
    for (const line of lines) { li++; if (line.includes(bad)) report(`L${li} 禁用词「${bad}」`); }
  }
  const isReadmeHead = /README\.md$/i.test(rel); // README 首行产品版本号（如 v1.1.0）为产品文档惯例，豁免
  for (const { re, label } of PATTERNS) {
    re.lastIndex = 0;
    let m; let li = 0;
    for (const line of lines) {
      li++;
      if (isReadmeHead && li === 1) continue;
      re.lastIndex = 0;
      while ((m = re.exec(line))) report(`L${li} ${label}：「${m[0]}」`);
    }
  }
}

function walk(d) {
  for (const f of fs.readdirSync(d)) {
    if (f === 'node_modules' || f === '.codebuddy-plugin' || f === 'check_wording.mjs') continue;
    const p = path.join(d, f);
    const s = fs.statSync(p);
    if (s.isDirectory()) walk(p);
    else if (/\.(md|json)$/.test(f)) scanFile(p);
  }
}
walk(root);
console.log(hits === 0 ? '措辞合规扫描通过（0 违规）' : `措辞合规扫描发现 ${hits} 处违规`);
process.exit(hits === 0 ? 0 : 1);
