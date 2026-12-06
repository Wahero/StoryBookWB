/**
 * 类型定义：接口契约（sidecar）与界面状态
 * 选项清单（画幅/画风/BGM/声线/格式）全部来自 GET /spec，前端不硬编码。
 */

export type StepId = 'settings' | 'script' | 'art' | 'voice' | 'gate' | 'export' | 'batch';

export interface StepDef {
  id: StepId;
  label: string;
  n: string;
}

export const STEPS: StepDef[] = [
  { id: 'settings', label: '设置', n: '①' },
  { id: 'script', label: '分镜', n: '②' },
  { id: 'art', label: '画面', n: '③' },
  { id: 'voice', label: '声音', n: '④' },
  { id: 'gate', label: '门禁与预览', n: '⑤' },
  { id: 'export', label: '导出', n: '⑥' },
  { id: 'batch', label: '批量与模板', n: '⑦' }
];

/** 条目来源：内置 / 全局自定义 / 项目自定义 */
export type ItemSource = 'builtin' | 'global' | 'project';

export interface SpecItem {
  id: string;
  name: string;
  fit?: string;
  source?: ItemSource | string;
  overridable?: boolean;
  prompt?: string;
  promptEn?: string;
  ratio?: number;
  w720?: number;
  h720?: number;
  w1080?: number;
  h1080?: number;
  file?: string;
  license?: string;
  attribution?: string;
  voice?: string;
  rate?: string;
  pitch?: string;
  desc?: string;
  lang?: string;
  backend?: string;
  kind?: string;
  command?: string;
  note?: string;
  type?: string;
  ext?: string;
  default?: boolean;
  title?: string;
}

export interface SpecGroup {
  label: string;
  items: SpecItem[];
}

export interface AgeBand {
  id: string;
  sentence: number;
  chars: number;
  pages: [number, number];
  rate?: string;
}

export interface SpecMeta {
  ageBands?: AgeBand[];
}

export interface SpecDoc {
  version: number;
  generatedFrom?: string;
  source?: 'cli' | 'mock';
  groups: Record<string, SpecGroup>;
  meta?: SpecMeta;
}

export interface WordingRules {
  simpOnly: string[];
  yueWords: [string, string][];
  source?: string;
  note?: string;
}

export interface HealthInfo {
  ok: boolean;
  service: string;
  version: string;
  /** 服务端默认写稿后端（环境变量 SB_LLM_*）：浏览器留空字段就自动用它，唔使贴 Key */
  llm?: {
    configured: boolean;
    baseUrl: string | null;
    model: string | null;
    note?: string;
  };
  cli: {
    path: string | null;
    specJson: boolean;
    checkJson: boolean;
    catalog: boolean;
  };
  specSource: 'cli' | 'mock';
  checkSource: 'cli' | 'mock';
  catalogSource: string;
  projectsDir: string;
  catalogDir: string;
  whitelist: string[];
}

export interface VoicePreset {
  voice: string;
  rate?: string;
  pitch?: string;
  [k: string]: unknown;
}

export interface PageEntry {
  n: number;
  narration: string;
  visual: string;
}

export interface PagesConfig {
  title: string;
  lang: string;
  style: string;
  mood: string;
  aspect: string;
  resolution: string;
  age_band: string;
  page_count: number | null;
  chars_per_page: number | null;
  voices: Record<string, VoicePreset>;
  characters?: unknown[];
  pages: PageEntry[];
  pinyin?: boolean | null;
  /** sidecar 回传的项目目录 */
  __dir?: string;
}

export interface GateProblem {
  sev: 'FAIL' | 'WARN';
  cat: string;
  msg: string;
  page?: number;
}

export interface GateReport {
  source: 'cli' | 'mock';
  pass: boolean;
  problems: GateProblem[];
  exitCode?: number;
}

export interface ProjectInfo {
  name: string;
  dir: string;
  hasPages: boolean;
  title: string;
  lang: string;
  pages: number;
  artifacts: number;
}

export interface CatalogProblem {
  code: string;
  level: 'error' | 'warn';
  msg: string;
}

export interface CatalogValidateResult {
  ok: boolean;
  source?: string;
  format?: string | null;
  problems: CatalogProblem[];
  groups?: string[];
  counts?: Record<string, number>;
  summary?: CatalogSummary | null;
  added?: string[];
  overridden?: string[];
  removed?: string[];
}

export interface CatalogSummary {
  added?: number;
  overridden?: number;
  removed?: number;
  skipped?: number;
}

export interface CatalogImportResult {
  ok: boolean;
  source?: string | null;
  scope?: string;
  added?: string[];
  overridden?: string[];
  removed?: string[];
  summary?: CatalogSummary | null;
  problems?: CatalogProblem[];
  log?: string;
  note?: string;
  imported?: boolean;
}

export type SyncState = 'idle' | 'pending' | 'saved' | 'error';

export interface LogEntry {
  stream: 'stdout' | 'stderr' | 'system';
  text: string;
  at: number;
}

/* ---- 参数模板与批量生产 ---- */
export interface TemplateInfo {
  scope: 'global' | 'project';
  name: string;
  file: string;
  fields: string[];
}

export interface BatchProjectSpec {
  title: string;
  age_band?: string;
  lang?: string;
  style?: string;
  aspect?: string;
  page_count?: number;
  chars_per_page?: number;
  script?: { narration: string; visual: string }[];
}

export interface BatchResult {
  title: string;
  ok: boolean;
  dir?: string;
  pages?: number;
  gate?: string;
  problems?: number;
  error?: string;
  steps?: string[];
}

export interface BatchReport {
  ok: boolean;
  steps: string[];
  results: BatchResult[];
}

/* ---- 写稿通道 ---- */
export interface WriteProvider {
  /** 写稿通道：mcode = 在 MCode 会话里写（默认）；api = 直接调平台接口 */
  mode: 'mcode' | 'api';
  provider: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  maxTokens: number;
  timeoutSec: number;
}

export interface DraftTask {
  id: string;
  title: string;
  lang: string;
  age_band: string;
  page_count: number;
  chars_per_page: number;
  project: string;
  dir: string;
  createdAt: string;
  status: string;
}

export interface DraftJob {
  id: string;
  kind?: string;
  title: string;
  lang: string;
  age_band: string;
  page_count: number;
  chars_per_page: number;
  project: string;
  dir: string;
  status: string;
  createdAt: string;
  instruction?: string;
  claimedAt?: string;
  claimedBy?: string;
  submittedAt?: string;
  pages?: number;
  error?: string;
  gate?: {
    pass: boolean;
    total: number;
    fail: number;
    warn: number;
    detail?: { sev: string; cat: string; msg: string }[];
  };
}

export interface WriteDraftResult {
  ok: boolean;
  mode: 'api' | 'queue';
  id?: string;
  job?: DraftJob;
  instruction?: string;
  pages?: number;
  total?: number;
  note?: string;
  error?: string;
  raw?: string;
  gate?: { pass: boolean; fail: number; warn: number; problems: { sev: string; cat: string; msg: string; page?: number }[] };
}

export interface DraftCreateResult {
  ok: boolean;
  mode: 'mcode' | 'api';
  id?: string;
  instruction?: string;
  draft?: DraftTask;
  pages?: number;
  error?: string;
  raw?: string;
  note?: string;
  job?: DraftJob;
  queue?: string;
}
