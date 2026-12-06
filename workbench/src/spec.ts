/**
 * 选项目录（spec）的读取小工具
 * 所有清单都来自接口，这里只做查找，不内置任何选项。
 */
import type { AgeBand, PagesConfig, SpecDoc, SpecItem } from './types';

export function groupItems(spec: SpecDoc | null, group: string): SpecItem[] {
  const g = spec?.groups?.[group];
  return g && Array.isArray(g.items) ? g.items : [];
}

export function findItem(spec: SpecDoc | null, group: string, id: string | undefined | null): SpecItem | undefined {
  if (!id) return undefined;
  return groupItems(spec, group).find((x) => x.id === id);
}

export function ageBands(spec: SpecDoc | null): AgeBand[] {
  return spec?.meta?.ageBands || [];
}

export function bandOf(spec: SpecDoc | null, id: string | undefined | null): AgeBand | undefined {
  return ageBands(spec).find((b) => b.id === id);
}

/** 每页字数上限：pages.json 的显式值优先，其次年龄段建议。 */
export function charsLimit(spec: SpecDoc | null, cfg: PagesConfig | null): number {
  if (cfg?.chars_per_page) return cfg.chars_per_page;
  return bandOf(spec, cfg?.age_band)?.chars || 0;
}

/** 总页数：pages.json 的显式值优先，其次年龄段建议区间。 */
export function targetPages(cfg: PagesConfig | null): number | null {
  return cfg?.page_count ?? null;
}

export function pageRange(spec: SpecDoc | null, cfg: PagesConfig | null): [number, number] | null {
  const b = bandOf(spec, cfg?.age_band);
  return b ? b.pages : null;
}

export function isYue(cfg: PagesConfig | null): boolean {
  return (cfg?.lang || 'yue') !== 'zh';
}

/** 当前语言下可用的音色条目。 */
export function voiceItems(spec: SpecDoc | null, lang: string): SpecItem[] {
  const want = lang === 'zh' ? 'zh-CN' : 'zh-HK';
  return groupItems(spec, 'voice').filter((v) => !v.lang || v.lang === want);
}

/** 切换语言时按 id 找对应音色（旁白 → 旁白_zh）。 */
export function voiceForLang(spec: SpecDoc | null, id: string, lang: string): SpecItem | undefined {
  const want = lang === 'zh' ? 'zh-CN' : 'zh-HK';
  const list = groupItems(spec, 'voice');
  const exact = list.find((v) => v.id === id && (!v.lang || v.lang === want));
  if (exact) return exact;
  const alt = lang === 'zh' ? id + '_zh' : id.replace(/_zh$/, '');
  return list.find((v) => v.id === alt && (!v.lang || v.lang === want));
}

/** 产物文件名：01.png / 01.mp3 */
export function artifactName(n: number, ext: string): string {
  return String(n).padStart(2, '0') + ext;
}

/** 估算朗读时长（秒）：粤语约 0.34 字/秒。 */
export function estimateDuration(chars: number, yue: boolean): number {
  return Math.round(chars * (yue ? 0.34 : 0.28) * 10) / 10;
}
