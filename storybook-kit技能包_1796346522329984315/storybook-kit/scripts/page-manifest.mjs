import fs from 'fs';
import path from 'path';

export const MOODS = new Set(['gentle', 'playful', 'calm', 'dreamy', 'lullaby', 'cheerful']);

export function normalizePageNumber(value, index = 0) {
  const raw = value == null || String(value).trim() === '' ? String(index + 1) : String(value).trim();
  if (!/^\d+$/.test(raw)) throw new Error(`页号无效: ${raw}（应使用数字或两位页号，如 1 / 01）`);
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < 1 || n > 99) throw new Error(`页号超出范围: ${raw}（仅支持 1–99）`);
  return String(n).padStart(2, '0');
}

export function loadManifest(jobdir) {
  const manifestPath = path.join(jobdir, 'pages.json');
  if (!fs.existsSync(manifestPath)) throw new Error('缺少 pages.json；它是绘本页序、旁白和画面资源的唯一事实源');
  let conf;
  try {
    conf = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (err) {
    throw new Error(`pages.json 不是有效 JSON: ${err.message}`);
  }
  if (!Array.isArray(conf.pages) || conf.pages.length === 0) throw new Error('pages.json 的 pages 必须是非空数组');

  const seen = new Set();
  const pages = conf.pages.map((page, index) => {
    if (!page || typeof page !== 'object') throw new Error(`pages[${index}] 必须是对象`);
    const nn = normalizePageNumber(page.n, index);
    if (seen.has(nn)) throw new Error(`pages.json 存在重复页号: ${nn}`);
    seen.add(nn);
    return { ...page, nn, index };
  });

  return { conf, pages };
}

export function resolveAsset(jobdir, nn, ext) {
  const candidates = [`${nn}.${ext}`, `${Number(nn)}.${ext}`];
  for (const name of candidates) {
    const file = path.join(jobdir, name);
    if (fs.existsSync(file)) return file;
  }
  return null;
}

export function listAssets(jobdir, ext) {
  return fs.readdirSync(jobdir).filter((name) => new RegExp(`\\.${ext}$`, 'i').test(name)).sort();
}

export function pageAssetSummary(jobdir, pages, ext) {
  return pages.map((page) => ({ page, file: resolveAsset(jobdir, page.nn, ext) }));
}
