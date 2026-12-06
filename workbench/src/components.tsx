/**
 * 通用展示组件（沿用 M0 原型的视觉语言）
 */
import React from 'react';
import type { SpecItem } from './types';

export function SourceBadge({ item }: { item?: SpecItem | null }): React.ReactElement | null {
  if (!item) return null;
  const src = item.source || 'builtin';
  const label = src === 'global' ? '全局自定义' : src === 'project' ? '项目自定义' : '内置';
  return <span className={'badge src' + (src === 'builtin' ? '' : ' custom')}>{label}</span>;
}

// 统一试听管理：点别处就停声（声音/音乐/视频都算）
let bgmAudioEl: HTMLAudioElement | null = null;

export function stopAllPreview(): void {
  document.querySelectorAll('audio').forEach((a) => {
    try {
      a.pause();
    } catch {
      /* ignore */
    }
  });
  if (bgmAudioEl) {
    try {
      bgmAudioEl.pause();
      bgmAudioEl.dataset.mood = '';
    } catch {
      /* ignore */
    }
  }
}

// 点非试听元素就停声（试听键自己那一下不打断）
document.addEventListener(
  'click',
  (e) => {
    const el = e.target as HTMLElement | null;
    const onPreview = el && el.closest && el.closest('[data-preview],[data-bgm],audio,video');
    if (!onPreview) stopAllPreview();
  },
  true
);
export function previewBgm(mood: string): void {
  try {
    if (!bgmAudioEl) {
      bgmAudioEl = new Audio();
      bgmAudioEl.volume = 0.6;
    }
    if (bgmAudioEl.dataset.mood === mood && !bgmAudioEl.paused) {
      bgmAudioEl.pause();
      bgmAudioEl.dataset.mood = '';
      return;
    }
    bgmAudioEl.src = '/api/bgm/' + encodeURIComponent(mood) + '.mp3';
    bgmAudioEl.dataset.mood = mood;
    void bgmAudioEl.play();
  } catch (e) {
    /* 播放失败由浏览器控制台报，不打断界面 */
  }
}

export function Tag({
  kind = 'info',
  children
}: {
  kind?: 'ok' | 'warn' | 'bad' | 'info';
  children: React.ReactNode;
}): React.ReactElement {
  return <span className={'tag ' + kind}>{children}</span>;
}

/** 数据源不可用时的明确提示（不内嵌一份兜底清单）。 */
export function DataSourceNotice({
  title,
  detail,
  onRetry
}: {
  title: string;
  detail?: string;
  onRetry?: () => void;
}): React.ReactElement {
  return (
    <div className="datasource bad">
      <div className="grow">
        <b>{title}</b>
        {detail ? <div className="mini" style={{ marginTop: 4 }}>{detail}</div> : null}
      </div>
      {onRetry ? (
        <button className="btn small" onClick={onRetry}>
          重试
        </button>
      ) : null}
    </div>
  );
}

export function SourceHint({ source }: { source?: string }): React.ReactElement | null {
  if (!source) return null;
  const label = source === 'cli' ? '真 CLI（sb.mjs spec --json）' : 'mock 回落（mock/spec.json）';
  return (
    <span className={'badge ' + (source === 'cli' ? 'info' : 'warn')} title="选项清单的来源">
      清单来源：{label}
    </span>
  );
}

export function LogView({ entries }: { entries: { stream: string; text: string }[] }): React.ReactElement {
  return (
    <div className="log">
      {entries.length === 0 ? <span style={{ opacity: 0.6 }}>（还没有命令输出）</span> : null}
      {entries.map((e, i) => (
        <div key={i} className={e.stream === 'stderr' ? 'err' : ''}>
          {e.text}
        </div>
      ))}
    </div>
  );
}
