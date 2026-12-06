#!/usr/bin/env node
/**
 * 一键体检（唔使自己填 sb.mjs 路径）
 *
 *   node tools/doctor.mjs            # 体检
 *   node tools/doctor.mjs --install  # 体检 + 装缺失依赖（ffmpeg / edge-tts）
 *   node tools/doctor.mjs --where    # 只打印技能包路径与候选位置
 *
 * 找不到技能包时会如实说明，并列出「应该放在哪」—— 不会假装通过。
 */
import path from 'node:path';
import url from 'node:url';
import { spawnSync } from 'node:child_process';
import { findCli, cliCandidates } from '../sidecar/cli-path.mjs';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const args = process.argv.slice(2);
const cli = findCli([ROOT]);

console.log('工作台：' + ROOT);
console.log('技能包：' + (cli || '（未找到）'));

if (!cli) {
  console.log('');
  console.log('找不到技能包的 sb.mjs。请把 storybook-studio.zip 解压到下列任一位置：');
  for (const c of cliCandidates([ROOT])) console.log('  ' + c);
  console.log('');
  console.log('（解压后要保证 sb.mjs 在 skills\storybook-studio\scripts\ 里面，别多套一层目录）');
  process.exit(2);
}

if (args.includes('--where')) {
  console.log('');
  console.log('可以直接用这条命令体检：');
  console.log('  node "' + cli + '" doctor' + (args.includes('--install') ? ' --install' : ''));
  process.exit(0);
}

const r = spawnSync(process.execPath, [cli, 'doctor'].concat(args.includes('--install') ? ['--install'] : []), {
  stdio: 'inherit'
});
process.exit(r.status == null ? 1 : r.status);
