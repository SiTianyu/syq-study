import { config } from '../config.js';

// Provider-specific labels so error messages name the right key/host.
const PROVIDER_INFO = {
  doubao: { name: '豆包（火山方舟）', keyEnv: 'ARK_API_KEY', host: 'ark.cn-beijing.volces.com' },
  qwen: { name: 'Qwen（阿里云百炼）', keyEnv: 'DASHSCOPE_API_KEY', host: 'dashscope.aliyuncs.com' },
} as const;

/** Map LLM provider errors to parent-facing Chinese messages. */
export function formatLlmClientError(err: unknown, action: string): string {
  const msg = err instanceof Error ? err.message : String(err);
  const cause =
    err instanceof Error && err.cause instanceof Error ? err.cause.message : '';
  const combined = `${msg} ${cause}`;
  const info = PROVIDER_INFO[config.LLM_PROVIDER] ?? PROVIDER_INFO.doubao;

  if (combined.includes('LLM_NOT_CONFIGURED')) {
    return `LLM 未配置：请在服务端设置 ${info.keyEnv}`;
  }

  if (
    combined.includes('fetch failed') ||
    combined.includes('EBADF') ||
    combined.includes('ECONNREFUSED') ||
    combined.includes('ETIMEDOUT') ||
    combined.includes('ENOTFOUND') ||
    combined.includes('aborted')
  ) {
    return `${action}失败：无法连接 ${info.name} API。请检查运行 API 的机器能否访问 ${info.host}（网络/VPN/代理），或在 App 设置中改用 NAS 上的 API 地址。`;
  }

  return `${action}失败：${msg}`;
}
