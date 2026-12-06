/**
 * ⑤ 门禁与预览 · 读 check --json，六类分组，FAIL 置顶，每条带跳转动作
 */
import React, { useEffect, useState } from 'react';
import { api, artifactUrl } from '../api';
import { DataSourceNotice, LogView, Tag } from '../components';
import { useWorkbench } from '../state';
import type { GateProblem } from '../types';

const CATS: { id: string; label: string }[] = [
  { id: 'manifest', label: '清单 manifest' },
  { id: 'story', label: '讲稿 story' },
  { id: 'visual', label: '视觉 visual' },
  { id: 'image', label: '画面 image' },
  { id: 'audio', label: '音频 audio' },
  { id: 'wording', label: '措辞 wording' }
];

export function GateView(): React.ReactElement {
  const { gate, gateError, reloadGate, project, setStep, setFocusPage, log, cfg } = useWorkbench();
  const [media, setMedia] = useState<{ mp4: boolean; html: boolean }>({ mp4: false, html: false });

  useEffect(() => {
    let alive = true;
    if (!project) return;
    api
      .artifacts(project)
      .then((r) => {
        const title = cfg?.title || '';
        if (alive) {
          setMedia({
            mp4: r.video.some((v) => v === title + '.mp4'),
            html: r.html.some((v) => v === title + '.html')
          });
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [project, cfg?.title]);

  const jump = (p: GateProblem) => {
    if (p.page == null) return;
    setFocusPage(p.page);
    if (p.cat === 'image') setStep('art');
    else if (p.cat === 'audio') setStep('voice');
    else setStep('script');
  };

  const grouped = CATS.map((c) => {
    const items = (gate?.problems || []).filter((p) => p.cat === c.id);
    items.sort((a, b) => (a.sev === b.sev ? 0 : a.sev === 'FAIL' ? -1 : 1));
    return { cat: c, items };
  }).sort((a, b) => {
    const fa = a.items.some((i) => i.sev === 'FAIL') ? 0 : 1;
    const fb = b.items.some((i) => i.sev === 'FAIL') ? 0 : 1;
    return fa - fb;
  });

  const failCount = (gate?.problems || []).filter((p) => p.sev === 'FAIL').length;

  return (
    <div>
      <h2>⑤ 门禁与预览</h2>
      <p className="hint">门禁有阻断项就不许交付——导出按钮自动禁用。</p>

      <div className="row" style={{ marginBottom: 12 }}>
        {gate ? (
          <Tag kind={gate.pass ? 'ok' : 'bad'}>
            {gate.pass ? '门禁 PASS' : '门禁 FAIL：' + failCount + ' 项阻断'}
          </Tag>
        ) : (
          <Tag kind="warn">门禁待检查</Tag>
        )}
        <span className={'badge ' + (gate?.source === 'cli' ? 'info' : 'warn')}>
          {gate?.source === 'cli' ? '真 CLI（sb.mjs check --json）' : 'mock 回落（CLI 不可用）'}
        </span>
        <button className="btn" onClick={() => void reloadGate()}>
          重新检查
        </button>
        {gateError ? <span className="srcline">读取失败：{gateError}</span> : null}
      </div>

      {gateError && !gate ? (
        <div className="card">
          <DataSourceNotice title="门禁报告不可用" detail={gateError} onRetry={() => void reloadGate()} />
        </div>
      ) : null}

      {grouped.map(({ cat, items }) => (
        <div key={cat.id} className="card tight">
          <b>{cat.label}</b>{' '}
          {items.length === 0 ? <Tag kind="ok">✓ 通过</Tag> : null}
          {items.length ? (
            <div>
              {items.map((p, i) => (
                <div key={i} className="row" style={{ marginTop: 6, alignItems: 'flex-start' }}>
                  <Tag kind={p.sev === 'FAIL' ? 'bad' : 'warn'}>{p.sev === 'FAIL' ? '阻断' : '提示'}</Tag>
                  <span className="grow">{p.msg}</span>
                  {p.page != null ? (
                    <>
                      <button className="btn small" onClick={() => jump(p)}>
                        {p.cat === 'image' ? '去看这页画面' : p.cat === 'audio' ? '去看这页声音' : '定位第 ' + String(p.page).padStart(2, '0') + ' 页'}
                      </button>
                      <button className="btn small" onClick={() => { setFocusPage(p.page as number); setStep('script'); }}>
                        去修
                      </button>
                    </>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ))}

      <div className="card">
        <h3 style={{ marginTop: 0 }}>成片预览</h3>
        {media.mp4 ? (
          <video controls style={{ width: '100%', maxWidth: 560, borderRadius: 12 }} src={artifactUrl(project, (cfg?.title || '') + '.mp4')} />
        ) : (
          <div className="shot" style={{ maxWidth: 420 }}>
            <div className="pic" style={{ background: '#8fae7c', height: 190 }}>
              🖼
            </div>
            <div className="meta">
              <b>{(cfg?.title || '') + '.mp4'}</b>
              <br />
              <span className="srcline">还没出片（跑一次 sb.mjs render 才有）</span>
            </div>
          </div>
        )}
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>课件预览</h3>
        {media.html ? (
          <iframe
            title="课件预览"
            src={artifactUrl(project, (cfg?.title || '') + '.html')}
            style={{ width: '100%', height: 420, border: '2px solid var(--line)', borderRadius: 12 }}
          />
        ) : (
          <div className="note">还没生成课件（跑一次 sb.mjs html 才有）。</div>
        )}
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>命令输出（原文透传）</h3>
        <LogView entries={log} />
      </div>
    </div>
  );
}
