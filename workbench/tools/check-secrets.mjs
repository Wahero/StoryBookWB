#!/usr/bin/env node
/**
 * 密钥泄漏自检 —— 提交/推送前跑一次
 *
 *   node tools/check-secrets.mjs            # 扫当前目录（workbench）
 *   node tools/check-secrets.mjs <目录>     # 扫指定目录
 *
 * 找什么：
 *   - 形如 sk-xxxx（长度 ≥20）的字符串（OpenAI/DeepSeek/MiniMax 等风格）
 *   - .env / .sb-llm-key 等本地私密文件（本身不该进仓库）
 *   - 源码里硬编码的 apiKey / token / secret 赋值
 *
 * 退出码：0 = 干净；1 = 有发现（请处理后再提交）
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.argv[2] || process.cwd());
const SKIP_DIRS = ['node_modules', 'dist', '.git', '.workbench-data', '.vite', 'coverage'];
const MAX_BYTES = 2 * 1024 * 1024;

const findings = [];

function walk(dir, depth) {
  if (depth > 8) return;
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    return;
  }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (SKIP_DIRS.includes(e.name)) continue;
      walk(p, depth + 1);
      continue;
    }
    if (!e.isFile()) continue;
    const name = e.name.toLowerCase();

    // 1) 本地私密文件本身
    if (name === '.sb-llm-key' || name === '.env' || name.startsWith('.env.')) {
      if (!name.endsWith('.example')) {
        findings.push({ file: p, kind: '本地私密文件', detail: name });
        continue;
      }
    }
    if (/.(key|pem|p12|pfx)$/i.test(name)) {
      findings.push({ file: p, kind: '密钥文件', detail: name });
      continue;
    }

    // 2) 文本内容扫密钥样式
    let st = null;
    try { st = fs.statSync(p); } catch (e) { continue; }
    if (st.size > MAX_BYTES) continue;
    const ext = path.extname(name);
    const textLike = ['', '.txt', '.md', '.json', '.js', '.mjs', '.ts', '.tsx', '.jsx', '.env', '.cmd', '.ps1', '.sh', '.yml', '.yaml', '.html', '.css'];
    if (textLike.indexOf(ext) < 0) continue;
    let text = '';
    try { text = fs.readFileSync(p, 'utf8'); } catch (e) { continue; }
    const lines = text.split('\n');
    lines.forEach((line, i) => {
      const m = line.match(/sk-[A-Za-z0-9_\-]{20,}/g);
      if (m) {
        findings.push({ file: p, kind: '疑似 API key', detail: '第 ' + (i + 1) + ' 行：' + m[0].slice(0, 8) + '…（已打码）' });
      }
      const hard = line.match(/\b(api[_-]?key|apikey|access[_-]?token|secret[_-]?key|bearer)\b\s*[:=]\s*['\"][^'"\]{12,}['\"]/i);
      if (hard && !/\$\{|process\.env|process\.env|import\.meta\.env/i.test(line)) {
        findings.push({ file: p, kind: '硬编码凭据', detail: '第 ' + (i + 1) + ' 行' });
      }
    });
  }
}

walk(root, 0);

if (!findings.length) {
  console.log('✓ 未发现密钥泄漏：' + root);
  process.exit(0);
}
console.log('✗ 发现 ' + findings.length + ' 处疑似密钥/私密文件：');
for (const f of findings.slice(0, 40)) {
  console.log('   [' + f.kind + '] ' + path.relative(root, f.file) + '  ' + f.detail);
}
console.log('');
console.log('处理：把私密文件加进 .gitignore（.sb-llm-key / .env / *.key），并 git rm --cached 已误提交的文件。');
process.exit(1);
