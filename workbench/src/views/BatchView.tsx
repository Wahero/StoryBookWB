/**
 * ⑦ 批量与模板：把一套配置（画风/BGM/声线/画幅/规模）复用到多本绘本
 */
import React, { useEffect, useState } from 'react';
import { applyTemplateToProject, listTemplates, runBatch, saveTemplate } from '../api';
import { Tag } from '../components';
import { useWorkbench } from '../state';
import type { BatchReport, TemplateInfo } from '../types';

export function BatchView(): React.ReactElement {
  const { project, cfg } = useWorkbench();
  const [templates, setTemplates] = useState<TemplateInfo[]>([]);
  const [tplName, setTplName] = useState('');
  const [scope, setScope] = useState<'global' | 'project'>('global');
  const [titles, setTitles] = useState('');
  const [useTpl, setUseTpl] = useState('');
  const [report, setReport] = useState<BatchReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const reload = () => {
    listTemplates(project || '')
      .then((r) => setTemplates(r.templates || []))
      .catch(() => setTemplates([]));
  };
  useEffect(reload, []);

  const doSave = async () => {
    if (!tplName.trim()) { setMsg('先给模板起个名字'); return; }
    setBusy(true);
    try {
      const r = await saveTemplate(project || '', tplName.trim(), scope);
      setMsg(r.ok ? '模板已保存' : r.log);
      reload();
    } catch (e) {
      setMsg('保存失败: ' + (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const doApply = async (name: string) => {
    setBusy(true);
    try {
      const r = await applyTemplateToProject(project || '', name);
      setMsg(r.ok ? '已应用到当前项目（pages[] 与标题未动）' : r.log);
    } catch (e) {
      setMsg('应用失败: ' + (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const doBatch = async () => {
    const list = titles.split('\n').map((s) => s.trim()).filter(Boolean);
    if (!list.length) { setMsg('先填主题，一行一个'); return; }
    setBusy(true);
    setMsg('批量运行中…');
    try {
      const plan: Record<string, unknown> = {
        projects: list.map((t) => ({ title: t, age_band: cfg?.age_band, lang: cfg?.lang, style: cfg?.style, aspect: cfg?.aspect }))
      };
      if (useTpl) plan.template = useTpl;
      const r = await runBatch(project || '', plan);
      setReport(r);
      setMsg('批量完成');
    } catch (e) {
      setMsg('批量失败: ' + (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <h2>⑦ 批量与模板</h2>
      <p className="hint">
        模板 = 当前项目配置的一份快照（画风 / BGM / 声线 / 画幅 / 规模），可存、可复用；
        批量 = 用一个模板一次建多本，失败的那本被隔离，不影响其它本。
      </p>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>参数模板</h3>
        <div className="row">
          <label className="inline grow">
            模板名
            <input
              type="text"
              value={tplName}
              placeholder="例：十二生肖系列"
              onChange={(e) => setTplName(e.target.value)}
              style={{ width: '100%' }}
            />
          </label>
          <label className="inline">
            存到
            <select value={scope} onChange={(e) => setScope(e.target.value as 'global' | 'project')}>
              <option value="global">全局</option>
              <option value="project">本项目</option>
            </select>
          </label>
          <button className="btn primary" disabled={busy || !project} onClick={() => void doSave()}>
            保存当前配置为模板
          </button>
        </div>
        <div className="note">
          只会存配置字段（语言 / 画风 / 画幅 / 分辨率 / 年龄档 / BGM / 规模 / 声线映射），
          不含分镜正文与标题——所以同一套模板可以套到不同故事上。
        </div>
        {templates.length ? (
          <table>
            <thead>
              <tr>
                <th>模板</th>
                <th>层级</th>
                <th>字段</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {templates.map((t) => (
                <tr key={t.file}>
                  <td>{t.name}</td>
                  <td>
                    <Tag kind="info">{t.scope === 'global' ? '全局' : '项目'}</Tag>
                  </td>
                  <td>{t.fields.join('、')}</td>
                  <td>
                    <button className="btn small" disabled={busy || !project} onClick={() => void doApply(t.name)}>
                      应用到本项目
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="hint">还没有模板。先在上面保存一个。</p>
        )}
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>批量建项目</h3>
        <div className="row">
          <label className="inline grow">
            主题（��行一个）
            <input
              type="text"
              value={titles}
              placeholder={'小蝸牛搬家\n小烏龜學游泳'}
              onChange={(e) => setTitles(e.target.value)}
              style={{ width: '100%' }}
            />
          </label>
          <label className="inline">
            用哪个模板
            <select value={useTpl} onChange={(e) => setUseTpl(e.target.value)}>
              <option value="">（不用模板，只建骨架）</option>
              {templates.map((t) => (
                <option key={t.file} value={t.name}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <button className="btn primary" disabled={busy} onClick={() => void doBatch()}>
            批量创建
          </button>
        </div>
        <div className="note">
          批量只建骨架并套模板；每本的分镜仍要写（写完再跑 prompts / check）。
          想连提示词与门禁一起跑，用命令行：<span className="mono">sb.mjs batch --plan 计划.json</span>（计划里可内联 script）。
        </div>
        {report && (
          <table>
            <thead>
              <tr>
                <th>主题</th>
                <th>结果</th>
                <th>页数</th>
                <th>门禁</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {report.results.map((r) => (
                <tr key={r.title}>
                  <td>{r.title}</td>
                  <td>
                    {r.ok ? <Tag kind="ok">成功</Tag> : <Tag kind="bad">失败</Tag>}
                    {r.error ? <div className="srcline">{r.error}</div> : null}
                  </td>
                  <td>{r.pages ?? '-'}</td>
                  <td>{r.gate ? <Tag kind={r.gate === 'PASS' ? 'ok' : 'bad'}>{r.gate}</Tag> : '-'}</td>
                  <td>{r.dir ? <span className="mono">{r.dir}</span> : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {msg ? <div className="note">{msg}</div> : null}
      </div>
    </div>
  );
}
