// 生效清单：内置 + 全局 catalog + 项目 catalog 的三层合并结果，以及基于它的查表。
// 规格常量在 options.mjs，落盘约定在 catalog-io.mjs —— 这里不依赖 catalog，避免成环。
import { die } from './util.mjs';
import { ASPECTS, RES, STYLES, STYLE_ALIAS, AGE_BANDS, SCALE_LIMITS, CAT_GROUPS, CAT_GROUP_NAMES,
  aspectEntries, styleEntries, bgmEntries, voiceEntries, soundEntries, formatEntries } from './options.mjs';
import { globalCatalogDir, projectCatalogDir, catalogDirs, catalogFiles, readJsonFile, stripRuntime } from './catalog-io.mjs';

export function builtinCatalog() {
  // 内置条目的拼装统一放在 options.mjs，这里只补运行时的来源标记
  const B = (o) => Object.assign({ source: 'builtin', overridable: true, sourceFile: 'builtin' }, o);
  return {
    aspect: aspectEntries().map(B),
    style: styleEntries().map(B),
    bgm: bgmEntries().map(B),
    voice: voiceEntries().map(B),
    sound: soundEntries().map(B),
    format: formatEntries().map(B)
  };
}


export function builtinLayer() {
  const builtin = builtinCatalog();
  const docs = [];
  CAT_GROUP_NAMES.forEach((g) => docs.push({ file: 'builtin', doc: { version: 1, groups: { [g]: builtin[g].map(stripRuntime) } } }));
  return { scope: 'builtin', dir: null, docs: docs };
}


export function userLayers(jobdir) {
  const dirs = catalogDirs(jobdir);
  const out = [];
  [['global', dirs.global], ['project', dirs.project]].forEach((pair) => {
    const scope = pair[0], dir = pair[1];
    const docs = [];
    catalogFiles(dir).forEach((f) => {
      const d = readJsonFile(f);
      if (d) docs.push({ file: f, doc: d });
    });
    out.push({ scope: scope, dir: dir, docs: docs });
  });
  return out;
}


export function computeEffective(layers) {
  const maps = {};
  CAT_GROUP_NAMES.forEach((g) => { maps[g] = new Map(); });
  layers.forEach((layer) => {
    layer.docs.forEach((d) => {
      const pairs = [];
      if (d.doc.group && Array.isArray(d.doc.entries)) pairs.push([d.doc.group, d.doc.entries]);
      if (d.doc.groups && typeof d.doc.groups === 'object' && !Array.isArray(d.doc.groups)) {
        Object.keys(d.doc.groups).forEach((g) => pairs.push([g, d.doc.groups[g]]));
      }
      pairs.forEach((pair) => {
        const g = pair[0], entries = pair[1];
        if (!maps[g]) return;
        (Array.isArray(entries) ? entries : []).forEach((e) => {
          if (!e || typeof e !== 'object' || Array.isArray(e)) return;
          const id = String(e.id || '');
          if (!id) return;
          if (e.op === 'remove') { maps[g].delete(id); return; }
          const merged = Object.assign({}, maps[g].get(id) || {});
          Object.keys(e).forEach((k) => {
            if (k === 'op' || k === 'source' || k === 'overridable' || k === 'sourceFile') return;
            if (e[k] === undefined) return;
            merged[k] = e[k];
          });
          merged.source = layer.scope;
          merged.overridable = (layer.scope === 'builtin');
          merged.sourceFile = d.file;
          maps[g].set(id, merged);
        });
      });
    });
  });
  return maps;
}


export const CAT_MAP_CACHE = {};

export function catalogCacheClear() {
  Object.keys(CAT_MAP_CACHE).forEach((k) => delete CAT_MAP_CACHE[k]);
}

export function effectiveMaps(jobdir) {
  const key = jobdir || '';
  if (CAT_MAP_CACHE[key]) return CAT_MAP_CACHE[key];
  const maps = computeEffective([builtinLayer()].concat(userLayers(jobdir)));
  CAT_MAP_CACHE[key] = maps;
  return maps;
}


export function effectiveItems(maps, group) {
  return maps && maps[group] ? Array.from(maps[group].values()) : [];
}


export function catalogSpecJson(jobdir, only) {
  const maps = effectiveMaps(jobdir);
  const groups = {};
  CAT_GROUP_NAMES.forEach((g) => {
    if (only && only !== g) return;
    groups[g] = { label: CAT_GROUPS[g].label, items: effectiveItems(maps, g) };
  });
  const res = { version: 1, generatedFrom: 'sb.mjs' };
  if (only) res.group = only;
  res.groups = groups;
  res.meta = {
    ageBands: Object.keys(AGE_BANDS).map((k) => ({
      id: k, sentence: AGE_BANDS[k].sentence, chars: AGE_BANDS[k].chars, pages: AGE_BANDS[k].pages, rate: AGE_BANDS[k].rate
    })),
    // 规模控制：总页数与每页字数的取值范围（与 pages.json 的 page_count / chars_per_page 对应）
    scale: { pages: SCALE_LIMITS.pages, chars: SCALE_LIMITS.chars },
    defaults: { lang: 'yue', pinyin: false, bgmVolume: 0.10 }
  };
  return res;
}


export function styleEntry(id, dir) {
  if (STYLES[id]) return Object.assign({ id: id }, STYLES[id]);
  const e = effectiveMaps(dir).style.get(id);
  return e || null;
}


export function aspectEntry(id, dir) {
  if (ASPECTS[id]) return { id: id, label: ASPECTS[id].label, ratio: ASPECTS[id].ratio };
  const e = effectiveMaps(dir).aspect.get(id);
  return e ? { id: id, label: e.name || e.id, ratio: Number(e.ratio) } : null;
}


export function voiceEntry(id, dir) {
  const e = effectiveMaps(dir).voice.get(id);
  if (!e) return null;
  return { voice: e.voice, rate: e.rate || '0%', pitch: e.pitch || '+0Hz' };
}


// 查生效清单里的某一条
export function lookupEntry(group, id, dir) {
  const maps = effectiveMaps(dir);
  const m = maps[group];
  return m ? (m.get(id) || null) : null;
}

export function resolveStyleId(id, dir) {
  const s = String(id || '').trim();
  if (STYLES[s]) return s;
  const a = STYLE_ALIAS[s];
  if (a && STYLES[a]) return a;
  // catalog 导入的自定义画风（项目级传 dir，全局级传 null）
  if (dir !== undefined && lookupEntry('style', s, dir)) return s;
  return null;
}


export function sizeOf(cfg, dir) {
  const a = RES[cfg.resolution || '720p'];
  const s = a && a[cfg.aspect || 'horizontal'];
  if (s) return s;
  // catalog 导入的自定义画幅：按 720p / 1080p 两档取像素
  const e = dir ? lookupEntry('aspect', cfg.aspect, dir) : null;
  if (e) {
    const w = cfg.resolution === '1080p' ? e.w1080 : e.w720;
    const h = cfg.resolution === '1080p' ? e.h1080 : e.h720;
    if (w && h) return [Number(w), Number(h)];
  }
  die('未知画幅/分辨率: ' + cfg.aspect + ' / ' + cfg.resolution);
}
