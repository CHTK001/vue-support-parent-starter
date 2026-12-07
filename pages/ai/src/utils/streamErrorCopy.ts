/**
 * 面向用户的流式错误文案脱敏（P0-D② 增强）。
 *
 * <p>传输层 / SSE / WS 掉线、超时、鉴权、限流、服务端 5xx 等错误，原始
 * {@code error.message} 可能携带 502/连接栈/上游 JSON 之类不适合直接上屏的内容
 * （用户口径：面向用户的错误文案不得包含类名/配置/调用栈）。这里按「越具体越先判」
 * 归桶，返回可读文案；{@code raw} 保留原文仅供「复制原文」报障，不直接展示。</p>
 *
 * <p>分桶口径对齐 设置页「上游拉取错误」（locales/settings.ts 的
 * loadErrorNetwork/Timeout/Auth/NotFound）：网络 / 超时 / 鉴权 / 限流 / 资源 / 服务 / 未知。</p>
 */
export interface StreamErrorCopy {
  /** 短标题（toast 首行 / 消息内前缀） */
  title: string;
  /** 一句话说明（toast 正文） */
  detail: string;
  /** 原始错误文本，仅供「复制原文」报障，不直接展示 */
  raw?: string;
}

function rawMessage(err: unknown): string {
  if (err && typeof err === 'object') {
    const m = (err as { message?: unknown }).message;
    if (typeof m === 'string' && m) return m;
  }
  const s = String(err ?? '');
  return s || '';
}

export function describeStreamError(err: unknown): StreamErrorCopy {
  const raw = rawMessage(err);
  const s = raw.toLowerCase();
  const has = (...keys: string[]) => keys.some((k) => s.includes(k));

  // 顺序敏感：越具体越先判（429 先于 4xx 通用；timeout 先于 network）
  if (has('429', 'rate limit', 'rate_limit', 'too many requests', 'concurrency_limit')) {
    return { title: '上游限流', detail: '当前渠道触发限流（429），稍后重试或切换到其它渠道。', raw };
  }
  if (has('timeout', 'timed out', 'etimedout', 'esockethang', '超时')) {
    return { title: '请求超时', detail: '上游响应超时，多为网络抖动或渠道较慢，可重新接入继续接收。', raw };
  }
  if (has('401', '403', 'unauthorized', 'forbidden', 'api key', '鉴权')) {
    return { title: '鉴权失败', detail: '渠道凭据无效或无访问权限，请检查 API Key / 订阅状态。', raw };
  }
  if (has('404', 'not found', 'no such model', 'model not found')) {
    return { title: '资源不存在', detail: '上游地址或模型不存在，请检查渠道与模型配置。', raw };
  }
  if (has('500', '502', '503', '504', '5xx', 'bad gateway', 'service unavailable', 'internal server', 'upstream')) {
    return { title: '服务不可用', detail: '上游服务暂不可用（5xx），稍后自动重试或手动重新接入。', raw };
  }
  if (has('failed to fetch', 'networkerror', 'econnreset', 'econnrefused', 'socket hang up', 'network', '网络', '连接')) {
    return { title: '网络中断', detail: '连接中断（网络 / 代理 / 掉线），可重新接入继续接收。', raw };
  }
  // 传输层通用中断（SSE/WS 掉线但无明显错误文本）
  return { title: '传输中断', detail: '回答传输中断，可重新接入继续接收。', raw };
}
