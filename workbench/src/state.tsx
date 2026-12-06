/**
 * 工作台状态：项目 / 选项目录 / pages.json 事实源 / 门禁报告 / 命令日志
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, runCommand } from './api';
import type {
  GateReport,
  HealthInfo,
  LogEntry,
  PagesConfig,
  ProjectInfo,
  SpecDoc,
  StepId,
  SyncState,
  WordingRules,
  WriteProvider
} from './types';

export interface UiPrefs {
  /** 选中的输出格式（界面偏好，不进 pages.json） */
  formats: string[];
  /** 垫乐音量（界面偏好，导出时作为 --bgm-volume 传给 CLI） */
  bgmVolume: number;
  /** 出图后端命令模板（CLI images --cmd 需要） */
  imageCmd: string;
  /** 出图参数模板路径（CLI images --arg-template 需要，平台后端用；留空=不传） */
  imageArgTemplate: string;
  /** 写稿通道设置（默认 MCode 助手；平台 API 的参数在这里预留） */
  provider: WriteProvider;
}

const DEFAULT_PREFS: UiPrefs = {
  formats: ['video_mp4', 'courseware_html'],
  bgmVolume: 0.1,
  imageCmd: '',
  imageArgTemplate: '',
  provider: { mode: 'mcode', provider: '', baseUrl: '', apiKey: '', model: '', temperature: 0.8, maxTokens: 8000, timeoutSec: 180 }
};

function prefsKey(project: string): string {
  return 'sb-workbench:' + project;
}

/*
 * 写稿通道设置（供应商 / Base URL / Key / 模型 / 温度 / max tokens / 超时）是「全机一份」，
 * 所有项目共用：切项目唔使再填一次 Key。
 * 仍然只存本机浏览器 localStorage，不上传、不随项目走。
 */
const PROVIDER_KEY = 'sb-workbench:provider';

function loadProvider(): WriteProvider {
  try {
    const raw = localStorage.getItem(PROVIDER_KEY);
    if (!raw) return { ...DEFAULT_PREFS.provider };
    return { ...DEFAULT_PREFS.provider, ...(JSON.parse(raw) as Partial<WriteProvider>) };
  } catch {
    return { ...DEFAULT_PREFS.provider };
  }
}

function saveProvider(provider: WriteProvider): void {
  try {
    localStorage.setItem(PROVIDER_KEY, JSON.stringify(provider));
  } catch {
    /* 忽略：隐私模式下写不进去也不影响使用 */
  }
}

/** 旧版把 provider 存在项目桶里；第一次读到时搬到全局桶，免咗用户重新填 Key。 */
function migrateProvider(project: string): void {
  const g = loadProvider();
  if (g.apiKey || g.baseUrl || g.model || g.provider) return;
  try {
    const raw = localStorage.getItem(prefsKey(project));
    if (!raw) return;
    const old = JSON.parse(raw) as Partial<UiPrefs>;
    if (old.provider && (old.provider.apiKey || old.provider.baseUrl || old.provider.model)) {
      saveProvider({ ...DEFAULT_PREFS.provider, ...old.provider });
    }
  } catch {
    /* 忽略 */
  }
}

function loadPrefs(project: string): UiPrefs {
  migrateProvider(project);
  let stored: Partial<UiPrefs> = {};
  try {
    const raw = localStorage.getItem(prefsKey(project));
    if (raw) stored = JSON.parse(raw) as Partial<UiPrefs>;
  } catch {
    stored = {};
  }
  // provider 一律用全局那份；项目桶里旧的 provider 字段忽略
  const rest = Object.assign({}, stored) as Partial<UiPrefs>;
  delete rest.provider;
  return { ...DEFAULT_PREFS, ...rest, provider: loadProvider() };
}

function savePrefs(project: string, prefs: UiPrefs): void {
  try {
    const rest = Object.assign({}, prefs) as Partial<UiPrefs>;
    delete rest.provider;
    localStorage.setItem(prefsKey(project), JSON.stringify(rest));
    saveProvider(prefs.provider);
  } catch {
    /* 忽略：隐私模式下写不进去也不影响使用 */
  }
}

export interface WorkbenchValue {
  step: StepId;
  setStep: (s: StepId) => void;
  focusPage: number | null;
  setFocusPage: (n: number | null) => void;

  health: HealthInfo | null;
  spec: SpecDoc | null;
  specError: string | null;
  wording: WordingRules | null;
  reloadSpec: () => Promise<void>;

  projects: ProjectInfo[];
  project: string;
  selectProject: (name: string) => Promise<void>;
  createProject: (name: string) => Promise<void>;

  cfg: PagesConfig | null;
  cfgError: string | null;
  sync: SyncState;
  updateCfg: (patch: Partial<PagesConfig>) => void;
  saveNow: () => Promise<void>;

  gate: GateReport | null;
  gateError: string | null;
  reloadGate: () => Promise<void>;
  /** 重新从磁盘拉 pages.json 并刷新门禁（写稿落盘后自动刷新用） */
  reloadPages: () => Promise<void>;

  prefs: UiPrefs;
  setPrefs: (patch: Partial<UiPrefs>) => void;

  log: LogEntry[];
  running: boolean;
  run: (cmd: string, args: string[], extra?: Record<string, unknown>) => Promise<number>;

  toast: (msg: string) => void;
  toastMsg: string | null;
}

const Ctx = createContext<WorkbenchValue | null>(null);

export function useWorkbench(): WorkbenchValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useWorkbench 必须在 WorkbenchProvider 内使用');
  return v;
}

export function WorkbenchProvider({ children }: { children: React.ReactNode }): React.ReactElement {
  const [step, setStep] = useState<StepId>('settings');
  const [focusPage, setFocusPage] = useState<number | null>(null);
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [spec, setSpec] = useState<SpecDoc | null>(null);
  const [specError, setSpecError] = useState<string | null>(null);
  const [wording, setWording] = useState<WordingRules | null>(null);
  const [projects, setProjects] = useState<ProjectInfo[]>([]);
  const [project, setProject] = useState('');
  const [cfg, setCfg] = useState<PagesConfig | null>(null);
  const [cfgError, setCfgError] = useState<string | null>(null);
  const [sync, setSync] = useState<SyncState>('idle');
  const [gate, setGate] = useState<GateReport | null>(null);
  const [gateError, setGateError] = useState<string | null>(null);
  const [prefs, setPrefsState] = useState<UiPrefs>({ ...DEFAULT_PREFS });
  const [log, setLog] = useState<LogEntry[]>([]);
  const [running, setRunning] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const saveTimer = useRef<number | null>(null);
  const booted = useRef(false);
  // pages.json 的最新值：防抖保存时用它，避免闭包拿到旧稿
  const cfgRef = useRef<PagesConfig | null>(null);

  const toast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg((cur) => (cur === msg ? null : cur)), 2800);
  }, []);

  const appendLog = useCallback((stream: LogEntry['stream'], text: string) => {
    if (!text) return;
    setLog((cur) => [...cur, { stream, text, at: Date.now() }]);
  }, []);

  const reloadSpec = useCallback(async () => {
    try {
      const doc = await api.spec('all', project);
      setSpec(doc);
      setSpecError(null);
    } catch (e) {
      setSpec(null);
      setSpecError((e as Error).message);
    }
  }, [project]);

  const loadGate = useCallback(async (dir: string) => {
    if (!dir) return;
    try {
      const report = await api.check(dir);
      setGate(report);
      setGateError(null);
    } catch (e) {
      setGate(null);
      setGateError((e as Error).message);
    }
  }, []);

  const selectProject = useCallback(
    async (name: string) => {
      setProject(name);
      setPrefsState(loadPrefs(name));
      try {
        const doc = await api.pages(name);
        setCfg(doc);
        setCfgError(null);
      } catch (e) {
        setCfg(null);
        setCfgError((e as Error).message);
      }
      await loadGate(name);
    },
    [loadGate]
  );

  const createProject = useCallback(
    async (name: string) => {
      try {
        const r = await api.createProject({ name, title: name, lang: 'yue', age: '5-6', aspect: 'horizontal' });
        const list = await api.projects();
        setProjects(list.projects);
        await selectProject(name);
        toast('已创建项目 ' + name + '（' + r.source + '）');
      } catch (e) {
        toast('创建失败：' + (e as Error).message);
      }
    },
    [selectProject, toast]
  );

  /* 启动：health + 项目列表 + 选项目录 + 措辞规则 */
  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    (async () => {
      try {
        setHealth(await api.health());
      } catch (e) {
        setSpecError('sidecar 未启动：' + (e as Error).message);
      }
      try {
        const list = await api.projects();
        setProjects(list.projects);
        if (list.projects.length) {
          await selectProject(list.projects[0].name);
        }
      } catch {
        /* 忽略：界面会提示没有项目 */
      }
      try {
        setWording(await api.wording());
      } catch {
        setWording(null);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* 生效清单随项目刷新（项目级 catalog 会影响清单内容） */
  useEffect(() => {
    let alive = true;
    api
      .spec('all', project)
      .then((doc) => {
        if (!alive) return;
        setSpec(doc);
        setSpecError(null);
      })
      .catch((e) => {
        if (alive) setSpecError((e as Error).message);
      });
    return () => {
      alive = false;
    };
  }, [project]);

  useEffect(() => {
    cfgRef.current = cfg;
  }, [cfg]);

  /* 页面活动心跳：写稿接单的定时任务靠它判断「有人正在用工作台」，
     据此在 3 分钟（快）与 10 分钟（慢）之间自动调速。sidecar 未启动就静默忽略。 */
  useEffect(() => {
    const ping = () => {
      fetch('/api/activity', { method: 'POST' }).catch(() => {
        /* sidecar 未启动：忽略 */
      });
    };
    ping();
    const timer = window.setInterval(ping, 30000);
    return () => window.clearInterval(timer);
  }, []);

  const saveNow = useCallback(async () => {
    const cur = cfgRef.current;
    if (!project || !cur) return;
    try {
      await api.savePages(project, cur);
      setSync('saved');
    } catch (e) {
      setSync('error');
      toast('保存失败：' + (e as Error).message);
    }
  }, [project, toast]);

  const updateCfg = useCallback(
    (patch: Partial<PagesConfig>) => {
      setCfg((cur) => (cur ? { ...cur, ...patch } : cur));
      setSync('pending');
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(() => {
        void saveNow();
      }, 800);
    },
    [saveNow]
  );

  const setPrefs = useCallback(
    (patch: Partial<UiPrefs>) => {
      setPrefsState((cur) => {
        const next = { ...cur, ...patch };
        savePrefs(project, next);
        return next;
      });
    },
    [project]
  );

  const reloadGate = useCallback(async () => {
    await loadGate(project);
  }, [loadGate, project]);

  /* 重新从磁盘拉 pages.json（助手交稿落盘后调用，分镜自动刷新） */
  const reloadPages = useCallback(async () => {
    if (!project) return;
    try {
      const doc = await api.pages(project);
      setCfg(doc);
      setCfgError(null);
      setSync('saved');
    } catch (e) {
      setCfgError((e as Error).message);
    }
    await loadGate(project);
  }, [project, loadGate]);

  const run = useCallback(
    async (cmd: string, args: string[], extra: Record<string, unknown> = {}) => {
      if (!project) return 1;
      setRunning(true);
      appendLog('system', '$ sb.mjs ' + cmd + ' ' + args.join(' '));
      const code = await runCommand(
        project,
        cmd,
        args,
        {
          onStdout: (c) => appendLog('stdout', c),
          onStderr: (c) => appendLog('stderr', c),
          onExit: (c) => {
            appendLog('system', '退出码 ' + c);
          }
        },
        extra
      );
      setRunning(false);
      await loadGate(project);
      return code;
    },
    [project, appendLog, loadGate]
  );

  const value = useMemo<WorkbenchValue>(
    () => ({
      step,
      setStep,
      focusPage,
      setFocusPage,
      health,
      spec,
      specError,
      wording,
      reloadSpec,
      projects,
      project,
      selectProject,
      createProject,
      cfg,
      cfgError,
      sync,
      updateCfg,
      saveNow,
      gate,
      gateError,
      reloadGate,
      reloadPages,
      prefs,
      setPrefs,
      log,
      running,
      run,
      toast,
      toastMsg
    }),
    [
      step, focusPage, health, spec, specError, wording, reloadSpec, projects, project, selectProject,
      createProject, cfg, cfgError, sync, updateCfg, saveNow, gate, gateError, reloadGate, reloadPages, prefs, setPrefs,
      log, running, run, toast, toastMsg
    ]
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
