// 选项目录的落盘约定：目录位置、文件读写、原子写。
// 单独成模块是为了让「生效清单」（effective）也能用，而不必反向依赖 catalog。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { die } from './util.mjs';

export function globalCatalogDir() {
  return process.env.SB_CATALOG
    ? path.resolve(String(process.env.SB_CATALOG))
    : path.join(os.homedir(), '.storybook-studio', 'catalog');
}


export function projectCatalogDir(jobdir) { return jobdir ? path.join(jobdir, 'catalog') : null; }


export function catalogDirs(jobdir) {
  return { global: globalCatalogDir(), project: projectCatalogDir(jobdir) };
}


export function catalogFiles(dir) {
  if (!dir || !fs.existsSync(dir)) return [];
  let names = [];
  try { names = fs.readdirSync(dir); } catch (e) { return []; }
  return names.filter((n) => /^[^.].*\.json$/i.test(n)).sort().map((n) => path.join(dir, n));
}


export function readJsonFile(file) {
  try {
    const d = JSON.parse(fs.readFileSync(file, 'utf8'));
    return (d && typeof d === 'object' && !Array.isArray(d)) ? d : null;
  } catch (e) { return null; }
}


export function stripRuntime(e) {
  const o = {};
  Object.keys(e || {}).forEach((k) => {
    if (k === 'source' || k === 'overridable' || k === 'sourceFile' || k === 'op') return;
    o[k] = e[k];
  });
  return o;
}


export function writeFileAtomic(file, content) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, content);
  fs.renameSync(tmp, file);
}


export function resolveJobdir(o) {
  if (o && o.dir) {
    const d = path.resolve(String(o.dir));
    return fs.existsSync(d) ? d : null;
  }
  if (fs.existsSync(path.join(process.cwd(), 'pages.json'))) return process.cwd();
  let kids = [];
  try { kids = fs.readdirSync(process.cwd()); } catch (e) { return null; }
  const hit = kids.filter((n) => {
    try { return fs.statSync(path.join(process.cwd(), n)).isDirectory() && fs.existsSync(path.join(process.cwd(), n, 'pages.json')); }
    catch (e) { return false; }
  });
  return hit.length === 1 ? path.join(process.cwd(), hit[0]) : null;
}


export function catalogScopeDir(scope, jobdir) {
  if (scope === 'project') {
    if (!jobdir) die('项目级目录需要 --dir <JOBDIR>（当前目录里找不到唯一的任务目录）');
    return projectCatalogDir(jobdir);
  }
  return globalCatalogDir();
}


export function targetCatalogName(src) {
  const base = path.basename(src).replace(/\.[^.]+$/, '');
  return base + '.json';
}
