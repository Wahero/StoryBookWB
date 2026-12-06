import type { Register } from '@minimax/mcode-plugin-extension';

export { state } from './state';

const POLL_MS = 30_000;
/** 上次派单超过这个时间没等到回执，就当它卡死了，自动解锁 */
const STALE_MS = 5 * 60 * 1000;

interface Job {
  id: string;
  title?: string;
  brief?: string;
  lang?: string;
  age_band?: string;
  page_count?: number;
  chars_per_page?: number;
  dir?: string;
  status?: string;
  pages?: number;
}

/** 工具返回可能是 { content:[{type:'text',text:'...'}] }，也可能是直接对象 */
function parseToolResult(res: unknown): any {
  const r = res as any;
  if (r && typeof r === 'object' && Array.isArray(r.content)) {
    for (const c of r.content) {
      if (c && c.type === 'text' && typeof c.text === 'string') {
        try {
          return JSON.parse(c.text);
        } catch (e) {
          return { text: c.text };
        }
      }
    }
  }
  return r;
}

function buildPrompt(job: Job): string {
  const lines = [
    '你是绘本写稿员，接下这个任务并交稿（用本插件自带的 storybook-studio 技能）。',
    '',
    '任务信息：',
    '- job id：' + job.id,
    '- 主题：' + (job.title || ''),
    '- 语言：' + (job.lang === 'zh' ? '国语（简体口语）' : '粤语（繁体 + 粤语口语用字）'),
    '- 年龄档：' + (job.age_band || '5-6') + ' 岁',
    '- 页数：' + (job.page_count || 12) + ' 页',
    '- 每页旁白上限：' + (job.chars_per_page || 42) + ' 字',
    '- 项目目录：' + (job.dir || ''),
    (job.brief ? '- 用户给的故事梗概：' + job.brief : ''),
    '',
    '步骤：',
    '1) 先用 MCP 工具 sb_draft_claim 领取这个任务（agent 名填 storybook-studio-worker）。',
    '2) 写完整分镜（规则已内联在下面，唔使再读外部文件）：',
    '   - 粤语稿必须繁体，并用粤语口语用字：唔 咗 嘅 佢 睇 食 一齊 搵 孭 瞓 冇 呢個 咩 嘢；唔好用国语书面词。国语稿用简体中文口语。',
    '   - 每页旁白不超过任务给的字数，每句不超过该年龄档的句长上限（句末要有标点）。',
    '   - visual 40-180 字，只写看得见的具体物；角色外貌要逐页逐字复述同一段（保持角色一致）；禁指代词（他 她 它 呢隻 嗰隻）与抽象词。',
    '   - 每 3-4 页一个记忆点与提问；结尾要有亲子互动。',
    '   - 粤语稿全文禁简体字（简体专用字会触发门禁告警）。',
    '3) 用 MCP 工具 sb_draft_submit 交稿（会自动写进 pages.json 并跑门禁）。',
    '4) 门禁若有 wording / story 类 FAIL，按提示改稿后再交一次，最多两次；缺画面 / 缺配音属正常（未做），照实汇报。',
    '5) 最后用一行汇报：写了多少页、门禁 pass 还是 fail（FAIL 条目照原文写）。',
    '（可选）要查完整规范就读本插件 skills/storybook-studio/references/craft.md —— 用相对本插件目录的路径找，唔好假设绝对路径。）'
  ].filter(Boolean);
  return lines.join('\n');
}

export const register: Register = (on) => {
  on('session.start', async (ctx) => {
    /* 扩展沙箱没有文件权限，日志只能透过插件自己的 MCP server 写 */
    const log = async (message: string): Promise<void> => {
      try {
        await ctx.mcp.call('storybook-studio', 'sb_log', { message: message });
      } catch (e) {
        /* 写唔到日志就算了，唔好影响主流程 */
      }
    };

    await log('—— 插件已激活（session.start）——');

    ctx.clock.every(POLL_MS, async () => {
      try {
        const busy = await ctx.state.get('busyJob');
        if (busy) {
          // 防卡死：上一次派单若没等到 turn.complete（spawn 失败/被中断），5 分钟后自动解锁
          const busyAt = Number(await ctx.state.get('busyAt')) || 0;
          if (busyAt && Date.now() - busyAt > STALE_MS) {
            await ctx.state.set('busyJob', '');
            await ctx.state.set('busyAt', 0);
            await ctx.state.set('agentId', '');
            await log('解锁：上一次派单超时未回执');
            await ctx.ui.toast('上一次派单超时未回执，已自动解锁队列', { tone: 'warning' });
          } else {
            return;
          }
        }

        const res = await ctx.mcp.call('storybook-studio', 'sb_draft_jobs', { status: 'pending' });
        const data = parseToolResult(res);
        const jobs: Job[] = (data && Array.isArray(data.jobs)) ? data.jobs : [];
        await log('查队列：pending ' + jobs.length + ' 个' + (jobs.length ? '（' + jobs.map((j) => j.id).join(',') + '）' : ''));
        if (!jobs.length) return;

        const job = jobs[0];
        await ctx.state.set('busyJob', job.id);
        await ctx.state.set('busyAt', Date.now());
        await log('派单：' + job.id + ' → ' + (job.title || ''));

        const started = await ctx.agent.spawn({
          description: '接绘本写稿单',
          agentType: 'worker',
          prompt: buildPrompt(job)
        });
        await ctx.state.set('agentId', started.agentId);
        await log('已派子 Agent：' + started.agentId);
        await ctx.ui.toast('已派子 Agent 接单：' + (job.title || job.id), { tone: 'success' });
      } catch (e) {
        const msg = String(e && e.message ? e.message : e);
        await log('出错：' + msg);
        await ctx.ui.toast('接单器出错：' + msg, { tone: 'warning' });
      }
    });

    // 激活时先查一次队列并写日志：证明扩展在跑、MCP 通唔通
    try {
      const res = await ctx.mcp.call('storybook-studio', 'sb_draft_jobs', {});
      const data = parseToolResult(res);
      const all: Job[] = (data && Array.isArray(data.jobs)) ? data.jobs : [];
      await log('自检 OK：MCP 可用，队列共 ' + all.length + ' 个任务');
    } catch (e) {
      const msg = String(e && e.message ? e.message : e);
      await log('自检失败（MCP 调不通）：' + msg);
      await ctx.ui.toast('接单器连唔到 MCP：' + msg, { tone: 'warning' });
    }

    await ctx.ui.toast('绘本写稿接单员已启动（每 ' + POLL_MS / 1000 + ' 秒查一次队列）', { tone: 'secondary' });
  });

  on('turn.complete', async (ctx, e) => {
    const ev = e as any;
    if (!ev || !ev.agentId) return;
    const busy = await ctx.state.get('busyJob');
    if (!busy) return;
    const agentId = await ctx.state.get('agentId');
    if (!agentId || ev.agentId !== agentId) return;
    await ctx.state.set('busyJob', '');
    await ctx.state.set('agentId', '');
    await ctx.state.set('busyAt', 0);
    const line = ev.answer ? String(ev.answer).split('\n')[0] : ('接单结束：' + (ev.reason || ev.status || '未知'));
    try {
      await ctx.mcp.call('storybook-studio', 'sb_log', { message: '交稿回执：' + line });
    } catch (err) {
      /* 写唔到日志就算了，唔好影响主流程 */
    }
    await ctx.ui.toast(line, { tone: ev.answer ? 'success' : 'warning' });
  });
};
