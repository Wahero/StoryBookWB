/**
 * ① 设置 · 基本信息 + 画幅 / 画风 / BGM / 声线 / 声音后端 / 输出格式
 *
 * 全部选项来自 GET /spec（CLI 或 mock 回落），前端不硬编码清单。
 */
import React, { useState } from 'react';
import { api } from '../api';
import { DataSourceNotice, SourceBadge, SourceHint, previewBgm } from '../components';
import { bandOf, findItem, groupItems, isYue, pageRange, voiceForLang, voiceItems } from '../spec';
import { useWorkbench } from '../state';
import type { CatalogProblem, PagesConfig } from '../types';

export function SettingsView(): React.ReactElement {
  const { spec, specError, cfg, updateCfg, prefs, setPrefs, project, reloadSpec, toast, wording } = useWorkbench();
  const [catText, setCatText] = useState('');
  const [catName, setCatName] = useState('import');
  const [catScope, setCatScope] = useState<'project' | 'global'>('project');
  const [catProblems, setCatProblems] = useState<CatalogProblem[]>([]);
  const [catSummary, setCatSummary] = useState<string>('');
  const [catBusy, setCatBusy] = useState(false);

  if (!spec) {
    return (
      <div>
        <h2>① 设置</h2>
        <div className="card">
          <DataSourceNotice
            title="数据源不可用：读不到选项目录"
            detail={specError || 'sidecar 没返回 spec。先确认 npm run sidecar 已启动，再重试。'}
            onRetry={() => void reloadSpec()}
          />
          <p className="hint" style={{ marginTop: 12 }}>
            画幅 / 画风 / BGM / 声线 / 输出格式都不在界面里写死——接口不可用时宁可空着，也不用一份内嵌清单糊弄用户。
          </p>
        </div>
      </div>
    );
  }

  const bands = spec.meta?.ageBands || [];
  const band = bandOf(spec, cfg?.age_band);
  const yue = isYue(cfg);
  const items = (g: string) => groupItems(spec, g);
  const range = pageRange(spec, cfg);
  const bgmItem = findItem(spec, 'bgm', cfg?.mood);
  const resolutions = Array.from(
    new Set(
      items('aspect')
        .flatMap((a) => [a.w720 ? '720p' : null, a.w1080 ? '1080p' : null])
        .filter(Boolean) as string[]
    )
  );

  const patch = (p: Partial<PagesConfig>) => updateCfg(p);

  const switchLang = (lang: string) => {
    const nextVoices: PagesConfig['voices'] = {};
    for (const [role, v] of Object.entries(cfg?.voices || {})) {
      const item = voiceForLang(spec, role, lang);
      nextVoices[role] = item
        ? { voice: item.voice || v.voice, rate: item.rate ?? v.rate, pitch: item.pitch ?? v.pitch }
        : v;
    }
    patch({ lang, voices: nextVoices });
  };

  const setRoleVoice = (role: string, voiceId: string) => {
    const item = voiceItems(spec, cfg?.lang || 'yue').find((v) => v.id === voiceId);
    if (!item) return;
    const next = { ...(cfg?.voices || {}) };
    next[role] = { voice: item.voice || '', rate: item.rate, pitch: item.pitch };
    patch({ voices: next });
  };

  const renameRole = (oldName: string, newName: string) => {
    if (!newName || newName === oldName) return;
    const next: PagesConfig['voices'] = {};
    for (const [k, v] of Object.entries(cfg?.voices || {})) {
      if (k === oldName) next[newName] = v;
      else next[k] = v;
    }
    patch({ voices: next });
  };

  const doValidate = async () => {
    if (!project) return;
    setCatBusy(true);
    try {
      const r = await api.catalogValidate(project, { text: catText, name: catName, scope: catScope });
      setCatProblems(r.problems || []);
      const s = r.summary;
      const stat = s
        ? '新增 ' + (s.added ?? 0) + ' · 覆盖 ' + (s.overridden ?? 0) + ' · 移除 ' + (s.removed ?? 0) + ' · 跳过 ' + (s.skipped ?? 0)
        : Object.entries(r.counts || {}).map(([g, n]) => g + ' ' + n + ' 条').join('、');
      setCatSummary(
        r.ok
          ? '预检通过（来源：' + (r.source || '未知') + '）：' + stat
          : '预检未通过，存在阻断项，不会导入'
      );
    } catch (e) {
      setCatProblems([{ code: 'E-NET', level: 'error', msg: (e as Error).message }]);
      setCatSummary('');
    } finally {
      setCatBusy(false);
    }
  };

  const doImport = async () => {
    if (!project) return;
    setCatBusy(true);
    try {
      const r = await api.catalogImport(project, { text: catText, name: catName, scope: catScope });
      setCatProblems(r.problems || []);
      if (r.ok) {
        setCatSummary(
          '导入成功（来源：' + (r.source || '未知') + '）' +
            (r.added?.length ? ' · 新增 ' + r.added.join('、') : '') +
            (r.overridden?.length ? ' · 覆盖 ' + r.overridden.join('、') : '')
        );
        await reloadSpec();
        toast('选项目录已生效，清单角标已更新');
      } else {
        setCatSummary('导入被拒绝（不合法条目不导入）');
      }
    } catch (e) {
      setCatProblems([{ code: 'E-NET', level: 'error', msg: (e as Error).message }]);
      setCatSummary('');
    } finally {
      setCatBusy(false);
    }
  };

  return (
    <div>
      <h2>① 设置 · 画幅 / 画风 / BGM / 声线 / 输出格式</h2>
      <p className="hint">
        选项全部来自接口 <span className="mono">GET /spec</span>（{spec.source === 'cli' ? '真 CLI' : 'mock 回落'}），界面不硬编码任何清单。
        <SourceHint source={spec.source} />
      </p>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>基本信息</h3>
        <div className="row">
          <label className="inline">
            项目名{' '}
            <input
              type="text"
              value={cfg?.title || ''}
              onChange={(e) => patch({ title: e.target.value })}
              style={{ width: 160 }}
            />
          </label>
          <label className="inline">
            年龄段{' '}
            <select value={cfg?.age_band || ''} onChange={(e) => patch({ age_band: e.target.value })} disabled={!bands.length}>
              {bands.length === 0 ? <option value="">（接口未提供分龄档）</option> : null}
              {bands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.id} 岁
                </option>
              ))}
            </select>
          </label>
          <label className="inline">
            语言{' '}
            <select value={cfg?.lang || 'yue'} onChange={(e) => switchLang(e.target.value)}>
              <option value="yue">粤语（繁体口语稿）</option>
              <option value="zh">国语</option>
            </select>
          </label>
          <label className="inline">
            分辨率{' '}
            <select value={cfg?.resolution || ''} onChange={(e) => patch({ resolution: e.target.value })}>
              {resolutions.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </label>
          <label className="inline">
            字幕注音{' '}
            <select
              value={cfg?.pinyin === null || cfg?.pinyin === undefined ? '' : cfg.pinyin ? 'on' : 'off'}
              onChange={(e) =>
                patch({ pinyin: e.target.value === '' ? null : e.target.value === 'on' })
              }
            >
              <option value="">{yue ? '默认关（粤语）' : '默认开（国语）'}</option>
              <option value="on">强制开</option>
              <option value="off">强制关</option>
            </select>
          </label>
          <label className="inline">
            总页数{' '}
            <input
              type="number"
              min={4}
              max={40}
              value={cfg?.page_count ?? ''}
              placeholder={range ? range[0] + '-' + range[1] : '留空'}
              onChange={(e) => patch({ page_count: e.target.value === '' ? null : Number(e.target.value) })}
              style={{ width: 100 }}
            />
          </label>
          <label className="inline">
            每页字数{' '}
            <input
              type="number"
              min={8}
              max={120}
              value={cfg?.chars_per_page ?? ''}
              placeholder={band ? '≤' + band.chars : '留空'}
              onChange={(e) => patch({ chars_per_page: e.target.value === '' ? null : Number(e.target.value) })}
              style={{ width: 92 }}
            />
          </label>
        </div>
        <div className="note">
          语言切换会同时切掉声线表与注音默认值；粤语稿必须繁体口语，<span className="mono">check</span> 会扫简体字与国语词。
          <br />
          <b>规模</b>：总页数 × 每页字数 = 这本书的大小；留空 = 跟随 {cfg?.age_band || '当前'} 档建议
          {range ? '（' + range[0] + '-' + range[1] + ' 页 · ≤' + (band?.chars || 0) + ' 字/页）' : ''}。
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>画幅</h3>
        <div className="grid g4">
          {items('aspect').map((a) => (
            <div
              key={a.id}
              className={'pick' + (cfg?.aspect === a.id ? ' on' : '')}
              onClick={() => patch({ aspect: a.id })}
            >
              <h4>{a.name}</h4>
              <div className="fit">{a.fit}</div>
              <div className="sum mono">
                {a.w720}×{a.h720} · 1080p {a.w1080}×{a.h1080}
              </div>
              <SourceBadge item={a} />
            </div>
          ))}
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>
          画风 <span className="badge">{items('style').length} 种</span>
        </h3>
        <div className="grid g3">
          {items('style').map((s) => (
            <div
              key={s.id}
              className={'pick' + (cfg?.style === s.id ? ' on' : '')}
              onClick={() => patch({ style: s.id })}
            >
              <h4>{s.name}</h4>
              <div className="fit">{s.fit}</div>
              <div className="sum">{String(s.prompt || '').slice(0, 52)}…</div>
              <SourceBadge item={s} />
            </div>
          ))}
        </div>
        <div className="note">
          切换画风后提示词要重新生成（<span className="mono">sb.mjs prompts</span>），已有画面会标成「待重出」，不自动丢弃、也不自动重出（重出要花钱）。
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>背景音乐</h3>
        <div className="grid g3">
          {items('bgm').map((b) => (
            <div
              key={b.id}
              className={'pick' + (cfg?.mood === b.id ? ' on' : '')}
              onClick={() => patch({ mood: b.id })}
            >
              <h4>{b.name}</h4>
              <div className="fit">{b.fit}</div>
              <div className="row" style={{ marginTop: 8 }}>
                <button
                  className="btn small"
                  data-bgm
                  onClick={(e) => {
                    e.stopPropagation();
                    previewBgm(b.id);
                  }}
                >
                  ▶ 试听
                </button>
                <SourceBadge item={b} />
              </div>
            </div>
          ))}
        </div>
        <div className="row" style={{ marginTop: 12 }}>
          <label className="inline grow">
            音量{' '}
            <input
              type="range"
              min={0}
              max={0.5}
              step={0.01}
              value={prefs.bgmVolume}
              onChange={(e) => setPrefs({ bgmVolume: Number(e.target.value) })}
              style={{ flex: 1 }}
            />
          </label>
          <b className="mono">{prefs.bgmVolume.toFixed(2)}</b>
        </div>
        <div className="note">
          默认 0.10：0.35 会让音乐峰值与人声持平、压住旁白。
          <br />
          署名（对外发布必须保留）：<span className="mono">{bgmItem?.attribution || '—'}</span>
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>角色与声线</h3>
        <table>
          <thead>
            <tr>
              <th>角色名（= 旁白里的【】）</th>
              <th>音色</th>
              <th>语速</th>
              <th>音高</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {Object.entries(cfg?.voices || {}).map(([role, v]) => (
              <tr key={role}>
                <td>
                  <input
                    type="text"
                    defaultValue={role}
                    onBlur={(e) => renameRole(role, e.target.value.trim())}
                    style={{ width: 120 }}
                  />
                </td>
                <td>
                  <select
                    value={voiceItems(spec, cfg?.lang || 'yue').find((x) => x.id === v.voice)?.id || v.voice}
                    onChange={(e) => setRoleVoice(role, e.target.value)}
                  >
                    {voiceItems(spec, cfg?.lang || 'yue').map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name} ({x.voice})
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <input
                    type="text"
                    defaultValue={v.rate || ''}
                    onBlur={(e) => {
                      const next = { ...(cfg?.voices || {}) };
                      next[role] = { ...next[role], rate: e.target.value };
                      patch({ voices: next });
                    }}
                    style={{ width: 66 }}
                  />
                </td>
                <td>
                  <input
                    type="text"
                    defaultValue={v.pitch || ''}
                    onBlur={(e) => {
                      const next = { ...(cfg?.voices || {}) };
                      next[role] = { ...next[role], pitch: e.target.value };
                      patch({ voices: next });
                    }}
                    style={{ width: 72 }}
                  />
                </td>
                <td>
                  <button
                    className="btn small"
                    onClick={() => {
                      const next = { ...(cfg?.voices || {}) };
                      delete next[role];
                      patch({ voices: next });
                    }}
                  >
                    删
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="row" style={{ marginTop: 10 }}>
          <button
            className="btn small"
            onClick={() => {
              const list = voiceItems(spec, cfg?.lang || 'yue');
              const next = { ...(cfg?.voices || {}) };
              let i = 1;
              while (next['新角色' + i]) i++;
              const key = '新角色' + i;
              next[key] = { voice: list[0]?.voice || '', rate: list[0]?.rate, pitch: list[0]?.pitch };
              patch({ voices: next });
            }}
          >
            + 加角色
          </button>
          <span className="srcline">繁简角色名互通；旁白里的【角色名】要和这里的键一致。</span>
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>声音后端</h3>
        <div className="grid g3">
          {items('sound').map((s) => (
            <div key={s.id} className="pick static">
              <h4>{s.name}</h4>
              <div className="fit">{s.desc}</div>
              <div className="sum mono">{s.kind}</div>
              <SourceBadge item={s} />
            </div>
          ))}
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>输出格式</h3>
        <div className="grid g4">
          {items('format').map((f) => (
            <label
              key={f.id}
              className="inline"
              style={{ display: 'flex', gap: 8, alignItems: 'flex-start', background: '#fffdf8', border: '2px solid var(--line)', borderRadius: 12, padding: 10 }}
            >
              <input
                type="checkbox"
                checked={prefs.formats.includes(f.id)}
                onChange={(e) =>
                  setPrefs({
                    formats: e.target.checked
                      ? [...prefs.formats, f.id]
                      : prefs.formats.filter((x) => x !== f.id)
                  })
                }
              />
              <span>
                <b>{f.name}</b>
                <br />
                <span className="srcline">{f.note}</span>
              </span>
              <SourceBadge item={f} />
            </label>
          ))}
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>选项目录 · 导入外部档</h3>
        <p className="hint">
          画幅 / 画风 / BGM / 声线 / 声音后端 / 输出格式 都能靠导入外部档扩充，不必等发版。
          {wording?.note ? ' ' + wording.note : ''}
        </p>
        <div className="row">
          <input
            type="text"
            value={catName}
            onChange={(e) => setCatName(e.target.value)}
            placeholder="档名"
            style={{ width: 140 }}
          />
          <label className="inline">
            导入到
            <select value={catScope} onChange={(e) => setCatScope(e.target.value as 'project' | 'global')}>
              <option value="project">当前项目</option>
              <option value="global">全局</option>
            </select>
          </label>
          <label className="btn small">
            选文件
            <input
              type="file"
              accept=".json,.txt"
              style={{ display: 'none' }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const reader = new FileReader();
                reader.onload = () => {
                  setCatText(String(reader.result || ''));
                  setCatName(f.name.replace(/.[^.]+$/, ''));
                };
                reader.readAsText(f);
              }}
            />
          </label>
          <button className="btn" onClick={() => void doValidate()} disabled={catBusy || !catText.trim()}>
            预检
          </button>
          <button
            className="btn primary"
            onClick={() => void doImport()}
            disabled={catBusy || !catText.trim()}
          >
            导入
          </button>
        </div>
        <textarea
          value={catText}
          onChange={(e) => setCatText(e.target.value)}
          rows={4}
          placeholder={'粘贴选项目录 JSON（{"version":1,"group":"style","entries":[…]}）或极简文字档（每行 id | 名称 | 说明）'}
          style={{ width: '100%', marginTop: 8 }}
        />
        {catSummary ? <div className="note">{catSummary}</div> : null}
        {catProblems.length ? (
          <div style={{ marginTop: 8 }}>
            {catProblems.map((p, i) => (
              <div key={i} className="note" style={p.level === 'error' ? { borderColor: '#b4453a', background: '#fdf0ee' } : undefined}>
                <b>{p.code}</b> {p.msg}
              </div>
            ))}
          </div>
        ) : null}
        <div className="note">
          导入规则：同 id = 覆盖（深度合并，只改名字不会冲掉画风的 prompt），不同 id = 追加；有阻断错误时整体不落地。
        </div>
      </div>
    </div>
  );
}
