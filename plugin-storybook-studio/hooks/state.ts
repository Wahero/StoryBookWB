import { defineState } from '@minimax/mcode-plugin-extension';

/** 会话状态：当前在写的 job、对应子 Agent 的 id */
export const state = defineState({
  busyJob: { default: '' },
  agentId: { default: '' },
  /** 派单时间戳：用来在回执没来时自动解锁，避免卡死不再接单 */
  busyAt: { default: 0 }
});

declare module '@minimax/mcode-plugin-extension' {
  interface ExtensionStateRegistry {
    readonly spec: typeof state.spec;
  }
}
