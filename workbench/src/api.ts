/**
 * sidecar 接口调用
 * 全部走 /api（vite dev/preview 会代理到本机 sidecar）
 */
import type {
  BatchReport,
  CatalogImportResult,
  DraftCreateResult,
  DraftJob,
  WriteDraftResult,
  DraftTask,
  CatalogValidateResult,
  GateReport,
  HealthInfo,
  PagesConfig,
  ProjectInfo,
  SpecDoc,
  TemplateInfo,
  WordingRules,
  WriteProvider
} from './types';

const BASE = '/api';

export class ApiError extends Error {
  status: number;
  payload: unknown;
  constructor(message: string, status: number, payload?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.payload = payload;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) }
    });
  } catch (e) {
    throw new ApiError('连不上 sidecar（' + BASE + '）：' + (e as Error).message, 0);
  }
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  if (!res.ok) {
    const msg =
      data && typeof data === 'object' && 'error' in (data as Record<string, unknown>)
        ? String((data as Record<string, unknown>).error)
        : 'HTTP ' + res.status;
    throw new ApiError(msg, res.status, data);
  }
  return data as T;
}

const enc = (s: string) => encodeURIComponent(s);

export const api = {
  health: () => request<HealthInfo>('/health'),
  spec: (what = 'all', project = '') =>
    request<SpecDoc>('/spec?what=' + enc(what) + (project ? '&project=' + enc(project) : '')),
  wording: () => request<WordingRules>('/spec?what=wording'),
  projects: () => request<{ projects: ProjectInfo[]; projectsDir: string }>('/projects'),
  createProject: (body: Record<string, unknown>) =>
    request<{ ok: boolean; dir: string; source: string; log?: string }>('/projects', {
      method: 'POST',
      body: JSON.stringify(body)
    }),
  pages: (dir: string) => request<PagesConfig>('/project/' + enc(dir) + '/pages.json'),
  savePages: (dir: string, cfg: PagesConfig) =>
    request<{ ok: boolean; dir: string; savedAt: string }>('/project/' + enc(dir) + '/pages.json', {
      method: 'PUT',
      body: JSON.stringify(cfg)
    }),
  check: (dir: string) => request<GateReport>('/project/' + enc(dir) + '/check'),
  artifacts: (dir: string) =>
    request<{ images: string[]; audio: string[]; video: string[]; html: string[]; srt: string[]; prompts: string[]; files: string[] }>(
      '/project/' + enc(dir) + '/artifacts'
    ),
  catalogValidate: (dir: string, body: { text: string; name?: string; scope?: string }) =>
    request<CatalogValidateResult>('/project/' + enc(dir) + '/catalog/validate', {
      method: 'POST',
      body: JSON.stringify(body)
    }),
  catalogImport: (dir: string, body: { text: string; name?: string; scope?: string }) =>
    request<CatalogImportResult>('/project/' + enc(dir) + '/catalog/import', {
      method: 'POST',
      body: JSON.stringify(body)
    })
};

export const artifactUrl = (dir: string, name: string) =>
  BASE + '/project/' + enc(dir) + '/artifact/' + name.split('/').map(enc).join('/');

/** 探测产物是否存在（HEAD，不拉内容）。 */
export async function artifactExists(dir: string, name: string): Promise<boolean> {
  try {
    const res = await fetch(artifactUrl(dir, name), { method: 'HEAD' });
    return res.ok;
  } catch {
    return false;
  }
}

export interface RunHandlers {
  onStdout?: (chunk: string) => void;
  onStderr?: (chunk: string) => void;
  onExit?: (code: number) => void;
  onStart?: (cmd: string, args: string[]) => void;
}

/**
 * 跑一条白名单子命令，走 SSE 进度流。
 * 后端文案原样透传，不做「友好化」改写。
 */
export async function runCommand(
  dir: string,
  cmd: string,
  args: string[],
  handlers: RunHandlers = {},
  extra: Record<string, unknown> = {}
): Promise<number> {
  const res = await fetch(BASE + '/project/' + enc(dir) + '/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cmd, args, ...extra })
  });
  if (!res.ok || !res.body) {
    const text = await res.text();
    let msg = 'HTTP ' + res.status;
    try {
      const j = JSON.parse(text);
      msg = j.error || msg;
    } catch {
      if (text) msg = text;
    }
    handlers.onStderr?.(msg);
    handlers.onExit?.(res.status);
    return res.status;
  }
  handlers.onStart?.(cmd, args);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let exitCode = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx = buf.indexOf('\n\n');
    while (idx >= 0) {
      const raw = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      let event = 'message';
      let data = '';
      for (const line of raw.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) data += line.slice(5).trim();
      }
      let payload: Record<string, unknown> = {};
      try {
        payload = data ? (JSON.parse(data) as Record<string, unknown>) : {};
      } catch {
        payload = { chunk: data };
      }
      if (event === 'stdout') handlers.onStdout?.(String(payload.chunk ?? ''));
      else if (event === 'stderr') handlers.onStderr?.(String(payload.chunk ?? ''));
      else if (event === 'exit') {
        exitCode = Number(payload.code ?? 0);
        handlers.onExit?.(exitCode);
      } else if (event === 'start') {
        handlers.onStart?.(String(payload.cmd ?? cmd), (payload.args as string[]) || args);
      }
      idx = buf.indexOf('\n\n');
    }
  }
  return exitCode;
}

/* ---- 参数模板与批量生产（走 sidecar → sb.mjs template / batch） ---- */
export async function listTemplates(project: string): Promise<{ ok: boolean; templates: TemplateInfo[] }> {
  return request<{ ok: boolean; templates: TemplateInfo[] }>('/project/' + encodeURIComponent(project) + '/templates');
}

export async function saveTemplate(project: string, name: string, scope: 'global' | 'project'): Promise<{ ok: boolean; log: string }> {
  return request<{ ok: boolean; log: string }>('/project/' + encodeURIComponent(project) + '/templates/save', {
    method: 'POST',
    body: JSON.stringify({ name, scope })
  });
}

export async function applyTemplateToProject(project: string, name: string): Promise<{ ok: boolean; log: string }> {
  return request<{ ok: boolean; log: string }>('/project/' + encodeURIComponent(project) + '/templates/apply', {
    method: 'POST',
    body: JSON.stringify({ name })
  });
}

export async function runBatch(project: string, plan: unknown): Promise<BatchReport> {
  return request<BatchReport>('/project/' + encodeURIComponent(project) + '/batch', {
    method: 'POST',
    body: JSON.stringify({ plan })
  });
}

/* ---- 写稿：MCode 助手待办 / 平台 API ---- */
export async function createDraft(project: string, payload: unknown): Promise<DraftCreateResult> {
  return request<DraftCreateResult>('/project/' + encodeURIComponent(project) + '/drafts', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

/** 分镜页「写稿」：一句提示词 → 出一稿 → 落盘 + 门禁 */
export async function writeDraft(project: string, payload: unknown): Promise<WriteDraftResult> {
  return request<WriteDraftResult>('/project/' + encodeURIComponent(project) + '/write', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export async function listDrafts(project: string): Promise<{ ok: boolean; drafts: DraftTask[] }> {
  return request<{ ok: boolean; drafts: DraftTask[] }>('/project/' + encodeURIComponent(project) + '/drafts');
}

/* 写稿任务队列（MCP） */
export async function listJobs(): Promise<{ ok: boolean; jobs: DraftJob[] }> {
  return request<{ ok: boolean; jobs: DraftJob[] }>('/jobs');
}

export async function getJob(id: string): Promise<{ ok: boolean; job: DraftJob | null; error?: string }> {
  return request<{ ok: boolean; job: DraftJob | null; error?: string }>('/jobs/' + encodeURIComponent(id));
}

export async function cancelJob(id: string): Promise<{ ok: boolean; job?: DraftJob; error?: string }> {
  return request<{ ok: boolean; job?: DraftJob; error?: string }>('/jobs/' + encodeURIComponent(id) + '/cancel', {
    method: 'POST'
  });
}

export async function testProvider(project: string, provider: WriteProvider): Promise<{ ok: boolean; reply?: string; error?: string }> {
  return request<{ ok: boolean; reply?: string; error?: string }>('/project/' + encodeURIComponent(project) + '/provider/test', {
    method: 'POST',
    body: JSON.stringify({ provider })
  });
}
