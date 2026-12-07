// 自动发现 sb.mjs（技能包 CLI）—— sidecar 与 tools/doctor.mjs 共用同一份逻辑
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * 在若干个根目录附近找技能包的 sb.mjs。
 * 顺序：SB_CLI → 常见摆放位置 → node_modules → ~/StorybookStudio
 * @param {string[]} roots 根目录（通常是工作台目录）
 * @returns {string|null} 找到的绝对路径
 */
export function findCli(roots) {
  if (process.env.SB_CLI) {
    // 相對路徑一定要解析成絕對路徑再落手。
    // sidecar 執行指令時 cwd 會改成項目目錄（.workbench-data/projects/<專案>），
    // 相對路徑會跟住 cwd 飄走 —— 曾出現
    //   '...\projects\skills\storybook-studio\scripts\sb.mjs' → MODULE_NOT_FOUND。
    // 解析基準 = 進程啟動時的 cwd（= 工作台目錄），同原本 existsSync 的行為一致。
    const c = path.resolve(process.env.SB_CLI);
    try { return fs.existsSync(c) ? c : null; } catch { return null; }
  }
  const candidates = [];
  for (const root of roots) {
    candidates.push(
      path.join(root, 'node_modules', 'storybook-studio', 'scripts', 'sb.mjs'),
      path.resolve(root, 'skills/storybook-studio/scripts/sb.mjs'),
      path.resolve(root, 'storybook-studio/scripts/sb.mjs'),
      path.resolve(root, '../skills/storybook-studio/scripts/sb.mjs'),
      path.resolve(root, '../storybook-studio/scripts/sb.mjs'),
      path.resolve(root, '../../skills/storybook-studio/scripts/sb.mjs'),
      path.resolve(root, '../../.skills/storybook-studio/scripts/sb.mjs'),
      path.resolve(root, '../plugins/storybook-studio/skills/storybook-studio/scripts/sb.mjs')
    );
    let dir = path.resolve(root, '..');
    for (let i = 0; i < 4; i++) {
      candidates.push(
        path.join(dir, 'skills', 'storybook-studio', 'scripts', 'sb.mjs'),
        path.join(dir, 'storybook-studio', 'scripts', 'sb.mjs'),
        path.join(dir, '.skills', 'storybook-studio', 'scripts', 'sb.mjs')
      );
      const up = path.dirname(dir);
      if (up === dir) break;
      dir = up;
    }
  }
  candidates.push(path.join(os.homedir(), 'StorybookStudio', 'skills', 'storybook-studio', 'scripts', 'sb.mjs'));
  for (const c of candidates) {
    try { if (fs.existsSync(c)) return c; } catch { /* ignore */ }
  }
  // 兜底：舊插件目錄里自带技能副本 —— 兩種擺法都認（相容用，插件本身已棄用）
  //   A) <祖先>/plugin-storybook-studio/skills/<技能>/scripts/sb.mjs   （單個插件目錄）
  //   B) <祖先>/plugins/<插件>/skills/<技能>/scripts/sb.mjs              （插件集合目錄）
  for (const root of roots) {
    let dir = path.resolve(root, '..');
    for (let i = 0; i < 4; i++) {
      const bases = [path.join(dir, 'plugin-storybook-studio'), path.join(dir, 'plugins')];
      for (const base of bases) {
        // A) base 本身就是插件包
        try {
          const sdir = path.join(base, 'skills');
          if (fs.existsSync(sdir)) {
            for (const s of fs.readdirSync(sdir)) {
              const c = path.join(sdir, s, 'scripts', 'sb.mjs');
              if (fs.existsSync(c)) return c;
            }
          }
        } catch { /* ignore */ }
        // B) base 是插件集合
        try {
          if (!fs.existsSync(base)) continue;
          for (const p of fs.readdirSync(base)) {
            const sdir = path.join(base, p, 'skills');
            if (!fs.existsSync(sdir)) continue;
            for (const s of fs.readdirSync(sdir)) {
              const c = path.join(sdir, s, 'scripts', 'sb.mjs');
              if (fs.existsSync(c)) return c;
            }
          }
        } catch { /* ignore */ }
      }
      const up = path.dirname(dir);
      if (up === dir) break;
      dir = up;
    }
  }
  return null;
}

/** 列出所有候选路径（排查用） */
export function cliCandidates(roots) {
  const out = [];
  for (const root of roots) {
    out.push(path.resolve(root, 'skills/storybook-studio/scripts/sb.mjs'));
    out.push(path.resolve(root, '../skills/storybook-studio/scripts/sb.mjs'));
    out.push(path.resolve(root, 'storybook-studio/scripts/sb.mjs'));
    out.push(path.resolve(root, '../../skills/storybook-studio/scripts/sb.mjs'));
  }
  return out;
}
