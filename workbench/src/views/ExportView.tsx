/**
 * ⑥ 导出 · 交付物清单 + 署名行 + JOBDIR + 「改文案请改 pages.json 后重跑」
 */
import React from 'react';
import { LogView, Tag } from '../components';
import { charsLimit, findItem, groupItems, pageRange } from '../spec';
import { useWorkbench } from '../state';
import { countChars } from '../validation';

export function ExportView(): React.ReactElement {
  const { spec, cfg, project, gate, prefs, run, running, log, setStep } = useWorkbench();

  const formats = groupItems(spec, 'format').filter((f) => prefs.formats.includes(f.id));
  const bgmItem = findItem(spec, 'bgm', cfg?.mood);
  const title = cfg?.title || 'untitled';
  const failCount = (gate?.problems || []).filter((p) => p.sev === 'FAIL').length;
  const canExport = !!gate?.pass;
  const limit = charsLimit(spec, cfg);
  const range = pageRange(spec, cfg);
  const totalChars = (cfg?.pages || []).reduce((a, p) => a + countChars(p.narration), 0);

  const fileName = (f: { type?: string; ext?: string }) => {
    if (f.type === 'video') return title + '.mp4';
    if (f.type === 'html') return title + '.html';
    return title + '.' + (f.ext || 'txt');
  };

  const doExport = async () => {
    if (!canExport) return;
    await run('render', prefs.bgmVolume ? ['--bgm-volume', String(prefs.bgmVolume)] : []);
    await run('html', []);
  };

  return (
    <div>
      <h2>⑥ 导出</h2>
      <p className="hint">导出前自动附上门禁结论、署名行与「改文案请改 pages.json 后重跑」。</p>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>交付物</h3>
        {formats.length === 0 ? (
          <div className="note">没有勾选任何输出格式——回设置页选一下。</div>
        ) : null}
        {formats.map((f) => (
          <div key={f.id} className="kv">
            <span>{f.name}</span>
            <span className="mono">{fileName(f)}</span>
          </div>
        ))}
        <div className="kv">
          <span>规模</span>
          <span>
            {cfg?.page_count ? cfg.page_count + ' 页' : range ? '按 ' + (cfg?.age_band || '') + ' 档建议 ' + range[0] + '-' + range[1] + ' 页' : '—'} · 每页 ≤
            {limit || '—'} 字 · 共 {totalChars} 字
          </span>
        </div>
        <div className="kv">
          <span>JOBDIR</span>
          <span className="mono">{cfg?.__dir || project}</span>
        </div>
        <div className="kv">
          <span>门禁</span>
          <span>
            {gate ? (
              gate.pass ? <Tag kind="ok">PASS</Tag> : <Tag kind="bad">FAIL（{failCount} 项阻断，不可导出）</Tag>
            ) : (
              <Tag kind="warn">待检查</Tag>
            )}
          </span>
        </div>
        <div className="kv">
          <span>垫乐署名</span>
          <span className="mono" style={{ maxWidth: '60%', textAlign: 'right' }}>
            {bgmItem?.attribution || '—'}
          </span>
        </div>
        <div className="row" style={{ marginTop: 14 }}>
          <button className="btn primary" disabled={!canExport || running} onClick={() => void doExport()}>
            导出交付包
          </button>
          {!canExport ? (
            <button className="btn" onClick={() => setStep('gate')}>
              去门禁面板看看
            </button>
          ) : null}
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>导出说明</h3>
        <pre>
          {[
            'JOBDIR: ' + (cfg?.__dir || project),
            '门禁: ' + (gate ? (gate.pass ? 'PASS' : 'FAIL') : '待检查'),
            '页数: ' + (cfg?.pages?.length || 0) + '  语言: ' + (cfg?.lang || ''),
            '交付物: ' + formats.map(fileName).join('、'),
            '署名: ' + (bgmItem?.attribution || '—'),
            '',
            '改文案请改 pages.json 后重跑。'
          ].join(String.fromCharCode(10))}
        </pre>
        <div className="note">
          这一步对应 <span className="mono">sb.mjs render</span> 与 <span className="mono">sb.mjs html</span>；本机缺 ffmpeg / edge-tts 时后端会原样报错。
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>命令输出（原文透传）</h3>
        <LogView entries={log} />
      </div>
    </div>
  );
}
