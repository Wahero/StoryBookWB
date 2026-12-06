/**
 * 写稿控制台
 *
 *  MCode 助手（默认）：点「排队给助手写稿」→ 入队 → 助手接单写稿 → 直接落盘 pages.json
 *  并自动跑门禁 → 页面轮询到完成就自动刷新分镜。全程唔使用户在页面与助手之间复制粘贴。
 *
 *  平台 API（自备 key）：直接调 OpenAI 兼容的 /chat/completions 起草，key 只存本机浏览器。
 */
import React, { useCallback, useEffect, useState } from 'react';
import { cancelJob, createDraft, getJob, listJobs, testProvider } from '../api';
import { Tag } from '../components';
import { useWorkbench } from '../state';
import type { DraftCreateResult, DraftJob } from '../types';

const STATUS_TEXT: Record<string, string> = {
  pending: '排队中，等助手接单',
  claimed: '助手已接单，写稿中',
  done: '已交稿并落盘',
  failed: '失败'
};

export function WriteConsole(): React.ReactElement {
  const { project, cfg, prefs, setPrefs, reloadPages, toast, health } = useWorkbench();
  const p = prefs.provider;
  const [title, setTitle] = useState('');
  const [pageCount, setPageCount] = useState(12);
  const [chars, setChars] = useState(24);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<DraftCreateResult | null>(null);
  const [job, setJob] = useState<DraftJob | null>(null);
  const [jobs, setJobs] = useState<DraftJob[]>([]);
  const [showKey, setShowKey] = useState(false);

  const reloadJobs = useCallback(() => {
    listJobs()
      .then((r) => setJobs(r.jobs || []))
      .catch(() => setJobs([]));
  }, []);

  useEffect(reloadJobs, [reloadJobs]);

  const setProvider = (k: string, v: unknown) => setPrefs({ provider: { ...p, [k]: v } });

  const doDraft = async () => {
    if (!title.trim()) return;
    setBusy(true);
    try {
      const r = await createDraft(project || '', {
        title: title.trim(),
        lang: cfg?.lang || 'yue',
        age_band: cfg?.age_band || '5-6',
        page_count: pageCount,
        chars_per_page: chars,
        provider: p
      });
      setRes(r);
      reloadJobs();
      if (r.mode === 'mcode') {
        if (r.job) setJob(r.job);
        if (r.queue === 'mcp') {
          toast('已入队，等助手接单（页面会自动更新，唔使复制粘贴）');
        } else if (r.instruction) {
          try {
            await navigator.clipboard.writeText(r.instruction);
          } catch {
            /* 剪贴板不可用就手动复制下面的文本 */
          }
        }
      }
    } catch (e) {
      setRes({ ok: false, mode: p.mode, error: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const doTest = async () => {
    setBusy(true);
    try {
      const r = await testProvider(project || '', p);
      setRes(r.ok ? { ok: true, mode: 'api', note: '连接成功：' + (r.reply || '') } : { ok: false, mode: 'api', error: r.error });
    } catch (e) {
      setRes({ ok: false, mode: 'api', error: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  /* 队列轮询：助手交稿后自动刷新分镜 */
  useEffect(() => {
    if (!job) return;
    if (job.status !== 'pending' && job.status !== 'claimed') return;
    let alive = true;
    const timer = window.setInterval(() => {
      void (async () => {
        try {
          const r = await getJob(job.id);
          if (!alive || !r.job) return;
          setJob(r.job);
          if (r.job.status === 'done') {
            await reloadPages();
            reloadJobs();
            toast('助手已交稿：' + (r.job.pages || 0) + ' 页已写进 pages.json，分镜已刷新');
          }
        } catch {
          /* 下一轮再试 */
        }
      })();
    }, 2000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [job, reloadPages, reloadJobs, toast]);

  const doCancel = async () => {
    if (!job) return;
    try {
      const r = await cancelJob(job.id);
      if (r.job) setJob(r.job);
      reloadJobs();
      toast(r.ok ? '已取消任务 ' + job.id : '取消失败：' + (r.error || '未知原因'));
    } catch (e) {
      toast('取消失败：' + (e as Error).message);
    }
  };

  return (
    <div className="card">
      <h3 style={{ marginTop: 0 }}>写稿通道</h3>
      <div className="row">
        <label className="inline">
          <input type="radio" checked={p.mode === 'mcode'} onChange={() => setProvider('mode', 'mcode')} />
          MCode 助手（队列接单）
        </label>
        <label className="inline">
          <input type="radio" checked={p.mode === 'api'} onChange={() => setProvider('mode', 'api')} />
          平台 API（自备 key）
        </label>
        <span className="srcline">
          {p.mode === 'mcode'
            ? '点一下入队，助手接单写稿后直接落盘并自动跑门禁，页面自己更新，唔使复制粘贴。装了「写稿接单员」插件的话约 30 秒自动接单。'
            : '直接调 OpenAI 兼容接口起草，可无人值守批量；key 只存本机浏览器。'}
        </span>
      </div>

      {p.mode === 'api' ? (
        <div style={{ marginTop: 10 }}>
          <div className="row">
            <label className="inline grow">
              供应商
              <input
                type="text"
                value={p.provider}
                placeholder="MiniMax / OpenAI / Claude / 本地 vLLM…"
                onChange={(e) => setProvider('provider', e.target.value)}
                style={{ width: '100%' }}
              />
            </label>
            <label className="inline grow">
              Base URL
              <input
                type="text"
                value={p.baseUrl}
                placeholder="https://…/v1"
                onChange={(e) => setProvider('baseUrl', e.target.value)}
                style={{ width: '100%' }}
              />
            </label>
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <label className="inline grow">
              API Key（只存在本机浏览器）
              <input
                type={showKey ? 'text' : 'password'}
                value={p.apiKey}
                placeholder="留空则不带鉴权头（本地模型常用）"
                onChange={(e) => setProvider('apiKey', e.target.value)}
                style={{ width: '100%' }}
              />
            </label>
            <button className="btn small" onClick={() => setShowKey(!showKey)}>
              {showKey ? '隐藏' : '显示'}
            </button>
            <label className="inline grow">
              模型
              <input
                type="text"
                value={p.model}
                placeholder="模型名"
                onChange={(e) => setProvider('model', e.target.value)}
                style={{ width: '100%' }}
              />
            </label>
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <label className="inline">
              温度
              <input
                type="number"
                value={p.temperature}
                min={0}
                max={2}
                step={0.1}
                onChange={(e) => setProvider('temperature', Number(e.target.value))}
                style={{ width: 80 }}
              />
            </label>
            <label className="inline">
              max tokens
              <input
                type="number"
                value={p.maxTokens}
                min={1000}
                step={1000}
                onChange={(e) => setProvider('maxTokens', Number(e.target.value))}
                style={{ width: 100 }}
              />
            </label>
            <label className="inline">
              超时（秒）
              <input
                type="number"
                value={p.timeoutSec}
                min={30}
                step={30}
                onChange={(e) => setProvider('timeoutSec', Number(e.target.value))}
                style={{ width: 90 }}
              />
            </label>
            <button className="btn" disabled={busy || (!p.baseUrl && !health?.llm?.configured)} onClick={() => void doTest()}>
              测试连接
            </button>
          </div>
          <div className="note">
            这组设置（供应商 / Base URL / Key / 模型 / 温度 / 超时）是<strong>全机一份、所有项目共用</strong>，切项目唔使再填。
            Key 只存在本机浏览器（localStorage），不随 projects.json 走，也不会上传到别处；团队共享场景建议改用环境变量或服务端代理。
            {health?.llm?.configured ? (
              <div style={{ marginTop: 8 }}>
                <Tag kind="ok">服务端已配好写稿后端</Tag>
                <span className="mono"> {health.llm.model}</span>
                <span className="srcline"> · {health.llm.baseUrl}</span>
                <div className="srcline" style={{ marginTop: 4 }}>
                  下面嘅 Base URL / Key / 模型<strong>留空就自动用服务端</strong>（Key 唔经过浏览器、唔落 localStorage）；填咗就以你填嘅为准。
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="row" style={{ marginTop: 12 }}>
        <label className="inline grow">
          主题
          <input
            type="text"
            value={title}
            placeholder="例：小蝸牛搬家"
            onChange={(e) => setTitle(e.target.value)}
            style={{ width: '100%' }}
          />
        </label>
        <label className="inline">
          页数
          <input type="number" value={pageCount} min={4} max={40} onChange={(e) => setPageCount(Number(e.target.value))} style={{ width: 80 }} />
        </label>
        <label className="inline">
          每页字数
          <input type="number" value={chars} min={8} max={120} onChange={(e) => setChars(Number(e.target.value))} style={{ width: 90 }} />
        </label>
        <button className="btn primary" disabled={busy || !title.trim()} onClick={() => void doDraft()}>
          {p.mode === 'mcode' ? '排队给助手写稿' : '直接起草'}
        </button>
      </div>

      {res ? (
        <div className="note">
          {res.ok ? (
            res.mode === 'mcode' ? (
              <>
                <b>已入队：{res.id}</b>
                {res.note ? '（' + res.note + '）' : ''}
                {res.instruction ? (
                  <>
                    <details style={{ marginTop: 8 }}>
                      <summary>手动复制指令（助手离线时的兜底）</summary>
                      <pre style={{ whiteSpace: 'pre-wrap' }}>{res.instruction}</pre>
                    </details>
                  </>
                ) : null}
              </>
            ) : (
              <>
                <Tag kind="ok">已起草</Tag> 已写进 pages.json（{res.pages} 页），刷新分镜即可看到。
              </>
            )
          ) : (
            <>
              <Tag kind="bad">失败</Tag> {res.error}
              {res.raw ? <pre style={{ whiteSpace: 'pre-wrap' }}>{res.raw}</pre> : null}
            </>
          )}
        </div>
      ) : null}

      {job ? (
        <div className="note" style={{ marginTop: 10 }}>
          <b>当前任务 {job.id}</b>
          <span>
            {' '}
            <Tag kind={job.status === 'done' ? 'ok' : job.status === 'failed' ? 'bad' : 'info'}>
              {STATUS_TEXT[job.status] || job.status}
            </Tag>
          </span>
          {job.status === 'pending' ? ' 助手接单后会自动写稿、落盘并跑门禁，页面每 2 秒查一次。' : null}
          {job.status === 'claimed' ? ' 助手正在写稿中……' : null}
          {job.status === 'done' ? ' 已写进 pages.json（' + (job.pages || 0) + ' 页），分镜已自动刷新。' : null}
          {job.status === 'failed' ? ' ' + String(job.error || '') : null}
          {job.gate ? (
            <div style={{ marginTop: 6 }}>
              门禁：{job.gate.pass ? '通过' : '未通过'}（FAIL ' + (job.gate.fail || 0) + ' · WARN ' + (job.gate.warn || 0) + '）
            </div>
          ) : null}
          {job.status === 'pending' || job.status === 'claimed' ? (
            <div style={{ marginTop: 6 }}>
              <button className="btn small" onClick={() => void doCancel()}>
                取消任务
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {jobs.length ? (
        <table style={{ marginTop: 10 }}>
          <thead>
            <tr>
              <th>任务</th>
              <th>主题</th>
              <th>规格</th>
              <th>状态</th>
              <th>时间</th>
            </tr>
          </thead>
          <tbody>
            {jobs.map((d) => (
              <tr key={d.id}>
                <td className="mono">{d.id}</td>
                <td>{d.title}</td>
                <td>
                  {d.age_band} 岁 · {d.page_count} 页 · 每页 ≤{d.chars_per_page} 字 · {d.lang === 'zh' ? '国语' : '粤语'}
                </td>
                <td>{STATUS_TEXT[d.status] || d.status}</td>
                <td className="srcline">{String(d.createdAt).replace('T', ' ').slice(0, 16)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </div>
  );
}
