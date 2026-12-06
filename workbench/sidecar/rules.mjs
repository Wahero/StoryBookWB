/**
 * 措辞规则镜像（sidecar 侧）
 *
 * 与 sb.mjs 的 SIMP_ONLY / YUE_WORDS 保持同一份语义：CLI check 是唯一权威，
 * 这里只用于「前端实时提示」与「CLI 不可用时的模拟门禁」。
 */
// 规则表权威来源是 sb.mjs（spec wording --json）。这里的内置集合只是 CLI 缺失时的兜底，
// 不再是完整副本——避免两处各存一份 650 字表、日久漂移。
export const SIMP_FALLBACK = '这个们来说没时会过还见头爱学车电风鱼鸟马长开关门东给让边进远发现当点铁银钱问间难语认识';


export const YUE_FALLBACK = [
  ['背住', '孭住（或揹住）'], ['吃', '食'], ['喝', '飲'], ['睡觉', '瞓覺'],
  ['给', '畀'], ['看', '睇'], ['喜欢', '鍾意'], ['知道', '知'], ['害怕', '驚'],
  ['我们', '我哋'], ['他们', '佢哋'], ['一起', '一齊'], ['什么', '乜嘢'],
  ['哪里', '邊度'], ['怎么', '點樣／點解'], ['东西', '嘢'], ['衣服', '衫'],
  ['照片', '相'], ['家里', '屋企'], ['非常', '好勁'], ['很', '好']
];

// 由 CLI 的 spec wording --json 注入；注入后覆盖兜底值
export let SIMP_ONLY = SIMP_FALLBACK;
export let YUE_WORDS = YUE_FALLBACK;
export function setRules(rules) {
  if (!rules) return false;
  if (Array.isArray(rules.simpOnly) && rules.simpOnly.length) SIMP_ONLY = rules.simpOnly.join('');
  if (Array.isArray(rules.yueWords) && rules.yueWords.length) YUE_WORDS = rules.yueWords;
  return true;
}

export function pad2(n) {
  return String(n).padStart(2, '0');
}

/** 与 sb.mjs 一致的字数口径：去掉【角色】标记与标点。 */
export function pageCharCount(text) {
  return String(text || '')
    .replace(/【[^】]*】/g, '')
    .replace(/[\s,，。！？；：、…"'"'()（）\-—]/g, '')
    .length;
}

/** 按句末标点切句。 */
export function splitSentences(text) {
  return String(text || '')
    .split(/(?<=[。！？；…!?;])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** 命中简体专用字。 */
export function simplifiedHits(text) {
  const chars = String(text || '').match(/[\u4e00-\u9fa5]/g) || [];
  const found = chars.filter((c) => SIMP_ONLY.includes(c));
  return Array.from(new Set(found));
}

/** 命中国语词（粤语稿专用）。 */
export function yueWordHits(text) {
  const t = String(text || '');
  return YUE_WORDS.filter((w) => t.includes(w[0]));
}

/**
 * 模拟门禁：CLI check --json 不可用时的回落实现。
 * 六类与 CLI 一致：manifest / story / visual / image / audio / wording。
 */
export function mockCheck(cfg, opts = {}) {
  const exists = opts.exists || (() => false);
  const ageBands = opts.ageBands || [];
  const problems = [];
  const push = (sev, cat, msg, page) => {
    const p = { sev, cat, msg };
    if (page != null) p.page = page;
    problems.push(p);
  };
  const fail = (cat, msg, page) => push('FAIL', cat, msg, page);
  const warn = (cat, msg, page) => push('WARN', cat, msg, page);

  const pages = Array.isArray(cfg && cfg.pages) ? cfg.pages : [];
  if (!pages.length) fail('manifest', 'pages.json 里没有 pages[]，先写讲稿分镜');
  pages.forEach((p, i) => {
    if (Number(p.n) !== i + 1) fail('manifest', '页号不连续，缺第 ' + (i + 1) + ' 页（页序只认 pages.json）', i + 1);
  });

  const band = ageBands.find((b) => b.id === (cfg && cfg.age_band));
  const limitChars = Number(cfg && cfg.chars_per_page) || (band ? band.chars : 0);
  const limitSent = band ? band.sentence : 0;

  if (cfg && cfg.page_count && pages.length !== Number(cfg.page_count)) {
    warn('story', '实际 ' + pages.length + ' 页 vs 设定总页数 ' + cfg.page_count + ' 页（规模控制）');
  }
  if (band && pages.length && (pages.length < band.pages[0] || pages.length > band.pages[1])) {
    warn('story', '页数 ' + pages.length + ' 超出 ' + cfg.age_band + ' 档建议 ' + band.pages[0] + '-' + band.pages[1] + ' 页');
  }

  pages.forEach((p) => {
    const n = Number(p.n);
    const nar = String(p.narration || '');
    if (!nar.trim()) fail('story', '第 ' + n + ' 页 缺 narration（旁白）', n);
    splitSentences(nar).forEach((s) => {
      if (limitSent && s.length > limitSent) {
        warn('story', '第 ' + n + ' 页 句长 ' + s.length + ' > ' + (cfg.age_band || '当前') + ' 档上限 ' + limitSent, n);
      }
    });
    const c = pageCharCount(nar);
    if (limitChars && c > limitChars) {
      warn('story', '第 ' + n + ' 页 每页文字 ' + c + ' 字 > 上限 ' + limitChars + ' 字', n);
    }
    if (!String(p.visual || '').trim()) fail('visual', '第 ' + n + ' 页 缺 visual（画面描述）', n);
    if (!exists(pad2(n) + '.png')) fail('image', '第 ' + n + ' 页 缺画面（还没出图）', n);
    if (!exists(pad2(n) + '.mp3')) fail('audio', '第 ' + n + ' 页 缺配音', n);
    if (!cfg || cfg.lang !== 'zh') {
      const simp = simplifiedHits(nar);
      if (simp.length) warn('wording', '第 ' + n + ' 页 旁白含简体字「' + simp.slice(0, 4).join('、') + '」→ 粤语稿用繁体', n);
      const yue = yueWordHits(nar);
      if (yue.length) warn('wording', '第 ' + n + ' 页 旁白用词偏国语：' + yue.slice(0, 4).map((h) => h[0] + '→' + h[1]).join('、'), n);
    }
  });

  return { pass: !problems.some((p) => p.sev === 'FAIL'), problems };
}
