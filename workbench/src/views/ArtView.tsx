/**
 * ③ 画面 · 逐页网格（状态 / 比例 / 重出入口）
 */
import React, { useEffect, useState } from 'react';
import { api, artifactUrl } from '../api';
import { DataSourceNotice, LogView, SourceHint, Tag } from '../components';
import { findItem } from '../spec';
import { useWorkbench } from '../state';

export function ArtView(): React.ReactElement {
  const { spec, specError, cfg, project, prefs, setPrefs, run, running, log, reloadSpec } = useWorkbench();
  const [images, setImages] = useState<string[]>([]);
  const [imgError, setImgError] = useState<string | null>(null);
  const [broken, setBroken] = useState<Record<string, boolean>>({});

  const pages = cfg?.pages || [];

  useEffect(() => {
    let alive = true;
    if (!project) return;
    api
      .artifacts(project)
      .then((r) => {
        if (!alive) return;
        setImages(r.images);
        setImgError(null);
      })
      .catch((e: Error) => {
        if (!alive) return;
        // 拉不到清单 ≠ 页面没出图：如实报出来，别让整版看起来像「一张图都没有」
        setImages([]);
        setImgError(e.message || '拉取产物清单失败');
      });
    return () => {
      alive = false;
    };
  }, [project, pages.map((p) => p.n).join(','), running]);

  // 页号 → 落盘的图片文件（png/jpg/jpeg/webp 都认，CLI 与门禁也是这个口径）
  const imageFor = (n: number): string | null => {
    const nn = String(n).padStart(2, '0');
    const hit = images.find((f) => new RegExp('^' + nn + '\\.(png|jpe?g|webp)$', 'i').test(f));
    return hit || null;
  };

  if (!spec) {
    return (
      <div>
        <h2>③ 画面</h2>
        <div className="card">
          <DataSourceNotice
            title="数据源不可用：读不到画幅尺寸"
            detail={specError || ''}
            onRetry={() => void reloadSpec()}
          />
        </div>
      </div>
    );
  }

  const aspect = findItem(spec, 'aspect', cfg?.aspect);
  const res = cfg?.resolution === '1080p' ? '1080p' : '720p';
  const w = res === '1080p' ? aspect?.w1080 : aspect?.w720;
  const h = res === '1080p' ? aspect?.h1080 : aspect?.h720;

  // 参数模板（平台后端）：CLI 会把提示词写进 prompts/args/NN.json，命令里用 {args_file} 引用
  const argsFor = (extra: string[]) => {
    const args = ['--cmd', prefs.imageCmd];
    if (prefs.imageArgTemplate) args.push('--arg-template', prefs.imageArgTemplate);
    return args.concat(extra);
  };

  const drawAll = async (force: boolean) => {
    if (!prefs.imageCmd) return;
    await run('images', argsFor(force ? ['--force'] : []), { allowImagesCmd: true });
  };

  const drawOne = async (n: number) => {
    if (!prefs.imageCmd) return;
    await run('images', argsFor(['--only', String(n).padStart(2, '0')]), { allowImagesCmd: true });
  };

  return (
    <div>
      <h2>③ 画面 · 出图工作台</h2>
      <p className="hint">
        已就绪的页面默认不会被覆盖（省额度/省时间）；重出要显式点名。
        <SourceHint source={spec.source} />
      </p>

      <div className="card">
        <div className="row">
          <label className="inline grow">
            出图后端命令模板
            <input
              type="text"
              value={prefs.imageCmd}
              placeholder={'例：python gen.py {prompt_file} {out}'}
              onChange={(e) => setPrefs({ imageCmd: e.target.value })}
              style={{ width: '100%' }}
            />
          </label>
        </div>
        <div className="row" style={{ marginTop: 10 }}>
          <label className="inline grow">
            参数模板路径（平台后端用，可留空）
            <input
              type="text"
              value={prefs.imageArgTemplate}
              placeholder={'例：config/platform-image.template.json（命令里用 {args_file}）'}
              onChange={(e) => setPrefs({ imageArgTemplate: e.target.value })}
              style={{ width: '100%' }}
            />
          </label>
        </div>
        <div className="row" style={{ marginTop: 10 }}>
          <button
            className="btn primary"
            disabled={running || !prefs.imageCmd}
            onClick={() => void drawAll(false)}
          >
            批量出图（跳过已就绪）
          </button>
          <button
            className="btn"
            disabled={running || !prefs.imageCmd}
            onClick={() => void drawAll(true)}
          >
            强制重出全部
          </button>
          <span className="srcline">
            串行，一次一页；比例不对会被拦下（&gt;2% 偏差）。模板来自本机配置（<span className="mono">sb.mjs images --cmd</span>）。
          </span>
        </div>
        <div className="note">
          平台后端接法：参数模板填 <span className="mono">config/platform-image.template.json</span>，
          命令模板填 <span className="mono">node adapters/platform-image.mjs --args-file {'{args_file}'} --out {'{out}'}</span>。
          参数文件由 CLI 生成（提示词全文不进对话）；换平台只换适配器脚本，CLI 不用动。
          <span className="srcline">
            额度不足时平台会直接返回原文报错（示例：需要至少 100 credits）——那是账户问题，不是流程问题。
          </span>
        </div>
        {!prefs.imageCmd ? (
          <div className="note">
            还没填出图后端命令模板——CLI 的 <span className="mono">images</span> 必须带 <span className="mono">--cmd</span>。
            本机没有可用后端时，这里保持禁用，不会假装出图成功。
          </div>
        ) : null}
      </div>

      {imgError ? (
        <div className="note" style={{ marginBottom: 10 }}>
          拉不到产物清单，所以下面的缩略图状态不可信（不是「都没出图」）：{imgError}
        </div>
      ) : null}

      <div className="page-grid">
        {pages.map((p) => {
          const file = imageFor(p.n);
          const hasImage = !!file && !broken[p.n];
          const visual = String(p.visual || '').trim();
          return (
            <div key={p.n} className="shot">
              <div
                className="pic"
                style={{ background: hasImage ? '#8fae7c' : '#c8bda8', height: 120 }}
              >
                {hasImage ? (
                  <img
                    src={artifactUrl(project, file as string)}
                    alt={'第 ' + p.n + ' 页'}
                    loading="lazy"
                    onError={() => setBroken((b) => ({ ...b, [p.n]: true }))}
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  />
                ) : (
                  <div className="ph">
                    <b>{file ? '⚠️ 图片加载失败' : '▢ 未出图'}</b>
                    {visual
                      ? visual.slice(0, 44) + (visual.length > 44 ? '…' : '')
                      : '这页还没有画面描述'}
                  </div>
                )}
              </div>
              <div className="meta">
                <b>第 {String(p.n).padStart(2, '0')} 页</b>{' '}
                {hasImage ? <Tag kind="ok">已就绪</Tag> : <Tag kind="warn">未出图</Tag>}
                <br />
                <span className="srcline">
                  {w || '—'}×{h || '—'} · {aspect?.name || '—'}
                </span>
                <div className="row" style={{ marginTop: 6 }}>
                  <button className="btn small" disabled={running || !prefs.imageCmd} onClick={() => void drawOne(p.n)}>
                    只重出这页
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>命令输出（原文透传）</h3>
        <LogView entries={log} />
      </div>
    </div>
  );
}
