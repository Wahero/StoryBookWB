// 选项目录子系统：三层合并（内置 → 全局 → 项目）+ 预检导入 + 快照回滚。
// node 内置模块
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// 兄弟模块：通用工具（配色 / 退出 / 技能包路径）与规格常量（画幅 / 画风 / 音色 / 曲目）
import { C, die, SKILL_DIR } from './util.mjs';
import { ASPECTS, RES, STYLES, VOICE_PRESETS, VOICE_PRESETS_ZH, BGM_MOODS, BGM_TRACKS, AGE_BANDS, SCALE_LIMITS, attributionLine, CAT_GROUPS, CAT_GROUP_NAMES } from './options.mjs';
// 生效清单（三层合并 + 查表）与落盘约定分别在 effective / catalog-io，catalog 不反向依赖 options
import { builtinCatalog, builtinLayer, userLayers, computeEffective, effectiveMaps, effectiveItems,
  catalogSpecJson, styleEntry, aspectEntry, voiceEntry, resolveStyleId, catalogCacheClear } from './effective.mjs';
import { globalCatalogDir, projectCatalogDir, catalogDirs, catalogFiles, readJsonFile,
  stripRuntime, writeFileAtomic, resolveJobdir, catalogScopeDir, targetCatalogName } from './catalog-io.mjs';


/* ---------------- catalog（选项目录：三层合并 + 预检导入 + 快照回滚） ---------------- */

// 六组定义：label、允许字段（写错的字段给警告）、各组必填字段
// 命令模板占位符白名单：白名单外的一律拦下（命令 = 本地执行权）
export const CAT_PLACEHOLDERS = ['prompt_file', 'prompt', 'text', 'voice', 'rate', 'pitch', 'n', 'out', 'dir'];
export const CAT_ID_RE = /^[a-z][a-z0-9_-]*$/;
// 声线组的 id 可以是中文角色名（pages.json 的 voices 键就是中文角色名），可带 _zh 之类后缀
export const CAT_ROLE_RE = /^[\u4e00-\u9fff]{1,8}(?:_[a-z0-9]+){0,2}$/;
// 画风描述里的低龄禁用词与「画面要出现文字」
export const CAT_BANNED_WORDS = /霓虹|立体主义|像素|木刻|表现主义/;
export const CAT_TEXT_WORDS = /带标题|带文字|写上字|出现文字|加上文字/;

// 内置清单：只从代码里的常量生成，与 spec 的旧输出逐字一致

// 目录约定：全局 ~/.storybook-studio/catalog/（可用 SB_CATALOG 覆盖）、项目 <JOBDIR>/catalog/
// 只认目录顶层的 .json（.snapshots/ 是子目录，不会被读进来）
// 运行时字段不进档：导出/再导入时不该把来源标记带进去


// 三层合并：内置 → 全局 → 项目；同 id 深度合并（没写的字段保留低层值）；op=remove 直接剔除
// 生效清单按任务目录缓存：check/render 每页都要问一次，别反复读盘
// 生效清单的 JSON 形态（前端按 groups.<组>.items 取，带 source / overridable / sourceFile）

// 内置优先，导入的自定义条目作为回退：样式/画幅/声线都能用上外部档


/* ---------------- 预检：解析 + 校验 + 变更预览 ---------------- */

export function catProblem(code, level, group, id, field, message, hint) {
  return {
    code: code, level: level,
    group: group === undefined ? null : group,
    id: id === undefined ? null : id,
    field: field === undefined ? null : field,
    message: message, hint: hint || ''
  };
}
// JSON 解析错误带行号，方便直接改那一行
export function jsonErrPos(text, err) {
  const m = /position (\d+)/.exec(String(err && err.message || ''));
  if (!m) return '';
  const pos = Math.min(text.length, Number(m[1]));
  const before = text.slice(0, pos);
  const line = before.split('\n').length;
  const col = pos - before.lastIndexOf('\n');
  return '（第 ' + line + ' 行第 ' + col + ' 列）';
}
export function extractGroups(doc, problems) {
  const groups = {};
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    problems.push(catProblem('E-CAT-001', 'error', null, null, null, '顶层结构不对：必须是一个 JSON 对象', '形如 { "version": 1, "group": "style", "entries": [...] }'));
    return groups;
  }
  if (doc.version === undefined) {
    problems.push(catProblem('E-CAT-002', 'error', null, null, 'version', '缺 version（当前只接受 version=1）', '在顶层补 "version": 1'));
  } else if (doc.version !== 1) {
    problems.push(catProblem('E-CAT-002', 'error', null, null, 'version', 'version 不支持：' + JSON.stringify(doc.version) + '（当前只接受 version=1）', '改成 "version": 1'));
  }
  const hasGroup = doc.group !== undefined;
  const hasGroups = doc.groups !== undefined;
  if (hasGroup && hasGroups) {
    problems.push(catProblem('E-CAT-001', 'error', null, null, null, 'group 与 groups 只能二选一', '单组用 group + entries，多组用 groups'));
  }
  if (!hasGroup && !hasGroups) {
    problems.push(catProblem('E-CAT-001', 'error', null, null, null, '顶层结构不对：需要 group + entries 或 groups', '单组写 "group"/"entries"，多组写 "groups"'));
    return groups;
  }
  if (hasGroup) {
    if (CAT_GROUP_NAMES.indexOf(doc.group) < 0) {
      problems.push(catProblem('E-CAT-003', 'error', String(doc.group), null, 'group', '未知组「' + doc.group + '」', '合法取值：' + CAT_GROUP_NAMES.join(' / ')));
    } else if (!Array.isArray(doc.entries)) {
      problems.push(catProblem('E-CAT-001', 'error', doc.group, null, 'entries', 'entries 必须是数组', '写成 [ { "id": "chalk", "name": "粉笔画" } ]'));
    } else {
      groups[doc.group] = doc.entries;
    }
  }
  if (hasGroups) {
    if (!doc.groups || typeof doc.groups !== 'object' || Array.isArray(doc.groups)) {
      problems.push(catProblem('E-CAT-001', 'error', null, null, 'groups', 'groups 必须是一个对象', '形如 "groups": { "style": [ ... ] }'));
    } else {
      Object.keys(doc.groups).forEach((g) => {
        if (CAT_GROUP_NAMES.indexOf(g) < 0) {
          problems.push(catProblem('E-CAT-003', 'error', g, null, 'group', '未知组「' + g + '」', '合法取值：' + CAT_GROUP_NAMES.join(' / ')));
        } else if (!Array.isArray(doc.groups[g])) {
          problems.push(catProblem('E-CAT-001', 'error', g, null, g, '该组的条目必须是数组', '写成 [ ... ]'));
        } else {
          groups[g] = doc.groups[g];
        }
      });
    }
  }
  return groups;
}
// 极简文字档：每行 id | 名称 | 说明；# 注释、空行忽略；组由标题行或 # group: 指定
export function parseTextCatalog(text, file, o) {
  const problems = [];
  const groups = {};
  let cur = null, headerSeen = false;
  const guess = (s) => {
    const t = String(s || '').toLowerCase();
    const hits = [];
    if (/画风|风格|style/.test(t)) hits.push('style');
    if (/声线|音色|配音|voice/.test(t)) hits.push('voice');
    if (/背景乐|音乐|bgm|music/.test(t)) hits.push('bgm');
    return hits.length === 1 ? hits[0] : null;   // 同时命中多个词就不是组标题
  };
  const explicit = o && o.group ? String(o.group) : null;
  if (explicit && CAT_GROUP_NAMES.indexOf(explicit) < 0) {
    problems.push(catProblem('E-CAT-003', 'error', explicit, null, 'group', '未知组「' + explicit + '」', '合法取值：' + CAT_GROUP_NAMES.join(' / ')));
  }
  const fileGroup = guess(path.basename(file));
  const lines = text.split(/\r?\n/);
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    if (line[0] === '#') {
      const body = line.replace(/^#+\s*/, '');
      const m = /^(?:group|组|分组)\s*[:：]\s*(\S+)/i.exec(body);
      if (m) {
        const g = CAT_GROUP_NAMES.indexOf(m[1]) >= 0 ? m[1] : guess(m[1]);
        if (!g) problems.push(catProblem('E-CAT-003', 'error', null, null, null, '第 ' + (i + 1) + ' 行的组名「' + m[1] + '」不认识', '合法取值：' + CAT_GROUP_NAMES.join(' / ')));
        else { cur = g; headerSeen = true; }
        return;
      }
      const g2 = guess(body);
      if (g2) { cur = g2; headerSeen = true; }
      return;
    }
    const parts = line.split('|').map((s) => s.trim());
    if (parts.length > 3) {
      problems.push(catProblem('E-CAT-004', 'error', null, parts[0] || null, 'desc', '第 ' + (i + 1) + ' 行有 ' + parts.length + ' 段：说明里不能再出现竖线 |', '只保留三段：id | 名称 | 说明'));
      return;
    }
    if (parts.length < 2 || !parts[0]) {
      problems.push(catProblem('E-CAT-004', 'error', null, null, null, '第 ' + (i + 1) + ' 行格式不对', '每行写成 id | 名称 | 说明'));
      return;
    }
    const g = headerSeen ? cur : (explicit || fileGroup || cur);
    if (!g) {
      problems.push(catProblem('E-CAT-003', 'error', null, parts[0], null, '第 ' + (i + 1) + ' 行不知道属于哪一组', '加一行组标题（如 "# 画风" 或 "# group: style"），或用 --group 指定；文字档只支持 style / voice / bgm'));
      return;
    }
    if (!groups[g]) groups[g] = [];
    const entry = { id: parts[0], name: parts[1] || '' };
    if (parts[2]) entry.desc = parts[2];
    groups[g].push(entry);
  });
  return { problems: problems, groups: groups, doc: { version: 1, groups: groups } };
}

export function parseCatalogFile(file, o) {
  const problems = [];
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); }
  catch (e) {
    problems.push(catProblem('E-CAT-001', 'error', null, null, null, '读不到档文件：' + file + '（' + e.message + '）', '检查 --file 路径'));
    return { problems: problems, groups: {}, format: 'unknown', doc: null };
  }
  const trimmed = text.replace(/^\uFEFF/, '').trim();
  if (!trimmed) {
    problems.push(catProblem('E-CAT-001', 'error', null, null, null, '档是空的：' + file, '写上 { "version": 1, "group": "style", "entries": [...] }'));
    return { problems: problems, groups: {}, format: 'unknown', doc: null };
  }
  if (trimmed[0] === '{' || trimmed[0] === '[') {
    let doc = null;
    try { doc = JSON.parse(trimmed); }
    catch (e) {
      problems.push(catProblem('E-CAT-001', 'error', null, null, null, 'JSON 解析失败：' + e.message + jsonErrPos(trimmed, e), '检查括号 / 逗号 / 引号；极简文字档请用 .txt'));
      return { problems: problems, groups: {}, format: 'json', doc: null };
    }
    const groups = extractGroups(doc, problems);
    return { problems: problems, groups: groups, format: 'json', doc: doc };
  }
  const res = parseTextCatalog(trimmed, file, o);
  res.problems.forEach((p) => problems.push(p));
  return { problems: problems, groups: res.groups, format: 'text', doc: res.doc };
}

// 引用文件解析：绝对路径 / 技能包目录 / 技能包 scripts/bgm/ / 项目目录 / 档所在目录
export function resolveCatalogAsset(file, ctx) {
  const tried = [];
  const abs = path.isAbsolute(file);
  const cands = abs ? [file] : [
    path.join(SKILL_DIR, '..', file),
    path.join(SKILL_DIR, 'scripts', 'bgm', path.basename(file)),
    path.join(SKILL_DIR, file),
    path.resolve(ctx.jobdir || '', file),
    path.resolve(ctx.dir || '', file),
    path.resolve(file)
  ];
  for (let i = 0; i < cands.length; i++) {
    const c = cands[i];
    tried.push(c);
    try { if (fs.existsSync(c) && fs.statSync(c).isFile()) return { ok: true, file: c, tried: tried }; } catch (e) { /* 忽略 */ }
  }
  return { ok: false, tried: tried };
}
export function badPlaceholders(text) {
  const found = String(text || '').match(/\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g) || [];
  const names = [];
  found.forEach((x) => { const n = x.slice(1, -1); if (names.indexOf(n) < 0) names.push(n); });
  return names.filter((n) => CAT_PLACEHOLDERS.indexOf(n) < 0);
}

// 逐组逐条校验：阻断（error）会让整份档不落地，警告只提示
export function validateCatalogEntries(groups, ctx) {
  const problems = [];
  const isText = ctx.format === 'text';
  CAT_GROUP_NAMES.forEach((g) => {
    const entries = groups[g];
    if (!entries) return;
    const seen = {};
    entries.forEach((e) => {
      if (!e || typeof e !== 'object' || Array.isArray(e)) {
        problems.push(catProblem('E-CAT-001', 'error', g, null, null, '条目不是一个对象', '每个条目写成 { "id": "...", "name": "..." }'));
        return;
      }
      const id = e.id === undefined ? '' : String(e.id);
      if (!id) {
        problems.push(catProblem('E-CAT-004', 'error', g, null, 'id', '缺 id', '每个条目都要有 id，小写字母开头'));
      } else {
        const okId = CAT_ID_RE.test(id) || (g === 'voice' && CAT_ROLE_RE.test(id));
        if (!okId) problems.push(catProblem('E-CAT-005', 'error', g, id, 'id', 'id「' + id + '」非法：必须小写字母开头，只含 a-z0-9_-（声线组可以用中文角色名，可带 _zh 后缀）', '例如 chalk / chalk_board'));
        if (id.length > 32) problems.push(catProblem('E-CAT-005', 'error', g, id, 'id', 'id「' + id + '」超过 32 字符', '换个短一点的 id'));
        if (seen[id]) problems.push(catProblem('E-CAT-010', 'warn', g, id, 'id', '同一份档里 id 重复：' + id + '（后一条覆盖前一条）', '删掉重复的 id'));
        seen[id] = true;
      }
      const name = e.name === undefined ? '' : String(e.name);
      if (!name) problems.push(catProblem('E-CAT-004', 'error', g, id || null, 'name', '缺 name', '显示名，1-24 字'));
      else if (name.length > 24) problems.push(catProblem('E-CAT-017', 'warn', g, id || null, 'name', 'name「' + name + '」超过 24 字', '缩短显示名'));
      if (e.desc !== undefined && String(e.desc).length > 60) problems.push(catProblem('E-CAT-017', 'warn', g, id || null, 'desc', 'desc 超过 60 字', '一句话说明即可'));
      if (e.fit !== undefined && String(e.fit).length > 40) problems.push(catProblem('E-CAT-017', 'warn', g, id || null, 'fit', 'fit 超过 40 字', '写适用题材即可'));
      const known = CAT_GROUPS[g].fields;
      const unknown = Object.keys(e).filter((k) => known.indexOf(k) < 0);
      if (unknown.length) problems.push(catProblem('E-CAT-011', 'warn', g, id || null, unknown.join(','), '未知字段：' + unknown.join('、') + '（多半是拼错）', '对照 references/catalog.md 的字段表改名字'));
      // 必填字段：覆盖已有条目时可继承低层值（深度合并）；只有新条目缺字段才阻断
      const cur0 = id ? (ctx.current[g] ? ctx.current[g].get(id) : null) : null;
      CAT_GROUPS[g].required.forEach((f) => {
        const mine = e[f] !== undefined && e[f] !== '' && e[f] !== null;
        const inherited = !!(cur0 && cur0[f] !== undefined && cur0[f] !== '' && cur0[f] !== null);
        if (mine || inherited) return;
        if (isText) problems.push(catProblem('E-CAT-012', 'warn', g, id || null, f, '极简文字档只能表达 id/name/desc，缺结构化字段 ' + f + '（待补全）', '用 JSON 档补齐' + CAT_GROUPS[g].label + '的 ' + f));
        else problems.push(catProblem('E-CAT-004', 'error', g, id || null, f, '缺必填字段 ' + f, '按 references/catalog.md 的字段表补'));
      });
      if (g === 'aspect') validateAspectEntry(e, id, problems);
      if (g === 'style') validateStyleEntry(e, id, problems);
      if (g === 'bgm') validateBgmEntry(e, id, problems, ctx);
      if (g === 'voice') validateVoiceEntry(e, id, problems);
      if (g === 'sound') validateSoundEntry(e, id, problems, ctx);
      if (g === 'format') validateFormatEntry(e, id, problems);
      // 同 id 覆盖已有条目：列出将被覆盖的字段差异
      const cur = cur0;
      if (cur && e.op !== 'remove') {
        const diff = Object.keys(e).filter((k) => ['op', 'source', 'overridable', 'sourceFile'].indexOf(k) < 0)
          .filter((k) => JSON.stringify(e[k]) !== JSON.stringify(cur[k]));
        if (diff.length) problems.push(catProblem('E-CAT-010', 'warn', g, id, diff.join(','), '会覆盖已有条目（' + g + '/' + id + '），被改的字段：' + diff.join('、'), '想保留旧值就别写这个 id，或先 rollback'));
      }
    });
  });
  return problems;
}
export function validateAspectEntry(e, id, problems) {
  if (e.ratio !== undefined && e.ratio !== '') {
    const r = Number(e.ratio);
    if (!Number.isFinite(r)) problems.push(catProblem('E-CAT-006', 'error', 'aspect', id, 'ratio', 'ratio 必须是数字', '例如 0.75'));
    else {
      if (r < 0.3 || r > 3.0) problems.push(catProblem('E-CAT-006', 'error', 'aspect', id, 'ratio', 'ratio ' + r + ' 超出范围 0.3-3.0', '改成 0.3-3.0 之间的值'));
      const dec = String(e.ratio).split('.')[1];
      if (dec && dec.length > 3) problems.push(catProblem('E-CAT-006', 'error', 'aspect', id, 'ratio', 'ratio 最多 3 位小数', '例如 1.778'));
      const w7 = Number(e.w720), h7 = Number(e.h720), w10 = Number(e.w1080), h10 = Number(e.h1080);
      if (h7 > 0 && Math.abs(r - w7 / h7) > 0.005) problems.push(catProblem('E-CAT-007', 'error', 'aspect', id, 'ratio', 'ratio ' + r + ' 与 w720/h720（' + (w7 / h7).toFixed(4) + '）不一致（容差 0.005）', '让 ratio 等于 w720/h720'));
      if (h10 > 0 && Math.abs(r - w10 / h10) > 0.005) problems.push(catProblem('E-CAT-007', 'error', 'aspect', id, 'ratio', 'ratio ' + r + ' 与 w1080/h1080（' + (w10 / h10).toFixed(4) + '）不一致（容差 0.005）', '让 ratio 等于 w1080/h1080'));
      if (h7 > 0 && h10 > 0 && Math.abs(w7 / h7 - w10 / h10) > 0.005) problems.push(catProblem('E-CAT-007', 'error', 'aspect', id, 'ratio', '720p 与 1080p 两档比例必须相同', '两档用同一个宽高比'));
    }
  }
  [['w720', 'h720'], ['w1080', 'h1080']].forEach((pair) => {
    pair.forEach((f) => {
      if (e[f] === undefined || e[f] === '') return;
      const n = Number(e[f]);
      if (!Number.isInteger(n) || n <= 0) problems.push(catProblem('E-CAT-006', 'error', 'aspect', id, f, f + ' 必须是正整数', '例如 1280'));
    });
    const a = Number(e[pair[0]]), b = Number(e[pair[1]]);
    if (a > 0 && b > 0 && Math.max(a, b) > 1920) problems.push(catProblem('E-CAT-006', 'error', 'aspect', id, pair[0], '长边超过 1920（' + pair[0] + '=' + a + ' ' + pair[1] + '=' + b + '）', '长边最大 1920'));
  });
}
export function validateStyleEntry(e, id, problems) {
  if (e.prompt !== undefined && String(e.prompt).length > 120) problems.push(catProblem('E-CAT-017', 'warn', 'style', id, 'prompt', 'prompt 超过 120 字', '只写视觉特征与材质'));
  if (e.promptEn !== undefined && String(e.promptEn).length > 200) problems.push(catProblem('E-CAT-017', 'warn', 'style', id, 'promptEn', 'promptEn 超过 200 字符', '英文描述写短一点'));
  const text = String(e.prompt || '');
  if (CAT_BANNED_WORDS.test(text + String(e.fit || ''))) problems.push(catProblem('E-CAT-013', 'warn', 'style', id, 'prompt', '画风描述含低龄禁用词（木刻 / 表现主义 / 霓虹 / 立体主义 / 像素）', '换一种低龄能看懂的描述'));
  if (CAT_TEXT_WORDS.test(text)) problems.push(catProblem('E-CAT-014', 'warn', 'style', id, 'prompt', '画风描述要求画面出现文字（带标题 / 带文字 / 写上字）', '删掉这类要求，出图模型会画成乱码'));
}
export function validateBgmEntry(e, id, problems, ctx) {
  if (e.duration !== undefined && e.duration !== '') {
    const d = Number(e.duration);
    if (!Number.isFinite(d) || d <= 0) problems.push(catProblem('E-CAT-006', 'error', 'bgm', id, 'duration', 'duration 必须是正数（秒）', '例如 92'));
  }
  if (!e.license && !e.attribution) problems.push(catProblem('E-CAT-015', 'warn', 'bgm', id, 'license', 'BGM「' + (id || '') + '」没有 license 与 attribution → 授权自负，对外发布前要自己补署名行', '补 "license" 与 "attribution"'));
  if (e.file !== undefined && e.file !== '') {
    const r = resolveCatalogAsset(String(e.file), ctx);
    if (!r.ok) problems.push(catProblem('E-CAT-008', 'error', 'bgm', id, 'file', '引用的音频文件不存在：' + e.file + '（试过：' + r.tried.join('、') + '）', '把音频放进 scripts/bgm/ 或项目目录，或写绝对路径'));
  }
}
export function validateVoiceEntry(e, id, problems) {
  if (e.rate !== undefined && e.rate !== '' && !/^[+-]?\d+%$/.test(String(e.rate))) problems.push(catProblem('E-CAT-006', 'error', 'voice', id, 'rate', 'rate 格式应为 [+-]数字%，例如 -8%', '写 -8% / 0% / +3%'));
  if (e.pitch !== undefined && e.pitch !== '' && !/^[+-]?\d+Hz$/.test(String(e.pitch))) problems.push(catProblem('E-CAT-006', 'error', 'voice', id, 'pitch', 'pitch 格式应为 [+-]数字Hz，例如 +5Hz', '写 +5Hz / +0Hz'));
  if (e.baseFreq !== undefined && e.baseFreq !== '' && !Number.isInteger(Number(e.baseFreq))) problems.push(catProblem('E-CAT-006', 'error', 'voice', id, 'baseFreq', 'baseFreq 必须是整数 Hz', '例如 222'));
  if (e.desc !== undefined && String(e.desc).length > 40) problems.push(catProblem('E-CAT-017', 'warn', 'voice', id, 'desc', 'desc 超过 40 字', '一句话听感描述即可'));
}
export function validateSoundEntry(e, id, problems, ctx) {
  if (e.kind !== undefined && e.kind !== '' && ['platform', 'local', 'cli'].indexOf(String(e.kind)) < 0) {
    problems.push(catProblem('E-CAT-004', 'error', 'sound', id, 'kind', 'kind「' + e.kind + '」不合法', '只能是 platform / local / cli'));
  }
  if ((e.kind === 'local' || e.kind === 'cli') && (!e.command || !String(e.command).trim())) {
    problems.push(catProblem('E-CAT-004', 'error', 'sound', id, 'command', 'kind=' + e.kind + ' 时必须给 command', '写命令模板，例如 python gen.py {prompt_file} {out}'));
  }
  if (e.command !== undefined && String(e.command).trim()) {
    const bad = badPlaceholders(e.command);
    if (bad.length) problems.push(catProblem('E-CAT-009', 'error', 'sound', id, 'command', 'command 里有白名单外的占位符：' + bad.map((b) => '{' + b + '}').join('、'), '只允许：' + CAT_PLACEHOLDERS.map((p) => '{' + p + '}').join(' ')));
  }
  if (Array.isArray(e.placeholders)) {
    const bad = e.placeholders.map((p) => String(p).replace(/^\{|\}$/g, '')).filter((p) => CAT_PLACEHOLDERS.indexOf(p) < 0);
    if (bad.length) problems.push(catProblem('E-CAT-009', 'error', 'sound', id, 'placeholders', 'placeholders 里有白名单外的占位符：' + bad.join('、'), '只允许：' + CAT_PLACEHOLDERS.map((p) => '{' + p + '}').join(' ')));
  }
  if (e.argsTemplate !== undefined && e.argsTemplate !== '') {
    const r = resolveCatalogAsset(String(e.argsTemplate), ctx);
    if (!r.ok) problems.push(catProblem('E-CAT-008', 'error', 'sound', id, 'argsTemplate', '引用的参数模板不存在：' + e.argsTemplate + '（试过：' + r.tried.join('、') + '）', '写绝对路径，或把模板放到项目目录'));
  }
}
export function validateFormatEntry(e, id, problems) {
  if (e.type !== undefined && e.type !== '' && ['video', 'html', 'markdown', 'prompts', 'audio', 'text'].indexOf(String(e.type)) < 0) {
    problems.push(catProblem('E-CAT-004', 'error', 'format', id, 'type', 'type「' + e.type + '」不合法', '只能是 video / html / markdown / prompts / audio / text'));
  }
  if (e.ext !== undefined && e.ext !== '' && String(e.ext).indexOf('.') >= 0) problems.push(catProblem('E-CAT-004', 'error', 'format', id, 'ext', 'ext 不含点', '写 mp4 / html，不要写 .mp4'));
  if (e.default !== undefined && typeof e.default !== 'boolean') problems.push(catProblem('E-CAT-004', 'error', 'format', id, 'default', 'default 必须是 true / false', '写成 true 或 false'));
  if (e.desc !== undefined && String(e.desc).length > 40) problems.push(catProblem('E-CAT-017', 'warn', 'format', id, 'desc', 'desc 超过 40 字', '一句话说明即可'));
}


/* ---------------- catalog 命令 ---------------- */

// 写文件先落临时文件再改名：中途失败不会留半成品

// 导入后的合并结果：把目标档按文件名排序插回该层，其余层不动
export function layersAfterImport(jobdir, scope, targetFile, newDoc) {
  const layers = [builtinLayer()];
  const dirs = catalogDirs(jobdir);
  [['global', dirs.global], ['project', dirs.project]].forEach((pair) => {
    const sc = pair[0], dir = pair[1];
    const files = dir ? catalogFiles(dir) : [];
    const docs = [];
    let inserted = false;
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (sc === scope && path.resolve(f) === path.resolve(targetFile)) {
        docs.push({ file: f, doc: newDoc });
        inserted = true;
        continue;
      }
      if (!inserted && sc === scope && path.basename(f) > path.basename(targetFile)) {
        docs.push({ file: targetFile, doc: newDoc });
        inserted = true;
      }
      const d = readJsonFile(f);
      if (d) docs.push({ file: f, doc: d });
    }
    if (!inserted && sc === scope) docs.push({ file: targetFile, doc: newDoc });
    layers.push({ scope: sc, dir: dir, docs: docs });
  });
  return layers;
}
// 两份生效清单的差异：新增 / 覆盖 / 移除
export function diffCatalog(before, after) {
  const changes = [];
  CAT_GROUP_NAMES.forEach((g) => {
    const b = before[g] || new Map(), a = after[g] || new Map();
    const ids = [];
    b.forEach((v, k) => ids.push(k));
    a.forEach((v, k) => { if (ids.indexOf(k) < 0) ids.push(k); });
    ids.forEach((id) => {
      const bv = b.get(id), av = a.get(id);
      if (!bv && av) changes.push({ op: 'add', group: g, id: id, name: av.name || '' });
      else if (bv && !av) changes.push({ op: 'remove', group: g, id: id, name: bv.name || '' });
      else if (bv && av) {
        const fields = Object.keys(av).filter((k) => ['source', 'overridable', 'sourceFile'].indexOf(k) < 0)
          .filter((k) => JSON.stringify(av[k]) !== JSON.stringify(bv[k]));
        if (fields.length) changes.push({ op: 'override', group: g, id: id, name: av.name || '', fields: fields });
      }
    });
  });
  return changes;
}

// 预检 + 变更预览（validate 与 import 共用）
export function catalogPrepare(o) {
  const action = String((o._ && o._[0]) || 'validate');
  const file = o.file || (o._ && o._[1]) || '';
  if (!file) die('要 --file <档>（用法: sb.mjs catalog ' + action + ' --file <档>）');
  const src = path.resolve(String(file));
  const scope = String(o.scope || 'global');
  if (scope !== 'global' && scope !== 'project') die('--scope 只能是 global 或 project（收到 ' + scope + '）');
  const jobdir = resolveJobdir(o);
  const dir = catalogScopeDir(scope, jobdir);
  const parsed = parseCatalogFile(src, o);
  const current = effectiveMaps(jobdir);
  const ctx = { format: parsed.format, jobdir: jobdir, dir: dir, current: current };
  const problems = parsed.problems.concat(validateCatalogEntries(parsed.groups, ctx));
  // 变更预览：把这份档按目标层合并后，与当前生效清单逐条比
  let changes = [];
  if (parsed.doc) {
    const after = computeEffective(layersAfterImport(jobdir, scope, path.join(dir, targetCatalogName(src)), parsed.doc));
    changes = diffCatalog(current, after);
  }
  const total = CAT_GROUP_NAMES.reduce((n, g) => n + (parsed.groups[g] ? parsed.groups[g].length : 0), 0);
  const added = changes.filter((c) => c.op === 'add').length;
  const overridden = changes.filter((c) => c.op === 'override').length;
  const removed = changes.filter((c) => c.op === 'remove').length;
  const skipped = Math.max(0, total - changes.length);
  const summary = { total: total, added: added, overridden: overridden, removed: removed, skipped: skipped, problems: problems.length };
  if (!changes.length && !problems.some((p) => p.level === 'error')) {
    problems.push(catProblem('E-CAT-016', 'info', null, null, null, '导入无实际变化（生效清单与现在一致）', '同档重复导入是幂等的，可以直接跳过'));
  }
  return { file: src, scope: scope, dir: dir, jobdir: jobdir, format: parsed.format, groups: parsed.groups, problems: problems, changes: changes, summary: summary, doc: parsed.doc };
}

export function printCatalogReport(rep, title) {
  const s = rep.summary;
  console.log(C.b + title + C.x + C.d + ' ' + rep.file + '（' + rep.scope + ' 层' + (rep.format === 'text' ? ' · 极简文字档' : '') + '）' + C.x);
  console.log('  ' + C.g + '新增 ' + s.added + C.x + ' · ' + C.y + '覆盖 ' + s.overridden + C.x + ' · 移除 ' + s.removed + ' · 跳过 ' + s.skipped);
  rep.changes.forEach((c) => {
    const mark = c.op === 'add' ? C.g + '+' : (c.op === 'remove' ? C.r + '-' : C.y + '~');
    console.log('  ' + mark + C.x + ' ' + c.group + '/' + c.id + '  ' + (c.name || '') + (c.fields && c.fields.length ? C.d + '（改：' + c.fields.join('、') + '）' + C.x : ''));
  });
  const errs = rep.problems.filter((p) => p.level === 'error');
  const warns = rep.problems.filter((p) => p.level === 'warn');
  const infos = rep.problems.filter((p) => p.level === 'info');
  infos.forEach((p) => console.log('  ' + C.d + '· ' + p.code + ' ' + p.message + C.x));
  warns.forEach((p) => console.log('  ' + C.y + '! ' + p.code + ' ' + (p.group ? p.group + '/' : '') + (p.id ? p.id + ' ' : '') + p.message + C.x + (p.hint ? C.d + ' → ' + p.hint + C.x : '')));
  errs.forEach((p) => console.log('  ' + C.r + '✗ ' + p.code + ' ' + (p.group ? p.group + '/' : '') + (p.id ? p.id + ' ' : '') + p.message + C.x + (p.hint ? C.d + ' → ' + p.hint + C.x : '')));
  if (errs.length) console.log(C.r + '✗ 有 ' + errs.length + ' 项阻断错误，未落地' + C.x);
  else if (rep.dryRun) console.log(C.g + '✓ 预检通过（未落盘）' + (warns.length ? C.y + '（' + warns.length + ' 项警告）' : '') + C.x);
  else console.log(C.g + '✓ 预检通过' + (warns.length ? C.y + '（' + warns.length + ' 项警告）' : '') + C.x);
}

export function cmdCatalogValidate(o) {
  const rep = catalogPrepare(o);
  rep.dryRun = true;
  if (o.json) {
    console.log(JSON.stringify({
      ok: !rep.problems.some((p) => p.level === 'error'),
      file: rep.file, scope: rep.scope, format: rep.format,
      summary: rep.summary, changes: rep.changes, problems: rep.problems
    }, null, 2));
  } else {
    printCatalogReport(rep, '选项目录预检');
  }
  if (rep.problems.some((p) => p.level === 'error')) process.exit(1);
}

// 导入前把目标目录现状复制一份，回滚 = 用快照覆盖现状
export function snapshotCatalog(dir, info) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const snap = path.join(dir, '.snapshots', stamp);
  fs.mkdirSync(snap, { recursive: true });
  const files = catalogFiles(dir);
  files.forEach((f) => fs.copyFileSync(f, path.join(snap, path.basename(f))));
  const meta = {
    time: new Date().toISOString(), scope: info.scope, source: info.source,
    files: files.map((f) => path.basename(f)), changes: info.changes || []
  };
  fs.writeFileSync(path.join(snap, 'meta.json'), JSON.stringify(meta, null, 2) + '\n');
  return { id: stamp, dir: snap, files: meta.files };
}

export function cmdCatalogImport(o) {
  const rep = catalogPrepare(o);
  const errs = rep.problems.filter((p) => p.level === 'error');
  const target = path.join(rep.dir, targetCatalogName(rep.file));
  if (errs.length) {
    rep.dryRun = false;
    if (o.json) {
      console.log(JSON.stringify({ ok: false, file: rep.file, scope: rep.scope, summary: rep.summary, changes: [], problems: rep.problems }, null, 2));
    } else {
      printCatalogReport(rep, '选项目录导入');
    }
    process.exit(1);
  }
  let snap = null, replaced = false;
  if (!o['dry-run']) {
    fs.mkdirSync(rep.dir, { recursive: true });
    replaced = fs.existsSync(target) && fs.readFileSync(target, 'utf8') !== JSON.stringify(rep.doc, null, 2) + '\n';
    snap = snapshotCatalog(rep.dir, { scope: rep.scope, source: rep.file, changes: rep.changes });
    writeFileAtomic(target, JSON.stringify(rep.doc, null, 2) + '\n');
    catalogCacheClear();
  }
  rep.dryRun = !!o['dry-run'];
  rep.snapshot = snap ? snap.id : null;
  rep.target = target;
  if (o.json) {
    console.log(JSON.stringify({
      ok: true, file: rep.file, scope: rep.scope, format: rep.format,
      dryRun: !!o['dry-run'], target: target, snapshot: rep.snapshot,
      summary: rep.summary, changes: rep.changes, problems: rep.problems
    }, null, 2));
  } else {
    printCatalogReport(rep, o['dry-run'] ? '选项目录导入（试跑）' : '选项目录导入');
    if (!o['dry-run']) {
      console.log('  ' + C.d + '写入 ' + target + C.x);
      if (replaced) console.log('  ' + C.y + '! 覆盖了同名档（原内容已存进快照，可用 rollback 回退）' + C.x);
      if (snap) console.log('  ' + C.d + '快照 ' + snap.id + '（回滚: sb.mjs catalog rollback --scope ' + rep.scope + '）' + C.x);
    }
  }
}

export function cmdCatalogList(o) {
  const scope = o.scope ? String(o.scope) : '';
  if (scope && scope !== 'global' && scope !== 'project' && scope !== 'all') die('--scope 只能是 global / project / all');
  const group = o.group ? String(o.group) : '';
  if (group && CAT_GROUP_NAMES.indexOf(group) < 0) die('--group 只能是 ' + CAT_GROUP_NAMES.join(' / '));
  const jobdir = resolveJobdir(o);
  const maps = effectiveMaps(jobdir);
  const dirs = catalogDirs(jobdir);
  const groups = {};
  CAT_GROUP_NAMES.forEach((g) => {
    if (group && g !== group) return;
    const items = effectiveItems(maps, g).filter((it) => !scope || scope === 'all' || it.source === scope);
    groups[g] = { label: CAT_GROUPS[g].label, items: items };
  });
  if (o.json) {
    console.log(JSON.stringify({
      ok: true, dirs: dirs, scope: scope || 'all',
      counts: Object.keys(groups).reduce((m, g) => { m[g] = groups[g].items.length; return m; }, {}),
      groups: groups
    }, null, 2));
    return;
  }
  console.log(C.b + '选项目录 · 生效清单' + C.x + C.d + '（内置 → 全局 → 项目，后者覆盖前者）' + C.x);
  console.log('  全局目录 ' + dirs.global + (fs.existsSync(dirs.global) ? C.d + '（' + catalogFiles(dirs.global).length + ' 个档）' + C.x : C.d + '（还没有档）' + C.x));
  if (dirs.project) console.log('  项目目录 ' + dirs.project + (fs.existsSync(dirs.project) ? C.d + '（' + catalogFiles(dirs.project).length + ' 个档）' + C.x : C.d + '（还没有档）' + C.x));
  Object.keys(groups).forEach((g) => {
    const items = groups[g].items;
    console.log(C.b + CAT_GROUPS[g].label + '（' + items.length + '）' + C.x);
    items.forEach((it) => {
      const src = it.source === 'builtin' ? C.d + '[内置]' : (it.source === 'project' ? C.y + '[项目]' : C.g + '[全局]');
      console.log('  ' + String(it.id).padEnd(20) + String(it.name || '').padEnd(14) + src + C.x + (it.fit ? C.d + ' ' + it.fit : ''));
    });
  });
}

export function cmdCatalogExport(o) {
  const out = o.out || (o._ && o._[1]) || '';
  if (!out) die('要 --out <档>（例如 sb.mjs catalog export --out ./team-catalog.json）');
  const scope = o.scope ? String(o.scope) : '';
  if (scope && scope !== 'global' && scope !== 'project' && scope !== 'all') die('--scope 只能是 global / project / all');
  const jobdir = resolveJobdir(o);
  const maps = effectiveMaps(jobdir);
  const doc = { version: 1, groups: {} };
  let n = 0;
  CAT_GROUP_NAMES.forEach((g) => {
    const items = effectiveItems(maps, g)
      .filter((it) => !scope || scope === 'all' || it.source === scope)
      .map(stripRuntime);
    // ratio 导出时取 3 位小数：档的规则是最多 3 位小数（内置值是 4 位，直接导出会被预检拦下）
    if (g === 'aspect') {
      items.forEach((it) => {
        if (typeof it.ratio === 'number') it.ratio = Number(it.ratio.toFixed(3));
      });
    }
    if (items.length) { doc.groups[g] = items; n += items.length; }
  });
  const target = path.resolve(String(out));
  writeFileAtomic(target, JSON.stringify(doc, null, 2) + '\n');
  // 导出的条目若缺必填字段（多半来自极简文字档），重新导入会被预检拦下：提前说清楚
  const incomplete = [];
  Object.keys(doc.groups).forEach((g) => {
    doc.groups[g].forEach((it) => {
      CAT_GROUPS[g].required.forEach((f) => {
        if (it[f] === undefined || it[f] === '' || it[f] === null) incomplete.push({ group: g, id: it.id, field: f });
      });
    });
  });
  if (o.json) {
    console.log(JSON.stringify({ ok: true, out: target, scope: scope || 'all', entries: n, incomplete: incomplete }, null, 2));
    return;
  }
  console.log(C.g + '✓' + C.x + ' 导出生效清单 ' + n + ' 条 → ' + target);
  console.log(C.d + '  这份档可以直接被 sb.mjs catalog import --file ' + target + ' 读回' + C.x);
  if (incomplete.length) {
    console.log(C.y + '! 其中 ' + incomplete.length + ' 条缺必填字段（重新导入会被 E-CAT-004 拦下）：' + C.x);
    incomplete.forEach((x) => console.log('    ' + x.group + '/' + x.id + ' 缺 ' + x.field));
  }
}

export function cmdCatalogRollback(o) {
  const scope = String(o.scope || 'global');
  if (scope !== 'global' && scope !== 'project') die('--scope 只能是 global 或 project');
  const jobdir = resolveJobdir(o);
  const dir = catalogScopeDir(scope, jobdir);
  const snapRoot = path.join(dir, '.snapshots');
  let snaps = [];
  try {
    snaps = fs.readdirSync(snapRoot).filter((n) => {
      try { return fs.statSync(path.join(snapRoot, n)).isDirectory(); } catch (e) { return false; }
    }).sort();
  } catch (e) { snaps = []; }
  if (!snaps.length) die('没有可回滚的快照：' + snapRoot + '（先导入过一次才有快照）');
  let id = o.snapshot ? String(o.snapshot) : snaps[snaps.length - 1];
  const hit = snaps.filter((s) => s === id || s.indexOf(id) === 0);
  if (!hit.length) die('找不到快照：' + id + '（现有：' + snaps.join('、') + '）');
  id = hit[hit.length - 1];
  const snapDir = path.join(snapRoot, id);
  const snapFiles = fs.readdirSync(snapDir).filter((n) => /\.json$/i.test(n) && n !== 'meta.json');
  // 回滚前也留一份快照：回滚本身可再回滚
  const backup = snapshotCatalog(dir, { scope: scope, source: 'pre-rollback', changes: [] });
  const restored = [], removed = [];
  snapFiles.forEach((n) => {
    writeFileAtomic(path.join(dir, n), fs.readFileSync(path.join(snapDir, n)));
    restored.push(n);
  });
  catalogFiles(dir).forEach((f) => {
    const n = path.basename(f);
    if (snapFiles.indexOf(n) < 0) { fs.unlinkSync(f); removed.push(n); }
  });
  catalogCacheClear();
  if (o.json) {
    console.log(JSON.stringify({
      ok: true, scope: scope, dir: dir, snapshot: id, backup: backup.id,
      restored: restored, removed: removed
    }, null, 2));
    return;
  }
  console.log(C.g + '✓' + C.x + ' 已回滚到快照 ' + id + C.d + '（' + dir + '）' + C.x);
  console.log('  恢复 ' + restored.length + ' 个档' + (restored.length ? '：' + restored.join('、') : ''));
  console.log('  移除 ' + removed.length + ' 个档' + (removed.length ? '：' + removed.join('、') : ''));
  console.log(C.d + '  回滚前的状态也留了快照：' + backup.id + C.x);
}

export const CATALOG_HELP = [
  '  sb.mjs catalog validate --file <档> [--scope global|project] [--dir <JOBDIR>] [--json]',
  '  sb.mjs catalog import  --file <档> [--scope global|project] [--dir <JOBDIR>] [--dry-run] [--json]',
  '  sb.mjs catalog list     [--scope global|project|all] [--group <组>] [--json]',
  '  sb.mjs catalog export   [--scope global|project|all] --out <档>',
  '  sb.mjs catalog rollback [--scope global|project] [--snapshot <id>] [--json]',
  '                 # 目录：全局 ~/.storybook-studio/catalog/（SB_CATALOG 可改）、项目 <JOBDIR>/catalog/',
  '                 # 快照：<目录>/.snapshots/<时间戳>/；导入自动快照，rollback 回到导入前'
].join('\n');

export function cmdCatalog(o) {
  const action = String((o._ && o._[0]) || '').toLowerCase();
  if (!action) {
    console.log(CATALOG_HELP);
    return;
  }
  if (action === 'validate') return cmdCatalogValidate(o);
  if (action === 'import') return cmdCatalogImport(o);
  if (action === 'list') return cmdCatalogList(o);
  if (action === 'export') return cmdCatalogExport(o);
  if (action === 'rollback') return cmdCatalogRollback(o);
  console.log(CATALOG_HELP);
  die('未知的 catalog 子动作：' + action + '（可用：validate / import / list / export / rollback）');
}
