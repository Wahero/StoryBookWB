/**
 * ② 分镜 · 可编辑表格 + 实时校验
 */
import React, { useEffect, useRef, useState } from 'react';
import { DataSourceNotice, SourceHint, Tag } from '../components';
import { bandOf, charsLimit, isYue, pageRange } from '../spec';
import { useWorkbench } from '../state';
import { WriteConsole } from './WriteConsole';
import { getJob, writeDraft } from '../api';
import { countChars, splitSentences, validateNarration, validateVisual } from '../validation';
import type { PageEntry, WriteDraftResult } from '../types';

export function ScriptView(): React.ReactElement {
  const { spec, specError, cfg, updateCfg, wording, sync, saveNow, focusPage, setFocusPage, reloadSpec, reloadPages, toast, prefs, project } =
    useWorkbench();
  const rowRefs = useRef<Record<number, HTMLTableRowElement | null>>({});

  /* 一行提示词 → 出一稿 → 用户在下面表格里修订 */
  const [brief, setBrief] = useState('');
  const [writePages, setWritePages] = useState(4);
  const [writeMode, setWriteMode] = useState<'draft' | 'append'>('draft');
  const [writing, setWriting] = useState(false);
  const [writeRes, setWriteRes] = useState<WriteDraftResult | null>(null);

  const doWrite = async () => {
    if (!brief.trim() || !project) return;
    setWriting(true);
    try {
      const r = await writeDraft(project, {
        prompt: brief.trim(),
        pages: writePages,
        mode: writeMode,
        lang: cfg?.lang || 'yue',
        age_band: cfg?.age_band || '5-6',
        chars_per_page: cfg?.chars_per_page || undefined,
        title: cfg?.title || '',
        provider: prefs.provider
      });
      setWriteRes(r);
      if (r.ok && r.mode === 'api') {
        await reloadPages();
        toast('写好 ' + (r.pages || 0) + ' 页，已落盘并刷新分镜（可以直接在下面表格改）');
      } else if (r.ok && r.mode === 'queue') {
        toast('已入队，等助手接单（交稿后页面会自动刷新）');
      } else if (!r.ok) {
        toast('写稿失败：' + (r.error || '未知原因'));
      }
    } catch (e) {
      setWriteRes({ ok: false, mode: 'api', error: (e as Error).message });
    } finally {
      setWriting(false);
    }
  };

  /* 队列模式：助手交稿后自动刷新分镜 */
  useEffect(() => {
    const id = writeRes && writeRes.ok && writeRes.mode === 'queue' ? writeRes.id : null;
    if (!id) return;
    let alive = true;
    const timer = window.setInterval(() => {
      void (async () => {
        try {
          const r = await getJob(id);
          if (!alive || !r.job) return;
          if (r.job.status === 'done') {
            await reloadPages();
            toast('助手已交稿：' + (r.job.pages || 0) + ' 页已落盘，分镜已刷新');
            setWriteRes((cur) => (cur && cur.id === id ? { ...cur, mode: 'api', pages: r.job?.pages } : cur));
          } else if (r.job.status === 'failed') {
            setWriteRes((cur) => (cur && cur.id === id ? { ...cur, ok: false, error: r.job?.error || '助手未能完成' } : cur));
          }
        } catch {
          /* 下一轮再试 */
        }
      })();
    }, 2500);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [writeRes, reloadPages, toast]);

  useEffect(() => {
    if (focusPage == null) return;
    const el = rowRefs.current[focusPage];
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center' });
  }, [focusPage]);

  if (!spec) {
    return (
      <div>
        <h2>② 分镜</h2>
        <div className="card">
          <DataSourceNotice
            title="数据源不可用：读不到分龄档与措辞规则"
            detail={specError || '校验上限来自接口，接口不通时不做本地猜测。'}
            onRetry={() => void reloadSpec()}
          />
        </div>
      </div>
    );
  }

  const pages: PageEntry[] = cfg?.pages || [];
  const band = bandOf(spec, cfg?.age_band);
  const limit = charsLimit(spec, cfg);
  const range = pageRange(spec, cfg);
  const ctx = { band, charsLimit: limit, isYue: isYue(cfg), rules: wording };
  const totalChars = pages.reduce((a, p) => a + countChars(p.narration), 0);

  const setPage = (n: number, key: 'narration' | 'visual', value: string) => {
    const next = pages.map((p) => (p.n === n ? { ...p, [key]: value } : p));
    updateCfg({ pages: next });
  };

  const addPage = () => {
    const n = pages.length ? Math.max(...pages.map((p) => p.n)) + 1 : 1;
    updateCfg({ pages: [...pages, { n, narration: '', visual: '' }] });
  };

  const removePage = (n: number) => {
    updateCfg({ pages: pages.filter((p) => p.n !== n) });
  };

  const move = (n: number, dir: -1 | 1) => {
    const idx = pages.findIndex((p) => p.n === n);
    const j = idx + dir;
    if (idx < 0 || j < 0 || j >= pages.length) return;
    const next = [...pages];
    [next[idx], next[j]] = [next[j], next[idx]];
    updateCfg({ pages: next.map((p, i) => ({ ...p, n: i + 1 })) });
  };

  const syncLabel =
    sync === 'saved' ? '已同步' : sync === 'pending' ? '待同步' : sync === 'error' ? '同步失败' : '未改动';

  return (
    <div>
      <WriteConsole />
      <h2>② 分镜 · 写稿与实时校验</h2>
      <div className="note">
        <b>两栏各管一样，唔会互相影响</b>：<b>旁白</b> → 配音 + 字幕（声音同字幕出自佢）；<b>画面描述</b> → 出图提示词 → 画面（字幕里唔会出现）。
        改完要重跑：改旁白 → <span className="mono">tts</span> + <span className="mono">sync</span>；改画面描述 → <span className="mono">prompts</span> + <span className="mono">images</span>；加页/删页 → 全部重跑。
      </div>

      {/* 一行提示词 → 出一稿 → 用户修订 */}
      <div className="card">
        <div className="row">
          <input
            className="grow"
            value={brief}
            onChange={(e) => setBrief(e.target.value)}
            placeholder="一句话讲你想讲嘅故事，例：小乌龟第一次学游泳，唔敢落水"
            style={{ minWidth: 260 }}
          />
          <label className="inline">
            页数
            <input
              type="number"
              min={1}
              max={40}
              value={writePages}
              onChange={(e) => setWritePages(Number(e.target.value))}
              style={{ width: 70 }}
            />
          </label>
          <select value={writeMode} onChange={(e) => setWriteMode(e.target.value as 'draft' | 'append')}>
            <option value="draft">起稿（替换全部分镜）</option>
            <option value="append">续写（接着现有页往后写）</option>
          </select>
          <button className="btn primary" disabled={writing || !brief.trim()} onClick={() => void doWrite()}>
            {writing ? '写紧…' : '写稿'}
          </button>
        </div>
        <div className="srcline" style={{ marginTop: 8 }}>
          写出来嘅稿会直接落盘 pages.json 并自动跑门禁。<b>建议先出 4-5 页草稿</b>，喺下面表格改满意，再用「续写」补齐。改完照旧要重跑对应环节（旁白 → tts/sync，画面描述 → prompts/images）。
        </div>
        {writeRes ? (
          <div className="note" style={{ marginTop: 8 }}>
            {writeRes.ok ? (
              <>
                <Tag kind="ok">{writeRes.mode === 'queue' ? '已入队' : '已写好'}</Tag>{' '}
                {writeRes.mode === 'queue'
                  ? '任务 ' + writeRes.id + '：已进写稿队列，等接单后会自动落盘并刷新分镜。'
                  : '新增 ' + writeRes.pages + ' 页（全书 ' + writeRes.total + ' 页）· ' + (writeRes.note || '')}
                {writeRes.mode === 'queue' ? (
                  <div className="srcline" style={{ marginTop: 4 }}>
                    队列要有人接单才会写稿：装「写稿接单员」插件（本机 MCode 每 30 秒查一次队列），
                    或者有助手在线时讲一句「接单」。页面每 2.5 秒查一次任务状态，接到就自动刷新。
                  </div>
                ) : null}
                {writeRes.mode === 'queue' && writeRes.pages ? (
                  <div className="srcline" style={{ marginTop: 4 }}>助手已写 {writeRes.pages} 页，正在落盘……</div>
                ) : null}
                {writeRes.gate ? (
                  <span className="srcline">
                    {' 门禁：' + (writeRes.gate.pass ? '通过' : '未通过（FAIL ' + writeRes.gate.fail + ' · WARN ' + writeRes.gate.warn + '）')}
                  </span>
                ) : null}
                {writeRes.gate && writeRes.gate.problems && writeRes.gate.problems.length ? (
                  <div className="srcline" style={{ marginTop: 4 }}>
                    {writeRes.gate.problems
                      .filter((p) => p.cat === 'story' || p.cat === 'wording' || p.cat === 'visual')
                      .slice(0, 4)
                      .map((p, i) => (
                        <span key={i}>
                          {i > 0 ? '；' : ''}
                          {p.msg}
                        </span>
                      ))}
                  </div>
                ) : null}
              </>
            ) : (
              <>
                <Tag kind="bad">失败</Tag> {writeRes.error}
              </>
            )}
          </div>
        ) : null}
      </div>
      <p className="hint">
        唯一事实源是 <span className="mono">pages.json</span>；界面只编辑它，产物都是派生物。
        <SourceHint source={spec.source} />
      </p>

      <div className="row" style={{ marginBottom: 10 }}>
        <span className="chip">{range ? range[0] + '-' + range[1] : '—'} 页（{cfg?.age_band || '—'} 档）</span>
        <span className="chip">每页 ≤{limit || '—'} 字</span>
        <span className="chip">每句 ≤{band?.sentence || '—'} 字</span>
        <span className="chip">
          现 {pages.length} 页 · 共 {totalChars} 字
        </span>
        <span className={'chip ' + (sync === 'error' ? 'bad' : sync === 'saved' ? 'ok' : '')}>{syncLabel}</span>
        <button className="btn small" onClick={() => void saveNow()}>
          立即写回 pages.json
        </button>
      </div>

      <div className="card">
        <table>
          <thead>
            <tr>
              <th style={{ width: 46 }}>页</th>
              <th style={{ width: '36%' }}>narration（旁白）</th>
              <th>visual（画面描述）</th>
              <th style={{ width: 84 }}>字数</th>
              <th style={{ width: 210 }}>实时校验</th>
              <th style={{ width: 92 }} />
            </tr>
          </thead>
          <tbody>
            {pages.map((p) => {
              const issues = [...validateNarration(p.narration, ctx), ...validateVisual(p.visual)];
              const chars = countChars(p.narration);
              const bad = issues.some((i) => i.sev === 'FAIL');
              return (
                <tr
                  key={p.n}
                  ref={(el) => {
                    rowRefs.current[p.n] = el;
                  }}
                  className={bad ? 'bad' : ''}
                  style={
                    focusPage === p.n
                      ? { outline: '2px solid var(--accent)', outlineOffset: -2 }
                      : undefined
                  }
                >
                  <td>{String(p.n).padStart(2, '0')}</td>
                  <td>
                    <textarea
                      value={p.narration}
                      rows={2}
                      style={{ width: '100%' }}
                      onChange={(e) => setPage(p.n, 'narration', e.target.value)}
                      onFocus={() => setFocusPage(p.n)}
                    />
                  </td>
                  <td>
                    <textarea
                      value={p.visual}
                      rows={3}
                      style={{ width: '100%' }}
                      onChange={(e) => setPage(p.n, 'visual', e.target.value)}
                    />
                  </td>
                  <td className="mono">
                    <b>{chars}</b>/{limit || '—'} 字
                    {chars > limit ? (
                      <>
                        {' '}
                        <Tag kind="bad">超</Tag>
                      </>
                    ) : null}
                    <div className="mini">{splitSentences(p.narration).length} 句</div>
                  </td>
                  <td>
                    {issues.length ? (
                      issues.map((i, k) => (
                        <Tag key={k} kind={i.sev === 'FAIL' ? 'bad' : 'warn'}>
                          {i.msg}
                        </Tag>
                      ))
                    ) : (
                      <Tag kind="ok">无问题</Tag>
                    )}
                  </td>
                  <td>
                    <button className="btn small" onClick={() => move(p.n, -1)}>
                      ↑
                    </button>{' '}
                    <button className="btn small" onClick={() => move(p.n, 1)}>
                      ↓
                    </button>{' '}
                    <button className="btn small" onClick={() => removePage(p.n)}>
                      删
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="row" style={{ marginTop: 10 }}>
          <button className="btn small" onClick={addPage}>
            + 加一页
          </button>
          <span className="srcline">
            编辑后 800ms 防抖写回 pages.json；「改文案请改 pages.json 后重跑」是唯一路径。
          </span>
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>写稿规则提醒</h3>
        <div className="srcline">
          粤语稿：繁体 + 粤语词（「背住」→「孭住」、「吃」→「食」、「看」→「睇」、「什么」→「乜嘢」）；
          国语稿：分龄句长 + 七军规。
        </div>
        {wording?.yueWords?.length ? (
          <div className="mini" style={{ marginTop: 8 }}>
            当前国语词对照表共 {wording.yueWords.length} 组，来自 {wording.source === 'cli' ? 'CLI 规则镜像' : 'sidecar 回落'}。
          </div>
        ) : null}
      </div>
    </div>
  );
}
