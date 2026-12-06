/**
 * ④ 声音 · 逐页时长与试听
 */
import React, { useEffect, useState } from 'react';
import { api, artifactUrl } from '../api';
import { DataSourceNotice, LogView, Tag } from '../components';
import { estimateDuration, isYue, voiceItems } from '../spec';
import { useWorkbench } from '../state';
import { countChars } from '../validation';

export function VoiceView(): React.ReactElement {
  const { spec, specError, cfg, project, run, running, log, reloadSpec } = useWorkbench();
  const [audio, setAudio] = useState<string[]>([]);
  const [playing, setPlaying] = useState<number | null>(null);

  const pages = cfg?.pages || [];

  useEffect(() => {
    let alive = true;
    if (!project) return;
    api
      .artifacts(project)
      .then((r) => {
        if (alive) setAudio(r.audio);
      })
      .catch(() => {
        if (alive) setAudio([]);
      });
    return () => {
      alive = false;
    };
  }, [project, pages.map((p) => p.n).join(','), running]);

  if (!spec) {
    return (
      <div>
        <h2>④ 声音</h2>
        <div className="card">
          <DataSourceNotice title="数据源不可用：读不到音色表" detail={specError || ''} onRetry={() => void reloadSpec()} />
        </div>
      </div>
    );
  }

  const yue = isYue(cfg);

  return (
    <div>
      <h2>④ 声音 · 配音工作台</h2>
      <p className="hint">
        粤语每字约 0.34 秒，比国语慢，时长自检下限 0.18s/字 很宽。没生成的文件不会假装能听。
      </p>

      <div className="card">
        <table>
          <thead>
            <tr>
              <th style={{ width: 46 }}>页</th>
              <th>旁白</th>
              <th style={{ width: 90 }}>估算时长</th>
              <th style={{ width: 110 }}>自检阈值</th>
              <th style={{ width: 90 }}>状态</th>
              <th style={{ width: 170 }} />
            </tr>
          </thead>
          <tbody>
            {pages.map((p) => {
              const chars = countChars(p.narration);
              const dur = estimateDuration(chars, yue);
              const threshold = Math.round(chars * 0.18 * 10) / 10;
              const ok = dur >= threshold;
              const ready = audio.includes(String(p.n).padStart(2, '0') + '.mp3');
              return (
                <tr key={p.n}>
                  <td>{String(p.n).padStart(2, '0')}</td>
                  <td>{p.narration}</td>
                  <td className="mono">{dur}s</td>
                  <td className="mono">阈值 {threshold}s</td>
                  <td>
                    {ready ? <Tag kind="ok">已配音</Tag> : <Tag kind="warn">未配音</Tag>}
                    {!ok ? <Tag kind="bad">偏短</Tag> : null}
                  </td>
                  <td>
                    <button
                      className="btn small"
                      data-preview
                      disabled={!ready}
                      onClick={() => setPlaying(playing === p.n ? null : p.n)}
                    >
                      ▶ 试听
                    </button>{' '}
                    <button
                      className="btn small"
                      disabled={running}
                      onClick={() => void run('tts', [])}
                    >
                      配音 / 重录
                    </button>
                    {playing === p.n && ready ? (
                      <audio controls autoPlay src={artifactUrl(project, String(p.n).padStart(2, '0') + '.mp3')} />
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>角色映射</h3>
        <table>
          <thead>
            <tr>
              <th>角色</th>
              <th>音色</th>
              <th>语速</th>
              <th>音高</th>
              <th>说明</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(cfg?.voices || {}).map(([role, v]) => {
              const item = voiceItems(spec, cfg?.lang || 'yue').find((x) => x.voice === v.voice);
              return (
                <tr key={role}>
                  <td>【{role}】</td>
                  <td className="mono">{v.voice}</td>
                  <td className="mono">{v.rate}</td>
                  <td className="mono">{v.pitch}</td>
                  <td className="srcline">{item?.desc || '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="note">
          配音走 <span className="mono">sb.mjs tts</span>；本机没装 edge-tts 时会原样报后端错误，不做假音。
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>命令输出（原文透传）</h3>
        <LogView entries={log} />
      </div>
    </div>
  );
}
