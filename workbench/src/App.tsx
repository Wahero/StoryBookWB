/**
 * 绘本工作台 · 应用外壳（顶栏 + 六步左侧导航）
 */
import React from 'react';
import { LogView } from './components';
import { useWorkbench } from './state';
import { STEPS, type StepId } from './types';
import { ArtView } from './views/ArtView';
import { ExportView } from './views/ExportView';
import { GateView } from './views/GateView';
import { BatchView } from './views/BatchView';
import { ScriptView } from './views/ScriptView';
import { SettingsView } from './views/SettingsView';
import { VoiceView } from './views/VoiceView';

export function App(): React.ReactElement {
  const { step, setStep, cfg, updateCfg, project, projects, selectProject, createProject, gate, health, toastMsg, log, sync } =
    useWorkbench();

  const failCount = (gate?.problems || []).filter((p) => p.sev === 'FAIL').length;
  const gateOk = !!gate?.pass;

  const view = (): React.ReactElement => {
    switch (step) {
      case 'settings':
        return <SettingsView />;
      case 'script':
        return <ScriptView />;
      case 'art':
        return <ArtView />;
      case 'voice':
        return <VoiceView />;
      case 'gate':
        return <GateView />;
      case 'batch':
        return <BatchView />;
      case 'export':
        return <ExportView />;
      default:
        return <SettingsView />;
    }
  };

  return (
    <div>
      <header className="topbar">
        <div className="brand">
          <span className="logo">🐚</span>
          <div>
            <input
              className="title-input"
              value={cfg?.title || ''}
              onChange={(e) => updateCfg({ title: e.target.value })}
              aria-label="项目名"
            />
            <div className="sub">
              {cfg?.__dir || project || '未选择项目'}
              {health ? (
                <>
                  {' · '}清单来源 {health.specSource === 'cli' ? '真 CLI' : 'mock 回落'}
                  {' · '}门禁来源 {health.checkSource === 'cli' ? '真 CLI' : 'mock 回落'}
                </>
              ) : null}
            </div>
          </div>
        </div>
        <div className="top-actions">
          <select
            value={project}
            onChange={(e) => void selectProject(e.target.value)}
            style={{ maxWidth: 170 }}
            aria-label="项目"
          >
            {projects.length === 0 ? <option value="">（没有项目）</option> : null}
            {projects.map((p) => (
              <option key={p.name} value={p.name}>
                {p.title || p.name}
              </option>
            ))}
          </select>
          <button
            className="btn small"
            onClick={() => {
              const name = '新绘本' + (projects.length + 1);
              void createProject(name);
            }}
          >
            + 新建
          </button>
          <span className="chip">{cfg?.lang === 'zh' ? '国语 zh-CN' : '粤语 zh-HK'}</span>
          <span className="chip">{cfg?.pages?.length || 0} 页</span>
          <span className={'chip ' + (gateOk ? 'ok' : gate ? 'bad' : '')}>
            {gate ? (gateOk ? '门禁 PASS' : '门禁 FAIL ' + failCount) : '门禁 待检查'}
          </span>
          <span className={'chip ' + (sync === 'error' ? 'bad' : sync === 'saved' ? 'ok' : '')}>
            {sync === 'saved' ? '已同步' : sync === 'pending' ? '待同步' : sync === 'error' ? '同步失败' : 'pages.json'}
          </span>
          <button
            className="btn primary"
            disabled={!gateOk}
            onClick={() => setStep('export' as StepId)}
            title={gateOk ? '' : '门禁有阻断项，不能导出'}
          >
            导出
          </button>
        </div>
      </header>

      <div className="layout">
        <nav className="sidenav">
          {STEPS.map((s) => (
            <button
              key={s.id}
              className={'nav-item' + (step === s.id ? ' on' : '')}
              onClick={() => setStep(s.id)}
            >
              <span className="n">{s.n}</span>
              {s.label}
            </button>
          ))}
          <div style={{ marginTop: 14, padding: '0 12px' }}>
            <div className="mini">命令日志</div>
            <LogView entries={log.slice(-8)} />
          </div>
        </nav>
        <main className="view">{view()}</main>
      </div>

      {toastMsg ? <div className="toast">{toastMsg}</div> : null}
    </div>
  );
}
