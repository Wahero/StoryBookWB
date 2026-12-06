// 后端参数模板：把提示词等占位符填进 JSON 模板，产出后端参数文件。
// 递归处理对象与数组 —— 平台接口常见 {"requests":[{...}]} 这种嵌套结构。
// 占位符：{{prompt}} {{prompt_file}} {{n}} {{page}} {{style}} {{aspect}} {{aspect_ratio}} {{out}} {{file}} {{dir}} {{args_file}}
import fs from 'node:fs';

export function renderTemplate(tpl, it, ctx) {
  if (typeof tpl === 'string') {
    return tpl.replace(/\{\{(\w+)\}\}/g, (m, k) => {
      if (k === 'prompt') return it.prompt;
      if (k === 'prompt_file') return it.prompt_file || '';
      if (k === 'n') return String(it.n);
      if (k === 'page') return it.page;
      if (k === 'style') return it.style;
      if (k === 'aspect') return String((ctx && ctx.aspect) || 'horizontal');
      if (k === 'aspect_ratio') return String((ctx && ctx.aspect_ratio) || '');
      if (k === 'out') return it.out;
      if (k === 'file') return it.file;
      if (k === 'dir') return it.dir;
      if (k === 'args_file') return it.args_file || '';
      return m;
    });
  }
  if (Array.isArray(tpl)) return tpl.map((v) => renderTemplate(v, it, ctx));
  if (tpl && typeof tpl === 'object') {
    const o = {};
    for (const k of Object.keys(tpl)) o[k] = renderTemplate(tpl[k], it, ctx);
    return o;
  }
  return tpl;
}

// 读模板文件（不存在或不是对象就抛错，由调用方转成友好报错）
export function loadTemplate(tplPath) {
  if (!fs.existsSync(tplPath)) throw new Error('模板不存在: ' + tplPath);
  let tpl;
  try { tpl = JSON.parse(fs.readFileSync(tplPath, 'utf8')); }
  catch (e) { throw new Error('模板不是合法 JSON: ' + e.message); }
  if (!tpl || typeof tpl !== 'object' || Array.isArray(tpl)) {
    throw new Error('模板必须是 JSON 对象（key 是后端参数名，value 里用 {{prompt}} 等占位）');
  }
  return tpl;
}
