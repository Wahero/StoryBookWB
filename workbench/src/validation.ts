/**
 * 前端实时校验（FR-1.4）
 *
 * 规则来自接口：句长/每页字数上限来自 spec.meta.ageBands，
 * 简体字与国语词表来自 GET /spec?what=wording（sidecar 侧的 CLI 规则镜像）。
 * 这里只是提前把问题摆出来，**以 CLI check 为准**。
 */
import type { AgeBand, WordingRules } from './types';

export interface PageIssue {
  sev: 'FAIL' | 'WARN';
  msg: string;
}

export interface ValidationContext {
  band?: AgeBand;
  charsLimit: number;
  isYue: boolean;
  rules?: WordingRules | null;
}

/** 与 sb.mjs 一致的字数口径：去掉【角色】标记与标点。 */
export function countChars(text: string): number {
  return String(text || '')
    .replace(/【[^】]*】/g, '')
    .replace(/[\s,，。！？；：、…"'"'()（）\-—]/g, '')
    .length;
}

/** 按句末标点切句。 */
export function splitSentences(text: string): string[] {
  return String(text || '')
    .split(/(?<=[。！？；…!?;])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function simplifiedHits(text: string, rules?: WordingRules | null): string[] {
  const set = new Set(rules?.simpOnly || []);
  const chars = String(text || '').match(/[\u4e00-\u9fa5]/g) || [];
  return Array.from(new Set(chars.filter((c) => set.has(c))));
}

export function yueWordHits(text: string, rules?: WordingRules | null): [string, string][] {
  const list = rules?.yueWords || [];
  const t = String(text || '');
  return list.filter((w) => t.includes(w[0]));
}

/** 校验一页旁白，返回问题列表。 */
export function validateNarration(narration: string, ctx: ValidationContext): PageIssue[] {
  const issues: PageIssue[] = [];
  const text = String(narration || '');
  if (!text.trim()) {
    issues.push({ sev: 'FAIL', msg: '缺 narration（旁白）' });
    return issues;
  }
  const limit = ctx.band?.sentence || 0;
  if (limit) {
    for (const s of splitSentences(text)) {
      if (s.length > limit) {
        issues.push({ sev: 'WARN', msg: '句长 ' + s.length + ' > ' + (ctx.band?.id || '') + ' 档上限 ' + limit });
      }
    }
  }
  const chars = countChars(text);
  if (ctx.charsLimit && chars > ctx.charsLimit) {
    issues.push({ sev: 'WARN', msg: '每页文字 ' + chars + ' 字 > 上限 ' + ctx.charsLimit + ' 字' });
  }
  if (ctx.isYue && ctx.rules) {
    const simp = simplifiedHits(text, ctx.rules);
    if (simp.length) {
      issues.push({ sev: 'WARN', msg: '旁白含简体字「' + simp.slice(0, 4).join('、') + '」→ 粤语稿用繁体' });
    }
    const yue = yueWordHits(text, ctx.rules);
    if (yue.length) {
      issues.push({
        sev: 'WARN',
        msg: '旁白用词偏国语：' + yue.slice(0, 4).map((h) => h[0] + '→' + h[1]).join('、')
      });
    }
  }
  return issues;
}

export function validateVisual(visual: string): PageIssue[] {
  if (!String(visual || '').trim()) return [{ sev: 'FAIL', msg: '缺 visual（画面描述）' }];
  return [];
}
